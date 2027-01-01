(() => {
  "use strict";
  const cryptoBox = window.AtlasVaultCrypto;
  const labels = {
    vault: ["Encrypted vault", "Coffre chiffré", "Bóveda cifrada"],
    intro: [
      "Your notes, titles and files are encrypted on this device before they sync. Only someone with your separate passphrase can read them. Standard pages stay outside the vault.",
      "Cet appareil chiffre vos notes, titres et fichiers avant synchronisation. Leur lecture nécessite votre phrase secrète distincte. Les pages ordinaires restent hors du coffre.",
      "Este dispositivo cifra tus notas, títulos y archivos antes de sincronizarlos. Para leerlos necesitas una frase secreta independiente. Las páginas normales quedan fuera de la bóveda.",
    ],
    new: ["Create vault", "Créer le coffre", "Crear bóveda"],
    phrase: [
      "Vault passphrase",
      "Phrase secrète du coffre",
      "Frase secreta de la bóveda",
    ],
    old: ["Current passphrase", "Phrase actuelle", "Frase actual"],
    fresh: ["New passphrase", "Nouvelle phrase", "Nueva frase"],
    again: ["Confirm passphrase", "Confirmer la phrase", "Confirmar frase"],
    critical: [
      "Use at least 16 characters, different from your login password. Keep a copy in your password manager. Atlas cannot reset this phrase or recover your notes.",
      "Utilisez au moins 16 caractères, différents de votre mot de passe de connexion. Conservez la phrase dans votre gestionnaire de mots de passe. Atlas ne peut ni la réinitialiser ni récupérer vos notes.",
      "Usa al menos 16 caracteres diferentes de tu contraseña de acceso. Guarda la frase en tu gestor de contraseñas. Atlas no puede restablecerla ni recuperar tus notas.",
    ],
    unlock: ["Unlock", "Déverrouiller", "Desbloquear"],
    lock: ["Lock", "Verrouiller", "Bloquear"],
    close: ["Close", "Fermer", "Cerrar"],
    cancel: ["Cancel", "Annuler", "Cancelar"],
    back: ["All notes", "Toutes les notes", "Todas las notas"],
    create: ["New note", "Nouvelle note", "Nueva nota"],
    change: ["Change passphrase", "Modifier la phrase", "Cambiar frase"],
    save: ["Save", "Enregistrer", "Guardar"],
    saved: [
      "Encrypted and saved",
      "Chiffré et enregistré",
      "Cifrado y guardado",
    ],
    draft: [
      "Unsaved changes",
      "Modifications en attente",
      "Cambios sin guardar",
    ],
    working: ["Saving…", "Enregistrement…", "Guardando…"],
    waiting: ["Opening…", "Ouverture…", "Abriendo…"],
    untitled: ["Untitled", "Sans titre", "Sin título"],
    write: [
      "Write a private note…",
      "Rédigez une note privée…",
      "Escribe una nota privada…",
    ],
    search: [
      "Search decrypted notes on this device",
      "Rechercher sur cet appareil",
      "Buscar en este dispositivo",
    ],
    empty: ["No notes", "Aucune note", "Sin notas"],
    full: [
      "Vault full. Remove a file or shorten this note before saving.",
      "Coffre plein. Retirez un fichier ou raccourcissez cette note avant d’enregistrer.",
      "Bóveda llena. Quita un archivo o acorta la nota antes de guardar.",
    ],
    mismatch: [
      "Enter the same passphrase twice, at least 16 characters long.",
      "Saisissez deux fois la même phrase d’au moins 16 caractères.",
      "Escribe dos veces la misma frase de 16 caracteres como mínimo.",
    ],
    wrong: [
      "Unable to decrypt. Check the passphrase and the integrity of the vault.",
      "Déchiffrement impossible. Vérifiez la phrase et l’intégrité du coffre.",
      "No se pudo descifrar. Comprueba la frase y la integridad de la bóveda.",
    ],
    failed: [
      "Could not connect. Check your session and try again.",
      "Connexion impossible. Vérifiez votre session et réessayez.",
      "No se pudo conectar. Comprueba la sesión y vuelve a intentarlo.",
    ],
    conflict: [
      "A newer version exists. Export your edited notes as encrypted copies before discarding this draft and reopening.",
      "Version plus récente disponible. Exportez vos notes modifiées sous forme de copies chiffrées avant d’abandonner ce brouillon et de rouvrir le coffre.",
      "Hay una versión más reciente. Exporta tus notas como copias cifradas antes de descartar el borrador y volver a abrir.",
    ],
    drop: [
      "Discard unsaved changes and close?",
      "Abandonner les modifications non enregistrées et fermer le coffre ?",
      "¿Descartar los cambios pendientes y cerrar?",
    ],
    discard: ["Discard draft", "Abandonner le brouillon", "Descartar borrador"],
    files: ["Attach", "Joindre", "Adjuntar"],
    download: [
      "Download decrypted file",
      "Télécharger le fichier déchiffré",
      "Descargar archivo descifrado",
    ],
    remove: ["Remove", "Retirer", "Quitar"],
    confirm: [
      "Delete this note and its attachments? This cannot be undone.",
      "Supprimer définitivement cette note et les fichiers joints ?",
      "¿Eliminar esta nota y sus archivos adjuntos? No se puede deshacer.",
    ],
    delete: ["Delete", "Supprimer", "Eliminar"],
    export: ["Encrypted copy", "Copie chiffrée", "Copia cifrada"],
    send: [
      "Download the encrypted copy. Give the recipient the key through a separate secure channel. Anyone with both can open this copy. You cannot revoke it.",
      "Téléchargez la copie chiffrée. Communiquez la clé au destinataire par un autre canal sécurisé. Quiconque possède les deux peut ouvrir cette copie. L’accès est irrévocable.",
      "Descarga la copia cifrada. Entrega la clave por otro canal seguro. Cualquiera que tenga ambas puede abrir la copia. No podrás revocarla.",
    ],
    get: [
      "Download encrypted copy",
      "Télécharger la copie chiffrée",
      "Descargar copia cifrada",
    ],
    key: ["One-copy key", "Clé de cette copie", "Clave de esta copia"],
    import: [
      "Import encrypted copy",
      "Importer une copie chiffrée",
      "Importar copia cifrada",
    ],
    invalid: [
      "Check the copy and its key.",
      "Vérifiez la copie et sa clé.",
      "Comprueba la copia y su clave.",
    ],
    secure: [
      "End-to-end encrypted",
      "Chiffré de bout en bout",
      "Cifrado de extremo a extremo",
    ],
    limits: [
      "1 MiB per vault, including encoded files. No AI or agent access.",
      "1 Mio par coffre, fichiers encodés inclus. Aucun accès IA ou agent.",
      "1 MiB por bóveda, incluidos los archivos codificados. Sin acceso de IA ni agentes.",
    ],
    web: [
      "This vault requires Web Crypto and a secure connection.",
      "Ce coffre nécessite Web Crypto et une connexion sécurisée.",
      "Se requieren Web Crypto y una conexión segura.",
    ],
    more: ["Options", "Options", "Opciones"],
  };
  const download = (bytes, name) => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(
      new Blob([bytes], { type: "application/octet-stream" }),
    );
    a.download =
      name.replace(/[\u0000-\u001f\\/\u202a-\u202e\u2066-\u2069]/g, "_") ||
      "file";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 30000);
  };
  let active;
  async function open({ api, uid, lang, icon }) {
    if (active) return;
    const t = (k) => labels[k][{ en: 0, fr: 1, es: 2 }[lang] ?? 0];
    const dlg = document.createElement("dialog");
    dlg.id = "atlas-vault";
    dlg.setAttribute("aria-label", t("vault"));
    const q = (s) => dlg.querySelector(s);
    const button = (act, ic = "", style = "", label = act) =>
      `<button type="button" class="act ${style}" data-vault="${act}" aria-label="${t(label)}" title="${t(label)}">${ic ? icon(ic, 16) : ""}${style.includes("av-square") ? "" : t(label)}</button>`;
    const pass = (name, label, create = false) =>
      `<label>${t(label)}<input type="password" data-field="${name}" required maxlength="512" autocomplete="${create ? "new-password" : "off"}" spellcheck="false" autocapitalize="off"></label>`;
    let record = null,
      key,
      notes = [],
      selected = -1,
      dirty = false,
      closed = false,
      blocked = false,
      busy = false,
      writing = null,
      clock,
      view = "",
      msg = "",
      query = "",
      lastHidden = 0,
      lockDue = false,
      lockTimer,
      transfer;
    const listeners = new AbortController();
    const signal = listeners.signal;
    function destroy() {
      if (closed) return;
      closed = true;
      listeners.abort();
      active = null;
      clearTimeout(clock);
      clearTimeout(lockTimer);
      key = null;
      notes = [];
      transfer = null;
      record = null;
      query = "";
      for (const field of dlg.querySelectorAll("input,textarea"))
        field.value = "";
      dlg.replaceChildren();
      dlg.close();
      dlg.remove();
    }
    active = { destroy };
    document.body.append(dlg);
    function status(value) {
      msg = value;
      const el = q(".av-status");
      if (el) {
        el.textContent = t(value);
        el.classList.toggle(
          "av-error",
          [
            "conflict",
            "full",
            "failed",
            "wrong",
            "invalid",
            "mismatch",
          ].includes(value),
        );
      }
    }
    function paint(name, content) {
      if (closed) return;
      view = name;
      if (view !== "export") transfer = null;
      dlg.dataset.view = name;
      dlg.innerHTML = `<div class="av-bar"><strong>${icon("lock", 17)} ${t("vault")}</strong>${key ? button("lock", "lock") : button("close", "close", "av-square")}</div>
   <div class="av-pane">${content}</div>
   <div class="av-foot"><span class="av-status" role="status"></span>${key ? button("save", "", "blue") : ""}</div>`;
      status(msg);
    }
    const wait = () => {
      msg = "waiting";
      paint("loading", "");
    };
    wait();
    dlg.showModal();
    function gate(rotate = false) {
      const fresh = rotate || !record;
      const act = rotate ? "change" : fresh ? "new" : "unlock";
      paint(
        rotate ? "change" : "gate",
        `<form class="av-form" autocomplete="off">
    <h2>${t(act)}</h2>
    ${!rotate ? `<p>${t("intro")}</p>` : ""}
    ${rotate ? pass("old", "old") : ""}
    ${pass("phrase", rotate ? "fresh" : "phrase", fresh)}
    ${fresh ? pass("again", "again", true) + `<p class="av-tip">${t("critical")}</p>` : ""}
    <div class="av-row">${rotate ? button("cancel") : ""}<button type="submit" class="act blue" data-go>${t(act)}</button></div>
    </form>`,
      );
      q("input")?.focus();
    }
    function list() {
      const target = q(".av-list");
      if (!target) return;
      target.replaceChildren();
      const term = query.trim().toLowerCase();
      notes.forEach((note, i) => {
        if (
          term &&
          !(
            note.title +
            " " +
            note.body +
            " " +
            note.files.map((f) => f.name).join(" ")
          )
            .toLowerCase()
            .includes(term)
        )
          return;
        const node = document.createElement("button");
        node.type = "button";
        node.className = "act";
        node.dataset.note = i;
        node.setAttribute("aria-pressed", String(i === selected));
        node.textContent = note.title || t("untitled");
        target.append(node);
      });
      if (!target.childNodes.length) target.textContent = t("empty");
    }
    function showFiles() {
      const row = q(".av-files");
      row.replaceChildren();
      notes[selected]?.files.forEach((file, i) => {
        const link = document.createElement("button");
        link.className = "act";
        link.dataset.file = i;
        link.title = t("download");
        link.textContent = file.name;
        const remove = document.createElement("button");
        remove.className = "act";
        remove.dataset.remove = i;
        remove.setAttribute("aria-label", t("remove") + " " + file.name);
        remove.innerHTML = icon("close", 14);
        const line = document.createElement("div");
        line.append(link, remove);
        row.append(line);
      });
    }
    function editor(focus = false) {
      const note = notes[selected];
      paint(
        "editor",
        `<div class="av-rail">
    <input type="search" class="av-search" placeholder="${t("search")}" aria-label="${t("search")}" spellcheck="false" autocomplete="off">
    ${button("create", "plus")}
    <div class="av-list"></div>
    ${button("import", "upload")}${button("change", "lock")}
    <small>${t("limits")}</small>
   </div>
   <div class="av-doc">${
     note
       ? `
    <div class="av-row"><span class="av-mobile">${button("back", "left")}</span><small>${t("secure")}</small></div>
    <input class="av-title" aria-label="${t("untitled")}" placeholder="${t("untitled")}" maxlength="200" autocomplete="off" spellcheck="false"/>
    <textarea class="av-body" placeholder="${t("write")}" aria-label="${t("write")}" autocomplete="off" autocorrect="off" spellcheck="false"></textarea>
    <div class="av-files"></div>
    <div class="av-tools"><input hidden type="file" id="av-attach">${button("files", "plus")}${button("export", "lock")}${button("delete", "trash", "av-square")}</div>`
       : `<div class="av-empty">${icon("lock", 26)}<strong>${t("secure")}</strong>${button("create", "plus", "blue")}</div>`
   }</div>`,
      );
      dlg.dataset.note = note ? "yes" : "no";
      q(".av-search").value = query;
      list();
      if (note) {
        q(".av-title").value = note.title;
        q(".av-body").value = note.body;
        showFiles();
        if (focus) q(".av-title").focus();
      }
      if (blocked) status("conflict");
    }
    function changed() {
      dirty = true;
      clearTimeout(clock);
      status(blocked ? "conflict" : "draft");
      if (!blocked) clock = setTimeout(() => persist(), 700);
    }
    function persist() {
      if (writing) return writing;
      if (!dirty || blocked || !key || closed) return Promise.resolve(!dirty);
      clearTimeout(clock);
      writing = (async () => {
        while (dirty && !closed) {
          dirty = false;
          status("working");
          try {
            const next = await cryptoBox.encrypt(
              notes,
              key,
              uid,
              record.revision + 1,
              record.salt,
            );
            if (closed) return false;
            await api("vault", { account: uid, record: next });
            if (closed) return false;
            record = next;
          } catch (e) {
            if (closed) return false;
            dirty = true;
            blocked = e.status === 409;
            status(
              blocked ? "conflict" : e.message === "size" ? "full" : "failed",
            );
            return false;
          }
        }
        if (!closed) status("saved");
        return true;
      })().finally(() => {
        writing = null;
        lockIfReady();
      });
      return writing;
    }
    async function finish() {
      if (!key) return destroy();
      // Freeze inputs while closing so a late edit cannot miss the last write.
      dlg.inert = true;
      const ok = await persist();
      if (ok && !dirty) return destroy();
      dlg.inert = false;
      paint(
        "discard",
        `<div class="av-form"><p>${t("drop")}</p><div class="av-row">${button("cancel")}${button("discard")}</div></div>`,
      );
    }
    async function submit(form) {
      if (view === "import") {
        const file = q("#av-source").files[0];
        if (!file || file.size > 1400000) return status("invalid");
        let note;
        try {
          note = await cryptoBox.unpack(
            await file.text(),
            q('[data-field="code"]').value.trim(),
          );
        } catch {
          return status("invalid");
        }
        if (!closed) add(note);
        return;
      }
      const phrase = q('[data-field="phrase"]').value;
      const rotate = view === "change";
      const fresh = !record || rotate;
      if (
        fresh &&
        (phrase.trim().length < 16 ||
          phrase !== q('[data-field="again"]').value)
      )
        return status("mismatch");
      const old = q('[data-field="old"]')?.value;
      form.reset();
      status("waiting");
      const salt = fresh ? cryptoBox.salt() : record.salt;
      try {
        if (rotate)
          await cryptoBox.decrypt(
            record,
            await cryptoBox.derive(old, record.salt),
            uid,
          );
        const local = await cryptoBox.derive(phrase, salt);
        if (closed) return;
        if (!fresh) {
          notes = await cryptoBox.decrypt(record, local, uid);
        } else {
          const next = await cryptoBox.encrypt(
            notes,
            local,
            uid,
            (record?.revision || 0) + 1,
            salt,
          );
          if (closed) return;
          try {
            await api("vault", { account: uid, record: next });
          } catch (e) {
            return status(e.status === 409 ? "conflict" : "failed");
          }
          record = next;
        }
        if (closed) return;
        key = local;
        selected = -1;
        msg = "saved";
        editor();
      } catch {
        status("wrong");
      }
    }
    function add(note) {
      try {
        cryptoBox.check([note, ...notes]);
      } catch {
        return status("full");
      }
      notes.unshift(note);
      query = "";
      selected = 0;
      changed();
      editor(true);
    }
    async function click(e) {
      const b = e.target.closest("button");
      if (!b) return;
      const a = b.dataset.vault;
      if (b.hasAttribute("data-note")) {
        selected = Number(b.dataset.note);
        editor();
        return;
      }
      if (b.hasAttribute("data-file")) {
        const f = notes[selected].files[Number(b.dataset.file)];
        download(cryptoBox.decode(f.data), f.name);
        return;
      }
      if (b.hasAttribute("data-remove")) {
        notes[selected].files.splice(Number(b.dataset.remove), 1);
        showFiles();
        changed();
        return;
      }
      switch (a) {
        case "lock":
        case "close":
          return finish();
        case "cancel":
          return editor();
        case "discard":
          return destroy();
        case "save":
          return persist();
        case "create":
          return add({ title: "", body: "", files: [] });
        case "back":
          selected = -1;
          return editor();
        case "files":
          return q("#av-attach").click();
        case "delete":
          return paint(
            "delete",
            `<div class="av-form"><p>${t("confirm")}</p><div class="av-row">${button("cancel")}${button("confirm-delete", "", "", "delete")}</div></div>`,
          );
        case "confirm-delete":
          notes.splice(selected, 1);
          selected = -1;
          changed();
          return editor();
        case "change":
          if ((await persist()) && !dirty && !closed) gate(true);
          return;
        case "export": {
          transfer = await cryptoBox.pack(notes[selected]);
          if (closed) return;
          paint(
            "export",
            `<div class="av-form"><h2>${t("export")}</h2><p>${t("send")}</p><label>${t("key")}<input readonly autocomplete="off" spellcheck="false" id="av-key"></label><div class="av-row">${button("cancel")}${button("get", "download", "blue")}</div></div>`,
          );
          q("#av-key").value = transfer.code;
          q("#av-key").select();
          return;
        }
        case "get":
          return download(transfer.packet, "atlas-note.atlas-note");
        case "import":
          return paint(
            "import",
            `<form class="av-form"><h2>${t("import")}</h2><input id="av-source" type="file" required accept=".atlas-note">${pass("code", "key")}<div class="av-row">${button("cancel")}<button class="act blue" type="submit" data-go>${t("import")}</button></div></form>`,
          );
      }
    }
    async function run(fn) {
      if (closed || busy) return;
      busy = true;
      const submit = q("[data-go]");
      if (submit) submit.disabled = true;
      try {
        await fn();
      } catch (e) {
        if (!closed) status(e.message === "size" ? "full" : "failed");
      } finally {
        busy = false;
        if (submit) submit.disabled = false;
        lockIfReady();
      }
    }
    dlg.addEventListener("submit", (e) => {
      e.preventDefault();
      run(() => submit(e.target));
    });
    dlg.addEventListener("click", (e) => {
      e.stopPropagation();
      if (e.target.closest("button:not([type=submit])")) run(() => click(e));
    });
    dlg.addEventListener("cancel", (e) => {
      e.preventDefault();
      run(finish);
    });
    dlg.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        run(persist);
      }
    });
    dlg.addEventListener("input", (e) => {
      const el = e.target;
      if (el.matches(".av-search")) {
        query = el.value;
        list();
        return;
      }
      if (el.matches(".av-title")) {
        notes[selected].title = el.value;
        list();
        changed();
      }
      if (el.matches(".av-body")) {
        notes[selected].body = el.value;
        changed();
      }
    });
    dlg.addEventListener("change", (e) => {
      if (e.target.id !== "av-attach") return;
      const file = e.target.files[0];
      e.target.value = "";
      if (!file) return;
      if (!file.size || file.size > 786432) return status("full");
      run(async () => {
        const note = notes[selected];
        const attachment = {
          name: file.name.slice(0, 240),
          data: cryptoBox.encode(new Uint8Array(await file.arrayBuffer())),
        };
        if (closed) return;
        note.files.push(attachment);
        try {
          cryptoBox.check(notes);
        } catch {
          note.files.pop();
          return status("full");
        }
        changed();
        showFiles();
      });
    });
    addEventListener(
      "beforeunload",
      (e) => {
        if (dirty || writing) {
          e.preventDefault();
          e.returnValue = "";
        }
      },
      { signal },
    );
    // The app covers the screen immediately and checks identity on resume.
    // Discard the key after a minute in the background only once writes finish.
    function lockIfReady() {
      if (lockDue && !dirty && !writing && !busy) destroy();
    }
    function lockBackground() {
      lockDue = true;
      lockIfReady();
    }
    document.addEventListener(
      "visibilitychange",
      () => {
        clearTimeout(lockTimer);
        if (document.hidden) {
          lastHidden = Date.now();
          if (dirty) persist();
          lockTimer = setTimeout(lockBackground, 60000);
        } else if (lastHidden && Date.now() - lastHidden >= 60000)
          lockBackground();
      },
      { signal },
    );
    addEventListener("pagehide", destroy, { signal });
    if (!window.crypto?.subtle) return status("web");
    try {
      const state = await api("vault", { account: uid });
      if (closed) return;
      record = state.record;
      msg = "";
      gate();
    } catch {
      if (!closed) status("failed");
    }
  }
  window.AtlasVault = Object.freeze({
    open,
    destroy() {
      active?.destroy();
    },
  });
})();
