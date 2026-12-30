// A revision is the snapshot immediately BEFORE the listed edit.
(() => {
  "use strict";
  let active;
  function node(tag, cls, value) {
    const el = document.createElement(tag);
    el.className = "ah-" + cls;
    if (value != null) el.textContent = value;
    return el;
  }
  function button(cls, label, click) {
    const el = node("button", cls, label);
    el.type = "button";
    el.addEventListener("click", click);
    return el;
  }
  function iconButton(cls, label, path, click) {
    const el = button(cls, "", click);
    el.title = label;
    el.setAttribute("aria-label", label);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    svg.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(svg.namespaceURI, "path");
    p.setAttribute("d", path);
    svg.append(p);
    el.append(svg);
    return el;
  }
  function open({
    title,
    locale = window.AtlasI18n.locale,
    tr = window.AtlasI18n.t,
    load,
    restore,
    canRestore,
  }) {
    active?.();
    const day = new Intl.DateTimeFormat(locale, { dateStyle: "long" });
    const time = new Intl.DateTimeFormat(locale, { timeStyle: "medium" });
    const dialog = node("dialog", "dialog");
    dialog.classList.add("ndb-overlay");
    dialog.setAttribute("aria-label", tr("Historique des versions"));
    const header = node("div", "header");
    const label = node("div", "label");
    label.append(
      node("strong", "heading", tr("Historique des versions")),
      node("span", "subtitle", title || tr("Sans titre")),
    );
    const back = iconButton(
      "back",
      tr("Retour"),
      "M20 12H4m7-7-7 7 7 7",
      goBack,
    );
    const close = iconButton(
      "close",
      tr("Fermer"),
      "M6 6l12 12M6 18 18 6",
      dispose,
    );
    header.append(back, label, close);
    const workspace = node("div", "workspace");
    const list = node("div", "list");
    const detail = node("div", "detail");
    const footer = node("div", "footer");
    workspace.append(list, detail);
    dialog.append(header, workspace, footer);
    let request = 0,
      selected,
      current,
      busy = false,
      disposed = false,
      confirming = false;
    function dispose() {
      if (disposed) return;
      disposed = true;
      request++;
      if (active === dispose) active = undefined;
      if (dialog.open) dialog.close();
      dialog.remove();
    }
    function status(host, message, action, actionLabel = tr("Réessayer")) {
      const box = node("div", "status");
      const text = node("span", "message", message);
      text.setAttribute("role", action ? "alert" : "status");
      box.append(text);
      if (action) box.append(button("retry", actionLabel, action));
      host.replaceChildren(box);
    }
    // Mark lines unique to this side without a quadratic diff or a DOM
    // node per word. Long imports remain selectable as a plain text node.
    function highlight(body, text, other) {
      if (
        !text ||
        !other ||
        text === other ||
        text.length + other.length > 100000
      )
        return;
      const lines = text.split("\n", 501);
      if (lines.length > 500) return;
      const known = new Set(other.split("\n"));
      const fragment = document.createDocumentFragment();
      lines.forEach((line, index) => {
        if (index) fragment.append("\n");
        fragment.append(
          line && !known.has(line) ? node("mark", "difference", line) : line,
        );
      });
      body.replaceChildren(fragment);
    }
    function pane(value, heading, other) {
      const el = node("section", "pane");
      el.tabIndex = 0;
      el.setAttribute("aria-label", heading);
      const name = node("h3", "title", value.title || tr("Sans titre"));
      if (other && value.title !== other.title)
        name.classList.add("ah-changed");
      const body = node("div", "body", value.text || tr("Aucun texte"));
      if (!value.text) body.classList.add("ah-empty");
      if (other) highlight(body, value.text, other.text);
      el.append(node("div", "caption", heading), name, body);
      return el;
    }
    function goBack() {
      if (busy) return;
      request++;
      confirming = false;
      const origin = selected;
      selected?.removeAttribute("aria-current");
      selected = undefined;
      dialog.classList.remove("ah-selected");
      footer.replaceChildren();
      detail.replaceChildren(pane(current, tr("Version actuelle")));
      origin?.focus({ preventScroll: true });
    }
    function describe(entry) {
      return entry.author
        ? tr("Avant la modification de {0}", entry.author)
        : tr("Avant la modification");
    }
    async function refresh() {
      if (busy) return;
      const id = ++request;
      selected = undefined;
      confirming = false;
      dialog.classList.remove("ah-selected");
      detail.replaceChildren();
      footer.replaceChildren();
      status(list, tr("Chargement des versions…"));
      try {
        const data = await load();
        if (id !== request) return;
        current = data.current;
        detail.replaceChildren(pane(current, tr("Version actuelle")));
        list.replaceChildren();
        const retention = node(
          "p",
          "retention",
          tr(
            "Jusqu’à 30 modifications de titre ou de texte sont conservées pour l’ensemble de l’espace.",
          ),
        );
        if (!data.entries.length) {
          status(list, tr("Aucune version antérieure"));
          list.append(retention);
          return;
        }
        let group;
        for (const entry of data.entries) {
          const date = day.format(entry.at);
          if (date !== group) {
            group = date;
            list.append(node("h3", "day", date));
          }
          const row = button("entry", "", () => preview(entry, row));
          const info = node("div", "info");
          const tags = { title: tr("Titre"), body: tr("Texte") };
          info.append(node("time", "time", time.format(entry.at)));
          for (const key of entry.fields || []) {
            if (Object.hasOwn(tags, key))
              info.append(node("span", "tag", tags[key]));
          }
          row.append(
            info,
            node("strong", "name", entry.title || tr("Sans titre")),
            node("span", "author", describe(entry)),
          );
          list.append(row);
        }
        list.append(retention);
        list.scrollTop = 0;
      } catch {
        if (id === request)
          status(list, tr("Impossible de charger les versions."), refresh);
      }
    }
    async function preview(entry, row) {
      if (busy) return;
      const id = ++request;
      confirming = false;
      selected?.removeAttribute("aria-current");
      selected = row;
      row.setAttribute("aria-current", "true");
      dialog.classList.add("ah-selected");
      footer.replaceChildren();
      status(detail, tr("Chargement des versions…"));
      back.focus({ preventScroll: true });
      try {
        const data = await load(entry.version);
        if (id !== request) return;
        current = data.current;
        const panels = node("div", "panels");
        panels.append(
          pane(data.previous, tr("Version antérieure"), current),
          pane(current, tr("Version actuelle"), data.previous),
        );
        const context = node(
          "div",
          "context",
          day.format(entry.at) +
            " · " +
            time.format(entry.at) +
            " · " +
            describe(entry) +
            " · " +
            tr("Aperçu en texte brut"),
        );
        detail.replaceChildren(context, panels);
        if (canRestore === true && typeof restore === "function")
          actions(entry);
      } catch {
        if (id === request)
          status(detail, tr("Impossible de charger les versions."), () =>
            preview(entry, row),
          );
      }
    }
    function actions(entry, confirm = false) {
      confirming = confirm;
      footer.replaceChildren();
      if (!confirm) {
        const begin = button("begin", tr("Restaurer cette version"), () =>
          actions(entry, true),
        );
        footer.append(begin);
        return;
      }
      const warning = node("div", "warning");
      warning.setAttribute("role", "alert");
      warning.append(
        node("strong", "prompt", tr("Restaurer le titre et le texte ?")),
        node(
          "span",
          "notice",
          tr(
            "Seuls le titre et le texte mis en forme seront remplacés. Les propriétés et les fichiers resteront inchangés.",
          ),
        ),
      );
      const cancel = button("cancel", tr("Annuler"), () => {
        actions(entry);
        footer.querySelector(".ah-begin").focus();
      });
      const submit = button("submit", tr("Confirmer la restauration"), () =>
        commit(entry),
      );
      footer.append(warning, cancel, submit);
      cancel.focus();
    }
    async function commit(entry) {
      if (disposed || busy || !confirming) return;
      confirming = false;
      busy = true;
      const id = ++request;
      list.inert = true;
      back.disabled = close.disabled = true;
      status(footer, tr("Restauration en cours…"));
      try {
        const ok = await restore(entry.version);
        if (id !== request) return;
        if (ok !== false) return dispose();
        status(
          footer,
          tr("Le contenu a changé. Rechargez les versions avant de continuer."),
          refresh,
          tr("Recharger les versions"),
        );
      } catch {
        if (id === request)
          status(
            footer,
            tr("Impossible de restaurer cette version."),
            refresh,
            tr("Recharger les versions"),
          );
      } finally {
        busy = false;
        list.inert = false;
        back.disabled = close.disabled = false;
      }
    }
    dialog.addEventListener("close", dispose);
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      if (busy) return;
      if (confirming) footer.querySelector(".ah-cancel").click();
      else if (selected) goBack();
      else dispose();
    });
    dialog.addEventListener("keydown", (event) => event.stopPropagation());
    dialog.addEventListener("click", (event) => {
      if (event.target === dialog && !busy) dispose();
    });
    active = dispose;
    document.body.append(dialog);
    dialog.showModal();
    refresh();
    return dispose;
  }
  window.AtlasHistory = Object.freeze({ open, close: () => active?.() });
})();
