// Sealed page state is confined to this mount. Only ciphertext crosses write().
(() => {
  "use strict";
  const enc = new TextEncoder(),
    dec = new TextDecoder("utf-8", { fatal: true });
  const max = 512 * 1024;
  const b64 = (bytes) => {
    let s = "";
    for (let i = 0; i < bytes.length; i += 16384)
      s += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(s);
  };
  const un64 = (value, expected, limit = max) => {
    if (
      typeof value !== "string" ||
      value.length > Math.ceil(limit / 3) * 4 ||
      value.length % 4 !== 0 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
    )
      throw Error("format");
    const raw = atob(value);
    if (
      btoa(raw) !== value ||
      (expected !== undefined && raw.length !== expected)
    )
      throw Error("format");
    return Uint8Array.from(raw, (c) => c.charCodeAt(0));
  };
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  async function importKey(raw) {
    try {
      return await crypto.subtle.importKey("raw", raw, "AES-GCM", false, [
        "encrypt",
        "decrypt",
      ]);
    } finally {
      raw.fill(0);
    }
  }
  // Rebuild a small allowlist. No attributes or external resources survive.
  function sanitize(value) {
    const input = document.createElement("template");
    input.innerHTML = value;
    const output = document.createElement("div");
    const tags = {
      P: "p",
      DIV: "p",
      BR: "br",
      STRONG: "strong",
      B: "strong",
      EM: "em",
      I: "em",
      U: "u",
      UL: "ul",
      LI: "li",
    };
    const drop = new Set([
      "SCRIPT",
      "STYLE",
      "IFRAME",
      "OBJECT",
      "EMBED",
      "SVG",
      "MATH",
      "IMG",
      "VIDEO",
      "AUDIO",
      "LINK",
      "META",
      "FORM",
      "INPUT",
      "TEXTAREA",
    ]);
    let count = 0;
    function copy(node, dest, depth) {
      if (++count > 50000 || depth > 100) throw Error("format");
      if (node.nodeType === 3) {
        dest.append(document.createTextNode(node.data));
        return;
      }
      if (node.nodeType !== 1 || drop.has(node.tagName)) return;
      const target = tags[node.tagName]
        ? document.createElement(tags[node.tagName])
        : dest;
      if (target !== dest) dest.append(target);
      for (const child of node.childNodes) copy(child, target, depth + 1);
    }
    for (const child of input.content.childNodes) copy(child, output, 0);
    return output.innerHTML;
  }
  function mount(
    host,
    {
      wid,
      pageId,
      tr,
      esc,
      editable,
      current,
      read: fetchRecord,
      write: putRecord,
    },
  ) {
    if (!host || !wid || !pageId || typeof current !== "function")
      throw Error("Invalid sealed page mount");
    let alive = true,
      generation = 0,
      revision = 0,
      key = null,
      dirty = false,
      busy = false,
      draft = null,
      setupProof = null,
      draftPromise = null,
      draftError = false,
      creating = false;
    const h = (s) => esc(tr(s));
    const valid = () => alive && current();
    async function guarded(operation, ...args) {
      try {
        return await operation(...args);
      } catch (error) {
        if (valid() && [401, 403, 404].includes(error?.status)) {
          cleanup();
          base(
            `<p role="alert">${h("Impossible de vérifier l’accès à cette page.")}</p>`,
          );
        }
        throw error;
      }
    }
    const read = () => guarded(fetchRecord);
    const write = (packet) => guarded(putRecord, packet);
    const aad = (rev) =>
      enc.encode(JSON.stringify(["atlas.sealed-page.v1", wid, pageId, rev]));
    const q = (selector) => host.querySelector(selector);
    function status(s) {
      const el = q(".asp-status");
      if (el) el.textContent = tr(s);
    }
    function base(content) {
      host.innerHTML = `<div class="asp-shell"><header class="asp-header"><strong>${h("Page chiffrée")}</strong><span class="asp-status" role="status" aria-live="polite"></span></header>${content}</div>`;
    }
    function gate(message = "") {
      if (!valid()) return;
      base(
        `<div class="asp-gate"><p>${h(message || (revision || dirty || draft || draftPromise || setupProof ? "Entrez la clé de cette page." : "Créez une clé pour cette page."))}</p>${revision || dirty || draft || draftPromise || setupProof ? `<label>${h("Clé de la page")}<input class="asp-key" type="password" autocomplete="off" spellcheck="false"></label><button type="button" data-asp="unlock">${h("Déverrouiller")}</button>` : editable ? `<button type="button" data-asp="create">${h("Créer une clé")}</button>` : `<p>${h("Cette page n’a pas encore été créée.")}</p>`}${dirty ? `<button type="button" data-asp="discard-locked">${h("Abandonner les modifications")}</button>` : revision === 0 && (draft || draftPromise || setupProof) ? `<button type="button" data-asp="reset-setup">${h("Recommencer la configuration")}</button>` : ""}</div>`,
      );
    }
    function clearView() {
      const title = q(".asp-title"),
        editor = q(".asp-editor"),
        field = q(".asp-key"),
        code = q(".asp-code");
      if (title) title.value = "";
      if (editor) editor.replaceChildren();
      if (field) field.value = "";
      if (code) code.value = "";
    }
    async function encrypt(value, pageKey, rev, draftOnly = false) {
      const iv = random(12),
        bytes = enc.encode(JSON.stringify(value));
      try {
        if (!draftOnly && bytes.length + 16 > max) throw Error("size");
        const ciphertext = new Uint8Array(
          await crypto.subtle.encrypt(
            { name: "AES-GCM", iv, additionalData: aad(rev), tagLength: 128 },
            pageKey,
            bytes,
          ),
        );
        return { revision: rev, nonce: b64(iv), ciphertext: b64(ciphertext) };
      } finally {
        bytes.fill(0);
      }
    }
    async function decrypt(record, pageKey, draftOnly = false) {
      if (!Number.isSafeInteger(record?.revision) || record.revision < 1)
        throw Error("format");
      const nonce = un64(record.nonce, 12),
        ciphertext = un64(
          record.ciphertext,
          undefined,
          draftOnly ? Number.MAX_SAFE_INTEGER : max,
        );
      if (ciphertext.length < 16 || (!draftOnly && ciphertext.length > max))
        throw Error("format");
      const bytes = new Uint8Array(
        await crypto.subtle.decrypt(
          {
            name: "AES-GCM",
            iv: nonce,
            additionalData: aad(record.revision),
            tagLength: 128,
          },
          pageKey,
          ciphertext,
        ),
      );
      try {
        const value = JSON.parse(dec.decode(bytes));
        if (
          !value ||
          Object.keys(value).sort().join() !== "html,title" ||
          typeof value.title !== "string" ||
          typeof value.html !== "string" ||
          value.title.length > 1000
        )
          throw Error("format");
        return { title: value.title, html: sanitize(value.html) };
      } finally {
        bytes.fill(0);
      }
    }
    function snapshot() {
      return {
        title: q(".asp-title").value,
        html: sanitize(q(".asp-editor").innerHTML),
      };
    }
    function lock() {
      const oldKey = key,
        hasEditor = !!q(".asp-editor");
      let value;
      if (dirty && oldKey && hasEditor) {
        try {
          value = snapshot();
          const rev = revision + 1;
          draftError = false;
          draftPromise = encrypt(value, oldKey, rev, true)
            .then((record) => {
              draft = record;
              return record;
            })
            .catch(() => {
              draftError = true;
              if (valid())
                status("Impossible de conserver le brouillon chiffré.");
              return null;
            })
            .finally(() => {
              draftPromise = null;
            });
        } catch {
          draftError = true;
          draft = null;
        }
      }
      generation++;
      key = null;
      clearView();
      gate();
      if (draftError) status("Impossible de conserver le brouillon chiffré.");
      return true;
    }
    function editor(value) {
      base(
        `<div class="asp-content"><label class="asp-title-label">${h("Titre chiffré")}<input class="asp-title" maxlength="1000" autocomplete="off" spellcheck="false" ${editable ? "" : "disabled"}></label><div class="asp-toolbar" role="toolbar" aria-label="${h("Mise en forme")}" hidden><button type="button" data-format="bold" aria-label="${h("Gras")}"><b>B</b></button><button type="button" data-format="italic" aria-label="${h("Italique")}"><i>I</i></button><button type="button" data-format="underline" aria-label="${h("Souligné")}"><u>U</u></button><button type="button" data-format="insertUnorderedList" aria-label="${h("Liste à puces")}">•</button></div><div class="asp-editor" role="textbox" aria-label="${h("Contenu chiffré")}" aria-multiline="true" spellcheck="false" contenteditable="${editable ? "true" : "false"}"></div><div class="asp-actions">${editable ? `<button type="button" data-asp="save">${h("Enregistrer")}</button><button type="button" data-asp="discard">${h("Abandonner les modifications")}</button>` : ""}<button type="button" data-asp="lock">${h("Verrouiller")}</button></div></div>`,
      );
      q(".asp-title").value = value.title;
      q(".asp-editor").innerHTML = value.html;
      if (dirty) status("Modifications non enregistrées.");
    }
    function selected() {
      const toolbar = q(".asp-toolbar"),
        area = q(".asp-editor"),
        selection = document.getSelection();
      if (!toolbar || !area) return;
      toolbar.hidden =
        !editable ||
        !selection ||
        selection.isCollapsed ||
        !selection.rangeCount ||
        !area.contains(selection.anchorNode) ||
        !area.contains(selection.focusNode);
    }
    async function load() {
      const token = generation;
      try {
        const record = await read();
        if (!valid() || token !== generation) return;
        if (!Number.isSafeInteger(record?.revision) || record.revision < 0)
          throw Error("format");
        revision = record.revision;
        gate();
      } catch {
        if (valid() && token === generation) {
          base(
            `<p role="alert">${h("Impossible de charger la page chiffrée.")}</p>`,
          );
        }
      }
    }
    host.addEventListener("click", onClick);
    host.addEventListener("input", onInput);
    host.addEventListener("paste", onPaste);
    host.addEventListener("drop", preventDrop);
    host.addEventListener("dragover", preventDrop);
    host.addEventListener("keydown", stopKey);
    host.addEventListener("mousedown", onMouseDown);
    document.addEventListener("selectionchange", selected);
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onVisibility);
    window.addEventListener("beforeunload", beforeUnload);
    function stopKey(ev) {
      ev.stopPropagation();
    }
    function onMouseDown(ev) {
      if (ev.target.closest("[data-format]")) ev.preventDefault();
    }
    function onInput(ev) {
      if (ev.target.matches(".asp-title, .asp-editor")) {
        dirty = true;
        status("Modifications non enregistrées.");
      }
      if (ev.target.matches(".asp-confirm"))
        q('[data-asp="confirm"]').disabled = !ev.target.checked;
    }
    function preventDrop(ev) {
      if (ev.target.closest(".asp-editor")) ev.preventDefault();
    }
    function onPaste(ev) {
      if (!ev.target.closest(".asp-editor") || !editable) return;
      ev.preventDefault();
      try {
        const html = ev.clipboardData?.getData("text/html");
        const plain = ev.clipboardData?.getData("text/plain") || "";
        const safe = html ? sanitize(html) : esc(plain).replace(/\n/g, "<br>");
        document.execCommand("insertHTML", false, safe);
        dirty = true;
        status("Modifications non enregistrées.");
      } catch {
        status("Impossible de coller ce contenu.");
      }
    }
    function onVisibility(event) {
      if (
        (document.hidden || event.type === "pagehide") &&
        (creating || key || q(".asp-editor") || q(".asp-code") || q(".asp-key"))
      )
        lock();
    }
    function beforeUnload(ev) {
      if (dirty) {
        ev.preventDefault();
        ev.returnValue = "";
      }
    }
    async function onClick(ev) {
      const command = ev.target.closest("[data-asp]")?.dataset.asp;
      const format = ev.target.closest("[data-format]")?.dataset.format;
      if (format && editable && key && !busy) {
        document.execCommand(format, false);
        dirty = true;
        status("Modifications non enregistrées.");
        selected();
        return;
      }
      if (!command || busy || !valid()) return;
      const token = generation;
      if (command === "lock") {
        lock();
        return;
      }
      if (command === "create" && editable && revision === 0) {
        busy = true;
        creating = true;
        try {
          const latest = await read();
          if (!valid() || token !== generation || document.hidden) return;
          if (!Number.isSafeInteger(latest?.revision) || latest.revision < 0)
            throw Error("format");
          if (latest.revision !== 0) {
            revision = latest.revision;
            gate();
            status("Cette page a déjà été créée. Entrez sa clé.");
            return;
          }
          const bytes = random(32),
            code = b64(bytes);
          const newKey = await importKey(bytes);
          const proof = await encrypt({ title: "", html: "" }, newKey, 1, true);
          if (!valid() || token !== generation || document.hidden) return;
          key = newKey;
          setupProof = proof;
          draftError = false;
          base(
            `<div class="asp-gate"><p>${h("Enregistrez cette clé séparément. Elle ne sera plus affichée.")}</p><input class="asp-code" aria-label="${h("Clé de la page")}" readonly><p>${h("La copie place la clé dans le presse-papiers de cet appareil.")}</p><button type="button" data-asp="copy">${h("Copier la clé")}</button><label><input type="checkbox" class="asp-confirm"> ${h("J’ai enregistré la clé séparément.")}</label><button type="button" data-asp="confirm" disabled>${h("Continuer")}</button><button type="button" data-asp="cancel-setup">${h("Annuler")}</button></div>`,
          );
          q(".asp-code").value = code;
        } catch {
          if (valid() && token === generation)
            status("Impossible de préparer la page chiffrée.");
        } finally {
          creating = false;
          busy = false;
        }
      } else if (
        command === "cancel-setup" &&
        revision === 0 &&
        q(".asp-code")
      ) {
        generation++;
        key = null;
        draft = null;
        setupProof = null;
        draftError = false;
        clearView();
        gate();
      } else if (
        command === "reset-setup" &&
        revision === 0 &&
        !dirty &&
        (draft || draftPromise || setupProof)
      ) {
        if (
          !window.confirm(
            tr("Abandonner cette clé de configuration et recommencer ?"),
          )
        )
          return;
        busy = true;
        try {
          const latest = await read();
          if (!valid() || token !== generation || document.hidden) return;
          if (!Number.isSafeInteger(latest?.revision) || latest.revision < 0)
            throw Error("format");
          if (draftPromise) await draftPromise;
          if (!valid() || token !== generation || document.hidden) return;
          draft = null;
          setupProof = null;
          draftError = false;
          revision = latest.revision;
          gate();
          if (revision) status("Cette page a déjà été créée. Entrez sa clé.");
        } catch {
          if (valid() && token === generation)
            status("Impossible de vérifier l’accès à cette page.");
        } finally {
          busy = false;
        }
      } else if (command === "copy") {
        try {
          await navigator.clipboard.writeText(q(".asp-code").value);
          if (valid() && token === generation) status("Clé copiée.");
        } catch {
          if (valid() && token === generation)
            status("Copie impossible. Copiez la clé manuellement.");
        }
      } else if (command === "discard-locked" && dirty) {
        if (
          !window.confirm(
            tr("Abandonner toutes les modifications non enregistrées ?"),
          )
        )
          return;
        busy = true;
        try {
          const record = await read();
          if (!valid() || token !== generation || document.hidden) return;
          if (!Number.isSafeInteger(record?.revision) || record.revision < 0)
            throw Error("format");
          if (draftPromise) await draftPromise;
          if (!valid() || token !== generation || document.hidden) return;
          revision = record.revision;
          dirty = false;
          draft = null;
          if (revision) setupProof = null;
          draftError = false;
          gate();
          status("Modifications abandonnées.");
        } catch {
          if (valid() && token === generation)
            status("Impossible de charger la page chiffrée.");
        } finally {
          busy = false;
        }
      } else if (command === "discard" && editable && key) {
        if (
          !dirty ||
          !window.confirm(
            tr("Abandonner toutes les modifications non enregistrées ?"),
          )
        )
          return;
        busy = true;
        try {
          const record = await read();
          if (!valid() || token !== generation || document.hidden) return;
          const value =
            record.revision === 0
              ? { title: "", html: "" }
              : await decrypt(record, key);
          if (!valid() || token !== generation || document.hidden) return;
          revision = record.revision;
          dirty = false;
          draft = null;
          if (revision) setupProof = null;
          draftError = false;
          editor(value);
          status("Modifications abandonnées.");
        } catch {
          if (valid() && token === generation)
            status("Impossible de charger la page chiffrée.");
        } finally {
          busy = false;
        }
      } else if (command === "confirm" && key && q(".asp-confirm")?.checked) {
        clearView();
        editor({ title: "", html: "" });
      } else if (command === "unlock") {
        const input = q(".asp-key"),
          code = input.value;
        input.value = "";
        busy = true;
        try {
          let latest;
          try {
            latest = await read();
          } catch {
            throw Error("access");
          }
          if (!valid() || token !== generation || document.hidden) return;
          if (!Number.isSafeInteger(latest?.revision) || latest.revision < 0)
            throw Error("format");
          const candidate = await importKey(un64(code, 32));
          const pending = draftPromise ? await draftPromise : draft;
          if (draftError) throw Error("draft");
          const record = pending || setupProof || latest;
          if (!valid() || token !== generation || document.hidden) return;
          if (!record || record.revision < 1) throw Error("format");
          const value = await decrypt(record, candidate, record !== latest);
          if (!valid() || token !== generation || document.hidden) return;
          const conflict =
            !!(pending || setupProof) && latest.revision !== revision;
          if (conflict && !dirty) {
            status(
              "Cette page a déjà été créée. Abandonnez la configuration locale pour entrer sa clé.",
            );
            return;
          }
          if (!pending && record === latest) revision = record.revision;
          key = candidate;
          editor(value);
          if (conflict)
            status(
              "Conflit : la page a changé. Copiez vos modifications avant de recharger.",
            );
        } catch (err) {
          if (valid() && token === generation)
            status(
              err?.message === "draft"
                ? "Impossible de conserver le brouillon chiffré."
                : err?.message === "access"
                  ? "Impossible de vérifier l’accès à cette page."
                  : "Clé incorrecte ou page invalide.",
            );
        } finally {
          busy = false;
        }
      } else if (command === "save" && editable && key) {
        let value;
        try {
          value = snapshot();
        } catch {
          return status("Contenu invalide.");
        }
        busy = true;
        const title = q(".asp-title"),
          area = q(".asp-editor"),
          pageKey = key,
          previous = revision;
        title.disabled = true;
        area.contentEditable = "false";
        try {
          const packet = await encrypt(value, pageKey, previous + 1);
          if (!valid() || token !== generation || document.hidden) return;
          const result = await write({
            revision: previous,
            nonce: packet.nonce,
            ciphertext: packet.ciphertext,
          });
          if (!valid() || token !== generation || document.hidden) return;
          if (result?.revision !== previous + 1) throw Error("format");
          revision = result.revision;
          dirty = false;
          draft = null;
          setupProof = null;
          status("Enregistré.");
        } catch (err) {
          if (valid() && token === generation)
            status(
              err?.status === 409
                ? "Conflit : la page a changé. Copiez vos modifications avant de recharger."
                : err?.message === "size"
                  ? "Page trop volumineuse."
                  : "Impossible d’enregistrer la page.",
            );
        } finally {
          busy = false;
          if (valid() && token === generation && q(".asp-editor")) {
            title.disabled = false;
            area.contentEditable = "true";
          }
        }
      }
    }
    base(`<p role="status">${h("Chargement de la page chiffrée…")}</p>`);
    load();
    function cleanup() {
      if (!alive) return;
      alive = false;
      generation++;
      key = null;
      draft = null;
      setupProof = null;
      clearView();
      host.replaceChildren();
      host.removeEventListener("click", onClick);
      host.removeEventListener("input", onInput);
      host.removeEventListener("paste", onPaste);
      host.removeEventListener("drop", preventDrop);
      host.removeEventListener("dragover", preventDrop);
      host.removeEventListener("keydown", stopKey);
      host.removeEventListener("mousedown", onMouseDown);
      document.removeEventListener("selectionchange", selected);
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onVisibility);
      window.removeEventListener("beforeunload", beforeUnload);
    }
    cleanup.dirty = () => alive && dirty;
    cleanup.unlocked = () => alive && !!key;
    return cleanup;
  }
  window.AtlasSealedPage = Object.freeze({ mount });
})();
