// Page and item comments share one permission-checked, revision-independent feed.
(() => {
  "use strict";
  const tr = window.AtlasI18n.t;
  const paths = {
    reset: "M3 5v5h5M3.5 10a9 9 0 1 1 1 7",
    back: "M20 12H4m7 7-7-7 7-7",
    close: "M6 6l12 12M6 18 18 6",
    resolve: "M21 12a9 9 0 1 1-9-9q3 0 5 1M9 11l3 3 8-8",
    reopen: "M3 4v6h6M3 10a9 9 0 1 1 1 7",
    more: "M5 12h.2M12 12h.2M19 12h.2",
    search: "M17 17l4 4M19 11a8 8 0 1 1-16 0 8 8 0 1 1 16 0",
    reply: "M10 6l-6 6 6 6M4 12h10q6 0 6 7",
    send: "M12 20V4m-7 7 7-7 7 7",
    mention:
      "M16 12a4 4 0 1 1-8 0 4 4 0 1 1 8 0M16 8v5q0 5 4 2.7C23 13 21 3 12 3a9 9 0 1 0 4 17",
    chat: "M7 17l-4 4V6q0-3 3-3h12q3 0 3 3v8q0 3-3 3H7ZM8 8h8m-8 4h5",
  };
  const icon = (key, n = 17) =>
    `<svg width="${n}" height="${n}" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key === "more" ? 3.2 : 1.8}" stroke-linecap="round" stroke-linejoin="round"><path d="${paths[key]}"/></svg>`;
  const button = (action, key, label, content = "") =>
    `<button type="button" class="ad-${action}" data-disc="${action}" title="${esc(label)}" aria-label="${esc(label)}">${key ? icon(key) : ""}${esc(content)}</button>`;
  const avatar = (name) => {
    const words = String(name).trim().split(/\s+/);
    const initials = [words[0], ...(words.length > 1 ? [words.at(-1)] : [])]
      .map((word) => Array.from(word)[0])
      .join("")
      .toUpperCase();
    let hash = 0;
    for (const c of String(name)) hash = (hash * 31 + c.codePointAt(0)) % 360;
    return `<span aria-hidden="true" class="ad-avatar" style="--ad-hue:${hash}">${esc(initials)}</span>`;
  };
  const normalized = (s) =>
    String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const sealedPrefix = "atlas-sealed:v1:";
  const isSealed = (c) => typeof c.body === "string" && c.body.startsWith(sealedPrefix);
  const keyOf = (c) => c.parent || c.id;
  const makeThreads = (posts) => {
    const replies = new Map(),
      roots = [];
    for (const c of posts) {
      if (!c.parent) roots.push(c);
      else {
        if (!replies.has(c.parent)) replies.set(c.parent, []);
        replies.get(c.parent).push(c);
      }
    }
    return roots.map((root) => [root, ...(replies.get(root.id) || [])]);
  };
  // Unsent comments stay in this tab, isolated by account and destination.
  const recentDrafts = new Map();
  let active;
  function open(row, legacy = row?.comments, focusId, contextTarget) {
    if (shared || !me?.user?.id || !p || !w || p.deleted || (row && !row.id))
      return;
    if (active?.open) return;
    const host = w,
      page = p,
      user = me.user.id;
    const target = { id: host.id, pageId: page.id, rowId: row?.id };
    const sameTarget = (a, b) =>
      a &&
      a.kind === b.kind &&
      (a.kind === "text" ? a.quote === b.quote : a.key === b.key);
    const quoteMarkup = (a) =>
      a
        ? `<div class="ad-fragment"><strong>${esc(a.kind === "cell" ? tr("Propriété") : a.kind === "table" ? tr("Cellule") : tr("Passage sélectionné"))}</strong><span>${esc(a.quote || tr("Vide"))}</span></div>`
        : "";
    const title =
      (page.source ? readable((row || page).title) : (row || page).title) ||
      tr("Sans titre");
    const locale = window.AtlasI18n.locale;
    const dates = new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    const times = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
    });
    const source = document.activeElement;
    const sheet = (active = document.createElement("dialog"));
    sheet.className = "atlas-discussion ndb-overlay";
    sheet.setAttribute("aria-label", tr("Commentaires"));
    const q = (s) => sheet.querySelector(s),
      ctrl = (a) => q(`[data-disc="${a}"]`);
    const historical = (Array.isArray(legacy) ? legacy : [])
      .filter((c) => c && typeof c.text === "string")
      .map((c, i) => ({
        id: "history" + i,
        author: String(c.name || tr("Membre")),
        body: c.text,
        created: c.at,
        legacy: true,
        mentions: [],
      }));
    sheet.innerHTML = `
      <div class="ad-frame">
        <div class="ad-heading">
          ${button("back", "back", tr("Retour · {0}", title))}
          <div><h2>${tr("Commentaires")}</h2><span>${esc(title)}</span></div>
          ${button("search", "search", tr("Rechercher dans les commentaires"))}
        </div>
        <div class="ad-find" hidden>
          ${icon("search", 16)}
          <input class="ad-query" type="search" maxlength="240" enterkeyhint="search" placeholder="${tr("Auteur ou texte…")}" aria-label="${tr("Rechercher dans les commentaires")}">
          ${button("clear", "close", tr("Effacer la recherche"))}
        </div>
        ${quoteMarkup(contextTarget)}
        <div class="ad-tabs" role="group" aria-label="${tr("État des discussions")}">
          <button type="button" data-disc="open" aria-pressed="true">${tr("Ouverts")} <span></span></button>
          <button type="button" data-disc="resolved" aria-pressed="false">${tr("Résolus")} <span></span></button>
          <button type="button" data-disc="all" aria-pressed="false">${tr("Tous")} <span></span></button>
        </div>
        <div class="ad-filters" role="group" aria-label="${tr("Filtrer les discussions")}">
          ${button("mine", "mention", tr("Mes mentions"), tr("Mes mentions"))}
          ${button("participated", "chat", tr("Ma participation"), tr("Ma participation"))}
          ${button("reset", "reset", tr("Réinitialiser les filtres"))}
        </div>
        <div class="ad-results" role="status" aria-atomic="true"></div>
        <div class="ad-feed" tabindex="0" role="region" aria-label="${tr("Commentaires")}"><div class="ad-empty" role="status">${tr("Chargement des commentaires…")}</div></div>
        <div class="ad-status" role="status" hidden></div>
        <div class="ad-readonly" hidden>${tr("Lecture seule")}</div>
        <form class="ad-write" hidden>
          ${contextTarget ? "" : `<label class="ad-seal-option"><input type="checkbox" class="ad-seal"> ${tr("Chiffrer ce commentaire")}</label><div class="ad-seal-hint">${tr("Seul ce commentaire est chiffré. Partagez la clé séparément.")}</div>`}
          <div class="ad-seal-ready" hidden><p>${tr("Enregistrez cette clé et partagez-la séparément avant de publier. Elle ne sera plus affichée ensuite.")}</p><input class="ad-seal-code" readonly aria-label="${tr("Clé du commentaire")}"><button type="button" data-disc="publish-sealed">${tr("Publier le commentaire chiffré")}</button><button type="button" data-disc="cancel-sealed">${tr("Annuler")}</button></div>
          <div class="ad-options" id="ad-people" role="listbox" aria-label="${tr("Mentionner une personne")}" hidden></div>
          <div class="ad-context" hidden><span></span>${button("cancel", "close", tr("Annuler"))}</div>
          <div class="ad-input">
            <textarea rows="1" maxlength="8000" aria-autocomplete="list" aria-controls="ad-people" aria-label="${tr("Ajouter un commentaire")}" placeholder="${tr("Ajouter un commentaire…")}" required></textarea>
            <div class="ad-controls">
              ${button("person", "mention", tr("Mentionner une personne"))}
              <small></small>
              <button type="submit" class="ad-send" title="${tr("Publier un commentaire")} (Ctrl / ⌘ + Enter)" aria-label="${tr("Publier un commentaire")}" disabled>${icon("send")}</button>
            </div>
          </div>
        </form>
      </div>`;
    document.body.append(sheet);
    const feed = q(".ad-feed"),
      status = q(".ad-status"),
      form = q("form"),
      text = q("textarea"),
      query = q(".ad-query"),
      options = q(".ad-options"),
      send = q(".ad-send"),
      context = q(".ad-context"),
      sealOption = q(".ad-seal"),
      sealReady = q(".ad-seal-ready"),
      sealCode = q(".ad-seal-code");
    const revealed = new Map();
    let sealedPacket = "", privacyEpoch = 0;
    function clearSealed() {
      privacyEpoch++;
      revealed.clear();
      sealedPacket = "";
      if (sealCode) sealCode.value = "";
      if (sealReady) sealReady.hidden = true;
      if (sealOption?.checked) text.value = "";
      sheet.querySelectorAll(".ad-unseal-key").forEach((el) => { el.value = ""; });
      if (sheet.open) { draw(); size(); }
    }
    function visibilityChanged() { if (document.hidden) clearSealed(); }
    document.addEventListener("visibilitychange", visibilityChanged);
    const find = q(".ad-find");
    ctrl("search").setAttribute("aria-keyshortcuts", "Control+f Meta+f");
    ctrl("search").setAttribute("aria-expanded", "false");
    ctrl("reset").hidden = true;
    ctrl("clear").hidden = true;
    let posts = [],
      threads = [],
      people = [],
      names = new Map(),
      writable = false,
      moderate = false;
    let scope = "open",
      audience = "",
      busy = false,
      requestId = 0,
      pending = false,
      lastPayload,
      locked = false;
    let menu = "",
      deleting = "",
      reply = "",
      editing = "",
      matches = [],
      matchIndex = 0,
      matchStart = 0;
    let selected = new Set(),
      messageTimer;
    const cacheKey = JSON.stringify([
      user,
      host.id,
      page.id,
      row?.id,
      contextTarget?.kind,
      contextTarget?.key ?? contextTarget?.quote,
    ]);
    const drafts = recentDrafts.get(cacheKey) || new Map();
    recentDrafts.delete(cacheKey);
    const byId = (id) => posts.find((c) => c.id === id);
    const activeDraft = () => (editing ? "edit-" + editing : reply);
    const saveDraft = () => {
      if (sealOption?.checked) { drafts.delete(activeDraft()); return; }
      if (text.value.trim() && (!editing || text.value !== byId(editing)?.body))
        drafts.set(activeDraft(), { value: text.value, selected });
      else drafts.delete(activeDraft());
    };
    function notify(message, retry = false, undo = "") {
      clearTimeout(messageTimer);
      status.hidden = !message;
      status.textContent = message;
      status.classList.toggle("ad-error", retry);
      if (retry)
        status.insertAdjacentHTML(
          "beforeend",
          button("retry", "", tr("Recharger"), tr("Recharger")),
        );
      if (undo) {
        status.insertAdjacentHTML(
          "beforeend",
          button("undo", "", tr("Annuler"), tr("Annuler")),
        );
        status.dataset.undo = undo;
        messageTimer = setTimeout(() => notify(""), 6000);
      }
    }
    function stamp(value) {
      const dt = new Date(value);
      if (isNaN(dt)) return "";
      const short =
        dt.toDateString() === new Date().toDateString()
          ? times.format(dt)
          : dt.getFullYear() === new Date().getFullYear()
            ? dates.format(dt)
            : dt.toLocaleDateString(locale);
      return `<time datetime="${dt.toISOString()}" title="${esc(dt.toLocaleString(locale))}">${esc(short)}</time>`;
    }
    function rich(c) {
      const labels = c.mentions
        .map((id) => names.get(id))
        .filter(Boolean)
        .map((name) => "@" + name)
        .sort((a, b) => b.length - a.length);
      if (!labels.length) return esc(c.body);
      let html = "",
        start = 0;
      for (
        let index = c.body.indexOf("@");
        index >= 0;
        index = c.body.indexOf("@", index + 1)
      ) {
        const label = labels.find((label) => c.body.startsWith(label, index));
        if (!label) continue;
        html +=
          esc(c.body.slice(start, index)) + "<mark>" + esc(label) + "</mark>";
        start = index + label.length;
        index = start - 1;
      }
      return html + esc(c.body.slice(start));
    }
    function post(c, hit) {
      const sealed = isSealed(c);
      const own = user === c.uid;
      const manage = !c.legacy && !c.deleted && writable && (own || moderate);
      const root = !c.legacy && !c.parent && writable;
      const edited = c.updated > c.created;
      const author = c.deleted ? tr("Commentaire supprimé") : c.author;
      const confirm = manage && deleting === c.id;
      return `<div class="ad-post${hit ? " ad-hit" : ""}" data-comment="${esc(c.id)}">
          ${c.deleted ? '<span class="ad-avatar">' + icon("chat", 14) + "</span>" : avatar(author)}
          <div class="ad-message">
            <div class="ad-byline"><b>${esc(author)}</b>${stamp(c.created)}
              ${!c.parent && c.resolved ? '<span class="ad-resolved" role="img" title="' + tr("Discussion résolue") + '" aria-label="' + tr("Discussion résolue") + '">' + icon("resolve", 16) + "</span>" : ""}
              ${root && !c.resolved ? button("resolve", "resolve", tr("Résoudre la discussion")) : ""}
              ${manage ? button("more", "more", tr("Options du commentaire")) : ""}
            </div>
            ${c.deleted ? "" : sealed ? `<div class="ad-sealed"><strong>${tr("Commentaire chiffré")}</strong>${revealed.has(c.id) ? `<p dir="auto">${esc(revealed.get(c.id))}</p>${button("hide-sealed", "", tr("Masquer"), tr("Masquer"))}` : `<label>${tr("Clé du commentaire")} <input class="ad-unseal-key" type="password" autocomplete="off" spellcheck="false"></label>${button("open-sealed", "", tr("Déchiffrer"), tr("Déchiffrer"))}`}</div>` : `<p dir="auto">${rich(c)}${edited ? ` <small>${tr("(modifié)")}</small>` : ""}</p>`}
            ${c.legacy ? `<small>${tr("Ancien commentaire")}</small>` : ""}
            ${
              manage && (menu === c.id || confirm)
                ? `<div class="ad-menu">
              ${confirm ? `<span>${tr("Supprimer ce commentaire ?")}</span>` : own && !sealed ? button("edit", "", tr("Modifier le commentaire"), tr("Modifier le commentaire")) : ""}
              ${button(confirm ? "remove" : "delete", "", tr("Supprimer"), tr("Supprimer"))}
              ${button("dismiss", confirm ? "" : "close", tr("Annuler"), confirm ? tr("Annuler") : "")}
            </div>`
                : ""
            }
          </div>
        </div>`;
    }
    function draw(anchor) {
      if (locked) return;
      const focused = feed.contains(document.activeElement)
        ? document.activeElement
        : null;
      const prevPost = focused?.closest("[data-comment]")?.dataset.comment;
      const prevThread = focused?.closest("[data-thread]")?.dataset.thread;
      const prevAction = focused?.dataset.disc;
      const terms = normalized(query.value.trim()).split(/\s+/).filter(Boolean);
      const filtered = !!(terms.length || audience);
      const matches = new Set();
      const shown = [];
      const counts = { open: 0, resolved: 0, all: 0 };
      for (const entry of threads) {
        if (contextTarget && !sameTarget(entry.thread[0].anchor, contextTarget))
          continue;
        if (audience && !entry[audience]) continue;
        // Keep replies in context even if the search matches only one post.
        if (terms.length) {
          const size = matches.size;
          for (const [id, content] of entry.index)
            if (terms.every((word) => content.includes(word))) matches.add(id);
          if (matches.size === size) continue;
        }
        counts[entry.state]++;
        counts.all++;
        if (scope === "all" || entry.state === scope) shown.push(entry.thread);
      }
      for (const [key, count] of Object.entries(counts)) {
        ctrl(key).querySelector("span").textContent = count;
        ctrl(key).setAttribute("aria-pressed", String(scope === key));
      }
      for (const key of ["mine", "participated"])
        ctrl(key).setAttribute("aria-pressed", String(audience === key));
      ctrl("clear").hidden = !query.value;
      ctrl("reset").hidden = !filtered;
      const summary =
        shown.length === 1
          ? tr("1 discussion")
          : tr("{0} discussions", shown.length);
      if (q(".ad-results").textContent !== summary)
        q(".ad-results").textContent = summary;
      const resolved = scope === "resolved";
      const position = feed.scrollTop;
      feed.innerHTML = shown.length
        ? shown
            .map((thread) => {
              const c = thread[0];
              return `<section class="ad-thread${reply === c.id ? " ad-current" : ""}" data-thread="${esc(c.id)}">
          ${contextTarget ? "" : quoteMarkup(c.anchor)}
          ${thread.map((c) => post(c, matches.has(c.id))).join("")}
          ${writable && !c.legacy && !c.deleted && !c.resolved ? button("reply", "reply", tr("Répondre"), drafts.has(c.id) && c.id !== reply ? tr("Continuer la réponse") : tr("Répondre")) : ""}
          ${writable && c.resolved ? button("reopen", "reopen", tr("Rouvrir"), tr("Rouvrir")) : ""}
        </section>`;
            })
            .join("")
        : `<div class="ad-empty">${icon(resolved ? "resolve" : "chat", 30)}
          <strong>${filtered ? tr("Aucun résultat") : resolved ? tr("Aucune discussion résolue") : tr("Aucun commentaire")}</strong>
          ${filtered ? button("reset-empty", "", tr("Réinitialiser les filtres"), tr("Réinitialiser les filtres")) : ""}
          ${writable && !resolved && !filtered ? `<span>${tr("Posez une question ou mentionnez une personne avec @.")}</span>` : ""}
        </div>`;
      feed.scrollTop = position;
      // Keep a keyboard user's place after polling or dismissing an action menu.
      if (prevAction && !anchor) {
        const el = Array.from(feed.querySelectorAll("[data-disc]")).find(
          (button) =>
            button.dataset.disc ===
              (["edit", "delete", "remove", "dismiss"].includes(prevAction)
                ? "more"
                : prevAction) &&
            button.closest("[data-comment]")?.dataset.comment === prevPost &&
            button.closest("[data-thread]")?.dataset.thread === prevThread,
        );
        (el || feed).focus({ preventScroll: true });
      }
      if (anchor) {
        const node = [...feed.querySelectorAll("[data-comment]")].find(
          (el) => el.dataset.comment === anchor,
        );
        node?.classList.add("ad-focus");
        node?.scrollIntoView({ block: "center" });
      }
    }
    function hidePeople() {
      options.hidden = true;
      options.replaceChildren();
      matches = [];
      text.removeAttribute("aria-activedescendant");
    }
    function size() {
      text.style.height = "auto";
      text.style.height = text.scrollHeight + "px";
      send.disabled = busy || !text.value.trim();
      q(".ad-controls small").textContent =
        text.value.length >= 7500 ? text.value.length + "/8000" : "";
    }
    function suggestions() {
      const before = text.value.slice(0, text.selectionStart);
      const search = before.match(/(?:^|\s)@([^@\n]{0,80})$/);
      if (!search || text.selectionStart !== text.selectionEnd)
        return hidePeople();
      const term = normalized(search[1]);
      matchStart = before.length - search[1].length - 1;
      matches = people
        .filter((m) => normalized(m.name).includes(term))
        .slice(0, 8);
      if (!matches.length) return hidePeople();
      matchIndex = 0;
      options.innerHTML = matches
        .map(
          (m, i) =>
            `<button id="ad-person-${i}" type="button" data-person="${i}" role="option" aria-selected="${i === 0}">${avatar(m.name)}<span>${esc(m.name)}</span></button>`,
        )
        .join("");
      options.hidden = false;
      text.setAttribute("aria-activedescendant", "ad-person-0");
    }
    function choose(index) {
      const member = matches[index];
      if (!member) return;
      if (
        text.value.length -
          (text.selectionStart - matchStart) +
          member.name.length +
          2 >
        text.maxLength
      )
        return hidePeople();
      text.setRangeText(
        "@" + member.name + " ",
        matchStart,
        text.selectionStart,
        "end",
      );
      selected.add(member.id);
      hidePeople();
      size();
      text.focus({ preventScroll: true });
    }
    function compose(mode, post, focus = true) {
      hidePeople();
      saveDraft();
      if (sealOption) { sealOption.checked = false; sealedPacket = ""; sealReady.hidden = true; sealCode.value = ""; }
      editing = mode === "edit" ? post.id : "";
      if (sealOption) sealOption.closest("label").hidden = !!editing;
      reply = mode === "reply" ? post.id : "";
      const draft = drafts.get(activeDraft());
      text.value = draft?.value ?? (editing ? post.body : "");
      selected = draft?.selected || new Set(editing ? post.mentions : []);
      context.hidden = !reply && !editing;
      context.querySelector("span").textContent = reply
        ? tr("Réponse à {0}", post.author)
        : tr("Modifier le commentaire");
      text.placeholder = reply
        ? tr("Écrire une réponse…")
        : tr("Ajouter un commentaire…");
      text.setAttribute(
        "aria-label",
        editing ? tr("Modifier le commentaire") : text.placeholder,
      );
      send.innerHTML = icon(editing ? "resolve" : "send");
      send.setAttribute(
        "aria-label",
        editing ? tr("Enregistrer") : tr("Publier un commentaire"),
      );
      size();
      if (focus) text.focus({ preventScroll: true });
    }
    function resetComposer() {
      drafts.delete(activeDraft());
      text.value = "";
      compose("new", null, false);
    }
    function apply(result, anchor) {
      const changed = JSON.stringify(result);
      if (!anchor && lastPayload === changed) return;
      const firstLoad = !lastPayload;
      lastPayload = changed;
      posts = [...historical, ...result.comments];
      threads = makeThreads(posts).map((thread) => {
        const visible = thread.filter((c) => !c.deleted);
        return {
          thread,
          state: thread[0].resolved ? "resolved" : "open",
          mine: visible.some((c) => c.mentions.includes(user)),
          participated: visible.some((c) => c.uid === user),
          index: visible.map((c) => [
            c.id,
            normalized(c.author + " " + (isSealed(c) ? "" : c.body) + " " + (c.anchor?.quote || "")),
          ]),
        };
      });
      people = result.mentionable;
      names = new Map(
        [...(host.members || []), ...people].map((m) => [m.id, m.name]),
      );
      writable = result.canComment;
      moderate = result.canModerate;
      form.hidden = !writable;
      if (firstLoad && writable && drafts.has("")) {
        text.value = drafts.get("").value;
        selected = drafts.get("").selected;
      }
      q(".ad-readonly").hidden = writable;
      ctrl("person").hidden = !!sealOption?.checked || !people.length;
      const focus = byId(anchor);
      if (focus) {
        if (scope !== "all")
          scope = byId(keyOf(focus))?.resolved ? "resolved" : "open";
        query.value = "";
        audience = "";
      }
      if (
        (reply &&
          (!byId(reply) || byId(reply).resolved || byId(reply).deleted)) ||
        (editing && (!byId(editing) || byId(editing).deleted))
      )
        compose("new", null, false);
      draw(anchor);
      size();
      const count = makeThreads(result.comments)
        .filter((group) => !group[0].resolved)
        .reduce((n, group) => n + group.filter((c) => !c.deleted).length, 0);
      if (!host.commentCounts) host.commentCounts = Object.create(null);
      Object.defineProperty(host.commentCounts, row?.id || page.id, {
        value: count,
        configurable: true,
        writable: true,
        enumerable: true,
      });
      window.dispatchEvent(
        new CustomEvent("atlas-discussion", { detail: { ...target, count } }),
      );
    }
    async function request(action = "List", args = {}, background = false) {
      if (busy || locked || !sheet.open || (background && pending)) return;
      if (w !== host || p !== page || shared) return close();
      const write = action !== "List";
      const token = ++requestId;
      pending = true;
      if (write) {
        busy = true;
        text.readOnly = true;
        send.disabled = true;
        hidePeople();
      }
      if (!background) notify("");
      let result;
      try {
        result = await api("discussion" + action, { ...target, ...args });
      } catch (err) {
        if (!sheet.open || token !== requestId) return;
        locked =
          [401, 403].includes(err.status) || (err.status === 404 && !write);
        if (locked) {
          clearSealed();
          form.hidden = true;
          feed.replaceChildren();
          posts = [];
          threads = [];
          writable = false;
          editing = reply = menu = deleting = "";
          text.value = query.value = "";
          ctrl("back").focus();
          for (const el of sheet.querySelectorAll(
            ".ad-tabs, .ad-filters, .ad-results, .ad-find, .ad-search",
          ))
            el.hidden = true;
          hidePeople();
        }
        if (!lastPayload) feed.replaceChildren();
        notify(err.message, !locked);
        return;
      } finally {
        if (token === requestId) {
          pending = false;
          busy = false;
          text.readOnly = false;
          size();
        }
      }
      if (token !== requestId || !sheet.open || !result) return;
      if (p !== page || w !== host || shared) return close();
      if (status.classList.contains("ad-error")) notify("");
      if (action === "Add" || action === "Edit") resetComposer();
      menu = deleting = "";
      const anchor =
        action === "Add" || action === "Edit" ? result.commentId : focusId;
      if (result.reload) {
        focusId = anchor;
        return request().then(() => {
          if (
            contextTarget &&
            sheet.open &&
            writable &&
            document.activeElement === ctrl("back")
          )
            text.focus();
        });
      }
      focusId = null;
      apply(result, anchor);
      if (action === "Resolve" || action === "Reopen")
        notify(
          action === "Resolve"
            ? tr("Discussion résolue")
            : tr("Discussion rouverte"),
          false,
          args.commentId,
        );
    }
    form.onsubmit = async (ev) => {
      ev.preventDefault();
      const body = text.value.trim();
      if (!writable || busy || !body) return;
      if (sealOption?.checked) {
        if (!window.AtlasVaultCrypto || !window.crypto?.subtle) return notify(tr("Le chiffrement est indisponible."), true);
        const epoch = privacyEpoch;
        busy = true; size();
        try {
          const { packet, code } = await window.AtlasVaultCrypto.pack({ title: "", body, files: [] });
          if (epoch !== privacyEpoch || !sheet.open || document.hidden) return;
          const envelope = sealedPrefix + packet;
          if (envelope.length > 8000) return notify(tr("Commentaire trop long pour le chiffrement."));
          sealedPacket = envelope;
          sealCode.value = code;
          sealReady.hidden = false;
          text.value = "";
          selected.clear();
          hidePeople();
          sealCode.focus();
        } catch { notify(tr("Le chiffrement a échoué.")); }
        finally { busy = false; size(); }
        return;
      }
      const mentions = people
        .filter((m) => selected.has(m.id) && body.includes("@" + m.name))
        .map((m) => m.id);
      request(editing ? "Edit" : "Add", {
        body,
        mentions,
        ...(!editing && !reply && contextTarget
          ? { anchor: contextTarget }
          : {}),
        ...(editing ? { commentId: editing } : { parentId: reply }),
      });
    };
    if (sealOption) sealOption.onchange = () => {
      sealedPacket = ""; sealReady.hidden = true; sealCode.value = "";
      hidePeople();
      ctrl("person").hidden = sealOption.checked || !people.length;
    };
    text.oninput = () => {
      size();
      if (!sealOption?.checked) suggestions();
    };
    text.onclick = () => { if (!sealOption?.checked) suggestions(); };
    options.onpointerdown = (ev) => ev.preventDefault();
    function search(show) {
      find.hidden = !show;
      ctrl("search").setAttribute("aria-expanded", String(show));
      if (show) {
        hidePeople();
        query.focus();
        query.select();
      } else {
        query.value = "";
        ctrl("search").focus();
      }
    }
    query.oninput = () => {
      if (locked) return;
      menu = deleting = "";
      feed.scrollTop = 0;
      draw();
    };
    sheet.onclick = async (ev) => {
      if (ev.target === sheet) return back();
      const option = ev.target.closest("[data-person]");
      if (option) return choose(+option.dataset.person);
      const control = ev.target.closest("[data-disc]");
      const cmd = control?.dataset.disc;
      if (ev.target !== text) hidePeople();
      if (busy || (locked && cmd !== "back")) return;
      const item =
        control?.closest("[data-comment]")?.dataset.comment ||
        control?.closest("[data-thread]")?.dataset.thread;
      const post = byId(item);
      const prev = menu;
      if (menu || deleting) {
        menu = deleting = "";
        draw();
      }
      if (!cmd) return;
      switch (cmd) {
        case "publish-sealed": {
          if (!sealedPacket) return;
          const body = sealedPacket;
          sealedPacket = ""; sealReady.hidden = true; sealCode.value = "";
          return request("Add", { body, mentions: [], parentId: reply });
        }
        case "cancel-sealed":
          sealedPacket = ""; sealReady.hidden = true; sealCode.value = "";
          break;
        case "hide-sealed":
          revealed.delete(item);
          break;
        case "open-sealed": {
          const input = control.closest(".ad-sealed").querySelector(".ad-unseal-key");
          const code = input.value; input.value = "";
          const epoch = privacyEpoch;
          try {
            const note = await window.AtlasVaultCrypto.unpack(post.body.slice(sealedPrefix.length), code);
            if (epoch !== privacyEpoch || !sheet.open || document.hidden) return;
            revealed.set(item, note.body); draw();
          } catch { if (epoch === privacyEpoch && sheet.open) notify(tr("Clé incorrecte ou commentaire invalide.")); }
          return;
        }
        case "back":
          return back();
        case "search":
          search(find.hidden);
          break;
        case "clear":
          query.value = "";
          query.focus();
          feed.scrollTop = 0;
          break;
        case "open":
        case "resolved":
        case "all":
          scope = cmd;
          feed.scrollTop = 0;
          break;
        case "mine":
        case "participated":
          audience = audience === cmd ? "" : cmd;
          feed.scrollTop = 0;
          break;
        case "reset":
        case "reset-empty":
          audience = "";
          query.value = "";
          feed.scrollTop = 0;
          ctrl(scope).focus();
          break;
        case "reply":
        case "edit":
          compose(cmd, post);
          break;
        case "cancel":
          resetComposer();
          break;
        case "person": {
          text.focus();
          const space = /\S$/.test(text.value.slice(0, text.selectionStart))
            ? " "
            : "";
          if (text.value.length + space.length + 1 > text.maxLength) return;
          text.setRangeText(
            space + "@",
            text.selectionStart,
            text.selectionEnd,
            "end",
          );
          size();
          return suggestions();
        }
        case "more":
          menu = prev === item ? "" : item;
          break;
        case "delete":
          deleting = item;
          break;
        case "remove":
          return request("Delete", { commentId: item });
        case "retry":
          return request();
        case "resolve":
          return request("Resolve", { commentId: item });
        case "reopen":
          return request("Reopen", { commentId: item });
        case "undo": {
          const commentId = status.dataset.undo;
          return request(byId(commentId)?.resolved ? "Reopen" : "Resolve", {
            commentId,
          });
        }
      }
      draw();
      if (menu || deleting) {
        const actions = q(".ad-menu");
        actions?.scrollIntoView({ block: "nearest" });
        actions?.querySelector("button")?.focus({ preventScroll: true });
      }
    };
    function back() {
      if (!options.hidden) return hidePeople();
      if (menu || deleting) {
        menu = deleting = "";
        return draw();
      }
      if (reply || editing) {
        compose("new", null, false);
        return draw();
      }
      close();
    }
    sheet.onkeydown = (ev) => {
      ev.stopPropagation();
      if (ev.isComposing || busy) return;
      if (
        !locked &&
        (ev.ctrlKey || ev.metaKey) &&
        ev.key.toLowerCase() === "f"
      ) {
        ev.preventDefault();
        menu = deleting = "";
        search(true);
        return draw();
      }
      if (ev.key === "Escape") {
        ev.preventDefault();
        if (ev.target === query) {
          search(false);
          return draw();
        }
        return back();
      }
      if (ev.target === query && ev.key === "Enter") {
        ev.preventDefault();
        const hit = q(".ad-hit");
        feed.focus({ preventScroll: true });
        hit?.scrollIntoView({ block: "center" });
        return;
      }
      if (ev.target !== text) return;
      if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) {
        ev.preventDefault();
        return form.requestSubmit();
      }
      if (!matches.length) return;
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") {
        ev.preventDefault();
        options.children[matchIndex].setAttribute("aria-selected", "false");
        matchIndex =
          (matchIndex + (ev.key === "ArrowDown" ? 1 : -1) + matches.length) %
          matches.length;
        const el = options.children[matchIndex];
        el.setAttribute("aria-selected", "true");
        text.setAttribute("aria-activedescendant", el.id);
        el.scrollIntoView({ block: "nearest" });
      } else if (ev.key === "Enter" && !ev.shiftKey) {
        ev.preventDefault();
        choose(matchIndex);
      }
    };
    sheet.oncancel = (ev) => {
      ev.preventDefault();
      back();
    };
    const viewport = window.visualViewport;
    function fit() {
      if (!viewport) return;
      sheet.classList.toggle("ad-compact", viewport.height < 460);
      sheet.style.setProperty("--ad-vh", viewport.height + "px");
      sheet.style.setProperty("--ad-top", viewport.offsetTop + "px");
    }
    const timer = setInterval(() => {
      if (!document.hidden && !menu && !deleting && !editing && options.hidden)
        request("List", {}, true);
    }, 25000);
    function close() {
      if (!sheet.isConnected) return;
      clearSealed();
      document.removeEventListener("visibilitychange", visibilityChanged);
      clearInterval(timer);
      clearTimeout(messageTimer);
      viewport?.removeEventListener("resize", fit);
      viewport?.removeEventListener("scroll", fit);
      if (sheet.open) sheet.close();
      sheet.remove();
      active = null;
      if (!locked && writable && !busy) {
        saveDraft();
        // Editing never caches someone else's comment or an old server copy.
        for (const id of drafts.keys())
          if (id.startsWith("edit-")) drafts.delete(id);
        if (drafts.size) {
          recentDrafts.set(cacheKey, drafts);
          if (recentDrafts.size > 20)
            recentDrafts.delete(recentDrafts.keys().next().value);
        }
      }
      if (source?.isConnected) source.focus({ preventScroll: true });
      else if (!row)
        document
          .querySelector("main>header [data-a=discuss]")
          ?.focus({ preventScroll: true });
    }
    viewport?.addEventListener("resize", fit);
    viewport?.addEventListener("scroll", fit);
    fit();
    sheet.onclose = close;
    sheet.showModal();
    ctrl("back").focus({ preventScroll: true });
    return request();
  }
  window.AtlasDiscussion = { open };
})();
