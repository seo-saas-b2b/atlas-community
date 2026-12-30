// Database rows and board cards share the same block editor as workspace pages.
(function () {
  "use strict";
  const tr =
    window.AtlasI18n?.t ||
    ((s, ...v) => s.replace(/\{(\d+)\}/g, (_, n) => v[n]));
  const icons = {
    clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 6v6l4 2",
    back: "M20 12H4m7 7-7-7 7-7",
    close: "m6 6 12 12M6 18 18 6",
    previous: "m6 15 6-6 6 6",
    next: "m6 9 6 6 6-6",
    color:
      "M20 14a9 9 0 1 0-8 7c2 0 3-1 2-3s0-3 2-3h2Z M6 11h.5 M9 7h.5 M14 7h.5 M17 11h.5",
    expand: "M14 4h6v6m-8 2 8-8M4 14v6h6M4 20l6-6",
    reduce: "M20 10h-6V4m0 6 6-6M4 14h6v6m0-6-6 6",
    copy: "M9 9h12v12H9zM5 15H3V3h12v2",
    link: "M10 14l4-4M7 10l-2 2a5 5 0 0 0 7 7l2-2m-4-10 2-2a5 5 0 0 1 7 7l-2 2",
    table: "M3 4h18v16H3zM3 9h18M10 9v11",
    more: "M5 12h.2M12 12h.2M19 12h.2",
    comments: "M4 4h16v13H9l-5 4zm4 5h8m-8 4h5",
    send: "M12 20V4m-7 7 7-7 7 7",
    person: "M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0ZM4 21c0-8 16-8 16 0",
    date: "M4 5h16v16H4zM4 10h16M8 3v4m8-4v4",
    flag: "M5 21V4q4-3 8 0t7 0v10q-3 3-7 0t-8 0",
    status: "M21 12a9 9 0 1 1-9-9m4 1 1 .5m2.5 2 .6 1",
    text: "M3 6h18M3 12h18M3 18h10",
    number: "M10 3 6 21M18 3l-4 18M4 9h17M3 15h17",
    menu: "M5 7h14M5 12h14M5 17h14",
    emoji:
      "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0Zm-13 2q4 5 8 0M9 9h.1m5.8 0h.1",
    plus: "M12 5v14M5 12h14",
    trash: "M4 6h16M9 6V3h6v3m-9 0 1 15h10l1-15M10 10v7m4-7v7",
    image:
      "M3 4h18v16H3zM3 17l5-5 4 4 4-5 5 6M10 8a1 1 0 1 1-2 0 1 1 0 1 1 2 0",
    file: "m9 12 6-6c4-4 8 1 5 4l-9 9c-6 6-13-1-7-7l9-9m-4 9c-2 2 0 5 3 2l5-5",
    paper: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6M9 16h4",
    done: "m5 12 5 5L20 6",
    bolt: "M14 2 4 14h7l-1 8 10-13h-7z",
    download: "M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4",
    open: "M14 4h6v6m0-6L10 14m-1-9H4v15h15v-5",
  };
  const svg = (key, n = 17) =>
    `<svg aria-hidden="true" width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${key === "more" ? 3.4 : 1.75}" stroke-linecap="round" stroke-linejoin="round"><path d="${icons[key] || icons.text}"/></svg>`;
  const e = (s) =>
    String(s ?? "").replace(
      /[<>"'&]/g,
      (c) =>
        ({
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
          "&": "&amp;",
        })[c],
    );
  const button = (cmd, key, label, show = false) =>
    `<button type="button" class="rc-btn" data-rc="${cmd}" aria-label="${e(label)}" title="${e(label)}">${svg(key)}${show ? `<span>${e(label)}</span>` : ""}</button>`;
  const url = (v) => typeof v === "string" && /^https?:\/\/[^\s<>"]+$/i.test(v);
  const isMedia = (v) => typeof v === "string" && /^\/media\/[\w.-]+$/.test(v);
  const isImg = (t) => /^image\/(?:png|jpeg|webp|gif|avif)$/i.test(t);
  const emojis = Array.from(
    "📌📝📋🗓💬💡📊💼🎯🧩✅🚀🎨📂📚📍🔎⚡🌐📈📣🎬📷🔥🛠🏁🔖🧠🧪📎⏳💻",
  );
  function autoSize(el) {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }
  window.showAtlasRecord = function ({
    row,
    db,
    opts,
    el,
    notify,
    draw,
    visible,
    value: dbValue,
    fieldName,
    fieldType,
    field,
    fieldColor,
    typeIcon,
    choose,
    format,
    fieldTypePicker,
    propMenu,
    yes,
    tint,
    colorChoices,
    hidden,
    columns,
    display,
    remove,
    saveTemplate,
    open,
    full = false,
    fresh = false,
  }) {
    const locale = window.AtlasI18n?.locale || "fr-FR";
    const optionLabel = (key, value) =>
      key === "status" || key === "priority"
        ? (window.AtlasI18n?.label(db, key, value) ?? value)
        : value;
    const ro = !!opts.readonly,
      schemaLocked = ro || !!opts.contentOnly,
      // Older data predates the server-managed discussions table.
      localComments =
        !opts.contentOnly && (!("discuss" in opts) || (!ro && !opts.discuss)),
      legacy = Array.isArray(row.comments) ? row.comments : [],
      lifecycle = new AbortController(),
      { signal } = lifecycle;
    const draft = () => !db.rows.includes(row);
    let disposed = false,
      editor,
      revisionTimer,
      expanded = false,
      activeField,
      popupOwner,
      changed = false,
      pendingFiles = 0;
    const sheet = document.createElement("dialog");
    sheet.className = "atlas-record ndb-overlay";
    sheet.classList.toggle("rc-full", full);
    function paint() {
      for (const token of [...sheet.classList])
        if (token.startsWith("ndb-tint-")) sheet.classList.remove(token);
      sheet.classList.add(tint(row.background));
      sheet.classList.toggle(
        "rc-painted",
        !!row.background && row.background !== "default",
      );
    }
    paint();
    sheet.setAttribute("aria-label", opts.name || tr("Fiche"));
    const q = (s) => sheet.querySelector(s);
    let detachReaders;
    const title = () => String(display(row.title) || tr("Sans titre"));
    let rowSequence = visible().slice();
    let pos = rowSequence.indexOf(row);
    const focusOrigin = document.activeElement;
    const user = opts.user || {};
    const recordLink = () => opts.recordLink?.(row.id);
    sheet.innerHTML = `<div class="rc-frame">
      <div class="rc-top">
        ${button("close", "back", tr("Retour à la base"))}
        <button type="button" class="rc-crumb" data-rc="close" title="${e(opts.name)}">${svg("table", 16)}<span>${e(opts.name || tr("Base de données"))}</span></button>
        <span class="rc-save" role="status"></span>
        <div class="rc-nav">${button("prev", "previous", tr("Fiche précédente"))}${button("next", "next", tr("Fiche suivante"))}</div>
        ${button("expand", full ? "reduce" : "expand", full ? tr("Revenir au volet") : tr("Ouvrir en pleine page"))}
        ${button("discussion", "comments", tr("Commentaires"))}
        ${button("more", "more", tr("Options de la fiche"))}
      </div>
      <div class="record-scroll">
       <div class="rc-cover-slot"></div>
       <div class="rc-page">
        <div class="rc-heading">
        <button type="button" class="rc-icon" data-rc="icon" aria-label="${tr("Modifier l’icône")}" ${ro ? "disabled" : ""}></button>
        <textarea rows="1" class="rc-title" aria-label="${tr("Titre de la fiche")}" placeholder="${tr("Sans titre")}" enterkeyhint="next" ${ro ? "readonly" : ""}>${e(display(row.title))}</textarea>
        </div>
        <section class="rc-props" aria-label="${tr("Propriétés")}"></section>
        <section class="rc-files" aria-label="${tr("Pièces jointes")}"></section>
        <div class="rc-rule"></div>
        <section class="record-body" aria-label="${tr("Contenu de la fiche")}"></section>
        <section class="rc-children" aria-label="${tr("Sous-pages")}"></section>
        <section class="rc-comments" hidden aria-label="${tr("Commentaires")}"></section>
       </div>
      </div>
      <div class="rc-pop" hidden></div>
      <div class="rc-message" role="status" hidden></div>
      <input type="file" class="rc-picker" hidden multiple>
    </div>`;
    document.body.append(sheet);
    const heading = q(".rc-title"),
      body = q(".record-body"),
      props = q(".rc-props"),
      pop = q(".rc-pop"),
      scroller = q(".record-scroll"),
      messages = q(".rc-message"),
      discussion = q(".rc-comments");
    const on = (node, kind, fn, opts = {}) =>
      node?.addEventListener(kind, fn, { ...opts, signal });
    const message = (t) => {
      messages.textContent = t;
      messages.hidden = false;
      clearTimeout(revisionTimer);
      revisionTimer = setTimeout(() => (messages.hidden = true), 3200);
    };
    const actionBtn = (key) => q('[data-rc="' + key + '"]');
    function navigation() {
      actionBtn("prev").disabled = draft() || pos < 1;
      actionBtn("next").disabled =
        draft() || pos < 0 || pos + 1 >= rowSequence.length;
      q(".rc-nav").hidden =
        actionBtn("prev").disabled && actionBtn("next").disabled;
      actionBtn("discussion").hidden = opts.discuss
        ? draft()
        : !localComments || (ro && !row.comments?.length);
      actionBtn("discussion").classList.toggle(
        "rc-unread",
        !!row.comments?.length || !!opts.commentCounts?.[row.id],
      );
      actionBtn("icon").innerHTML =
        row.icon && window.AtlasDecoration
          ? window.AtlasDecoration.icon(row.icon, 28)
          : row.emoji
            ? e(row.emoji)
            : svg("paper", 27);
      actionBtn("icon").classList.toggle("rc-noicon", !row.emoji && !row.icon);
    }
    function recordCover() {
      if (!window.AtlasDecoration) return;
      const slot = q(".rc-cover-slot");
      slot.innerHTML = window.AtlasDecoration.cover(row, ro) || "";
      const element = slot.querySelector(".page-cover");
      if (!ro && element)
        window.AtlasDecoration.bindCover({
          element,
          current: row,
          upload: opts.upload,
          onPick: applyCover,
        });
    }
    function applyCover(patch) {
      if (disposed || ro) return;
      Object.assign(row, patch);
      recordCover();
      edit();
    }
    function pickIcon(anchor, menu) {
      if (!window.AtlasDecoration) return showEmoji(menu);
      return window.AtlasDecoration.chooseIcon({
        current: row.icon || row.emoji,
        upload: opts.upload,
        anchor,
        onPick: (icon) => {
          if (disposed || ro) return;
          row.icon = icon;
          delete row.emoji;
          navigation();
          edit();
        },
      });
    }
    function edit() {
      if (ro || disposed) return;
      const isDraft = draft();
      changed = true;
      notify();
      for (const node of props.querySelectorAll("[data-rc-result]")) {
        const v = value(node.dataset.rcResult);
        node.textContent = v === "" ? tr("Vide") : String(v ?? "");
      }
      if (isDraft && !draft()) {
        detachReaders = opts.attachReaders?.(q(".rc-top"), row);
        rowSequence = visible().slice();
        pos = rowSequence.indexOf(row);
        navigation();
        opts.onRecord?.(row, full);
      }
    }
    function finish(redraw = true) {
      if (disposed) return;
      window.AtlasPicker?.close();
      disposed = true;
      detachReaders?.();
      editor?.destroy();
      lifecycle.abort();
      resize?.disconnect();
      clearTimeout(revisionTimer);
      if (sheet.open) sheet.close();
      sheet.remove();
      opts.onRecord?.(null, false);
      if (changed) opts.flush?.();
      if (redraw && el.isConnected && changed) draw();
      if (redraw && !draft()) {
        const match = [...el.querySelectorAll("[data-open]")].find(
          (x) => x.dataset.open === String(row.id),
        );
        (focusOrigin?.isConnected ? focusOrigin : match)?.focus({
          preventScroll: true,
        });
      }
    }
    function leave() {
      if (pendingFiles) {
        message(tr("Envoi en cours…"));
        return false;
      }
      finish();
      return true;
    }
    function switchRow(r) {
      if (r && leave()) open(r.id, { full });
    }
    function hideMenu(focus = false) {
      if (popupOwner) {
        popupOwner.setAttribute("aria-expanded", "false");
        if (focus) popupOwner.focus({ preventScroll: true });
      }
      popupOwner = null;
      pop.hidden = true;
      pop.replaceChildren();
      activeField = null;
    }
    function positionMenu() {
      if (!popupOwner || pop.hidden) return;
      const a = popupOwner.getBoundingClientRect(),
        width = innerWidth,
        height = window.visualViewport?.height || innerHeight;
      const top = window.visualViewport?.offsetTop || 0;
      const room = height - 18;
      pop.style.maxHeight = Math.min(440, room) + "px";
      const fromLeft =
        activeField || popupOwner === actionBtn("icon")
          ? a.left
          : a.right - pop.offsetWidth;
      pop.style.left =
        Math.max(9, Math.min(width - pop.offsetWidth - 9, fromLeft)) + "px";
      pop.style.top =
        Math.max(
          top + 8,
          Math.min(
            top + height - pop.offsetHeight - 8,
            a.bottom + 5 + pop.offsetHeight <= top + height
              ? a.bottom + 5
              : a.top - pop.offsetHeight - 5,
          ),
        ) + "px";
    }
    function popup(owner, markup, aria, key) {
      hideMenu();
      popupOwner = owner;
      activeField = key;
      owner.setAttribute("aria-expanded", "true");
      pop.innerHTML = markup;
      pop.setAttribute("aria-label", aria);
      pop.hidden = false;
      positionMenu();
      pop
        .querySelector("input,button:not(:disabled)")
        ?.focus({ preventScroll: true });
    }
    function showOptions() {
      const actions = [
        !draft() &&
          opts.recordLink &&
          button("copy", "link", tr("Copier le lien"), true),
        !draft() &&
          opts.versions &&
          button("versions", "clock", tr("Historique des versions"), true),
        button("export", "download", tr("Exporter le texte"), true),
        !draft() &&
          opts.calm &&
          button("calm", "bolt", tr("Demander à Calm"), true),
      ];
      if (!ro) {
        actions.push(
          "<hr>",
          button("change-icon", "emoji", tr("Modifier l’icône"), true),
          window.AtlasDecoration &&
            button("record-cover", "paper", tr("Couverture"), true),
          button("background", "color", tr("Arrière-plan"), true),
        );
        if (opts.upload)
          actions.push(
            button("image", "image", tr("Insérer une image"), true),
            button("attach", "file", tr("Joindre un fichier"), true),
          );
        if (!schemaLocked && opts.createChild && !draft())
          actions.push(
            button("child", "plus", tr("Ajouter une sous-page"), true),
          );
        if (!draft()) {
          actions.push(button("duplicate", "copy", tr("Dupliquer"), true));
          if (!schemaLocked && saveTemplate)
            actions.push(
              button("template", "table", tr("Enregistrer comme modèle"), true),
            );
          if (!schemaLocked)
            actions.push(
              "<hr>",
              button("delete", "trash", tr("Supprimer"), true),
            );
        }
      }
      popup(
        actionBtn("more"),
        actions.filter(Boolean).join(""),
        tr("Options de la fiche"),
      );
    }
    const available = () =>
      columns().filter(
        (k) =>
          ![
            "__proto__",
            "id",
            "notesHTML",
            "constructor",
            "prototype",
          ].includes(k),
      );
    function preferred() {
      const keys = available().filter(
        (k) => !hidden.has(k) || (k === "assignee" && row.assignee),
      );
      const core = ["status", "assignee", "due", "priority"].filter((k) =>
        keys.includes(k),
      );
      const special = keys.filter((k) =>
        /^(?:Assigned to|Assign to|Project|Decision|Country|Platform|Topic|Équipe|Responsable|Tags)$/i.test(
          fieldName(k),
        ),
      );
      return [
        ...new Set([
          ...core,
          ...special,
          ...keys.filter(
            (k) =>
              row[k] &&
              String(row[k]).length < 85 &&
              !/^notes?$|^comment$/i.test(fieldName(k)) &&
              !url(row[k]),
          ),
        ]),
      ].slice(0, core.length === 4 && special.length ? 5 : 4);
    }
    function value(k) {
      if (fieldType(k) === "formula")
        return dbValue
          ? dbValue(row, k)
          : window.AtlasFormulas?.value(db, row, k);
      return (
        row[k] ??
        (k === "priority" ? "Moyenne" : k === "status" ? "À faire" : "")
      );
    }
    function cell(k) {
      const v = String(display(value(k)) ?? "");
      const type = fieldType(k),
        label = fieldName(k);
      const isLink = url(v);
      const icon = k === "priority" ? svg("flag", 16) : typeIcon(type);
      const content =
        fieldTypePicker(type) || type === "checkbox"
          ? format(k, value(k))
          : e(v);
      const shown =
        content || '<span class="rc-none">' + tr("Vide") + "</span>";
      const labelValue =
        type === "checkbox"
          ? yes(row[k])
            ? tr("Oui")
            : tr("Non")
          : optionLabel(k, v) || tr("Vide");
      const control =
        ro || type === "formula"
          ? `<div class="rc-value" ${type === "formula" ? `data-rc-result="${e(k)}"` : ""}>${shown}</div>`
          : `<button type="button" class="rc-value" data-prop="${e(k)}" aria-label="${e(label + " · " + labelValue)}" ${type === "checkbox" ? `role="checkbox" aria-checked="${yes(row[k])}"` : fieldTypePicker(type) ? 'aria-haspopup="dialog"' : ""}>${shown}</button>`;
      const name = `${icon}<span>${e(label)}</span>`;
      return `<div class="rc-field ${tint(fieldColor(k))} ${fieldColor(k) !== "default" ? "rc-painted-field" : ""}">${schemaLocked ? `<div class="rc-label" title="${e(label)}">${name}</div>` : `<button class="rc-label" title="${e(tr("Modifier {0}", label))}" data-rc-field="${e(k)}">${name}</button>`}<div class="rc-control">${control}${opts.cellComment && !draft() ? `<button type="button" class="rc-comment-cell" data-comment-property="${e(k)}" aria-label="${e(tr("Commentaires") + " · " + label)}">${svg("comments", 15)}</button>` : ""}${isLink ? `<a href="${e(v)}" aria-label="${tr("Ouvrir le lien")}" target="_blank" rel="noopener noreferrer">${svg("open")}</a>` : ""}</div></div>`;
    }
    function renderProps() {
      const first = preferred(),
        others = available()
          .filter((k) => !first.includes(k))
          .sort((a, b) => Number(hidden.has(a)) - Number(hidden.has(b)));
      props.innerHTML =
        first.map(cell).join("") +
        (others.length
          ? `<button type="button" class="rc-fold" data-rc="properties" aria-expanded="${expanded}">${svg(expanded ? "previous" : "next", 16)}${expanded ? tr("Réduire les propriétés") : others.length === 1 ? tr("Afficher {0} autre propriété", others.length) : tr("Afficher {0} autres propriétés", others.length)}</button>` +
            (expanded ? others.map(cell).join("") : "")
          : "") +
        (!schemaLocked && (!others.length || expanded)
          ? `<button type="button" class="rc-fold rc-add-field" data-rc-field="">${svg("plus", 16)}${tr("Ajouter une propriété")}</button>`
          : "");
    }
    function editProperty(btn) {
      const k = btn.dataset.prop,
        v = String(display(value(k)) ?? "");
      if (ro || fieldType(k) === "formula" || !available().includes(k)) return;
      if (fieldTypePicker(fieldType(k)) || fieldType(k) === "checkbox") {
        hideMenu();
        choose(btn, row, k, edit, (state) => {
          if (disposed || !state.changed) return;
          if (["outside", "replace", "tab"].includes(state.reason)) {
            const fieldNode = btn.closest(".rc-field");
            if (fieldNode) fieldNode.outerHTML = cell(k);
          } else {
            renderProps();
            [...props.querySelectorAll("[data-prop]")]
              .find((x) => x.dataset.prop === k)
              ?.focus({ preventScroll: true });
          }
        });
        return;
      }
      const type = fieldType(k),
        long = type === "text" && (v.length > 65 || v.includes("\n"));
      const input = document.createElement(long ? "textarea" : "input");
      if (!long) input.type = type === "phone" ? "tel" : type;
      if (type === "number") input.step = "any";
      input.className = "rc-edit";
      input.value = v;
      input.setAttribute("aria-label", fieldName(k));
      const start = input.value;
      let cancel = false;
      input.onkeydown = (ev) => {
        if (ev.isComposing) return;
        if (ev.key === "Escape") {
          ev.stopPropagation();
          ev.preventDefault();
          cancel = true;
          input.blur();
        }
        if (ev.key === "Enter" && (!long || ev.metaKey || ev.ctrlKey)) {
          ev.preventDefault();
          input.blur();
        }
      };
      input.onblur = () => {
        if (!cancel && input.value !== start && input.validity.valid) {
          row[k] =
            type === "number" && input.value !== ""
              ? Number(input.value)
              : input.value;
          edit();
          const item = input.closest(".rc-field");
          if (item) item.outerHTML = cell(k);
        } else {
          if (!input.validity.valid) message(tr("Valeur invalide"));
          input.replaceWith(btn);
        }
      };
      btn.replaceWith(input);
      input.focus();
      if (long) autoSize(input);
    }

    function renderFiles() {
      const attachments = Array.isArray(row.attachments) ? row.attachments : [];
      q(".rc-files").innerHTML = attachments
        .map((file, i) =>
          isMedia(file.url)
            ? `<div><a target="_blank" rel="noopener" href="${e(file.url)}">${isImg(file.type) ? `<img loading="lazy" src="${e(file.url)}" alt="">` : svg("file")}<span>${e(file.name)}</span>${svg("open", 14)}</a>${ro ? "" : button("detach-" + i, "close", tr("Détacher ce fichier"))}</div>`
            : "",
        )
        .join("");
    }
    function renderChildren() {
      const shown = new Set(
        [...body.querySelectorAll('a[href^="#page="]')].map((a) =>
          new URLSearchParams(a.getAttribute("href").slice(1)).get("page"),
        ),
      );
      q(".rc-children").innerHTML = (opts.pages || [])
        .filter(
          (page) =>
            page.parent === opts.pageId &&
            page.sourceRow === row.id &&
            !page.deleted &&
            !shown.has(page.id),
        )
        .map(
          (page) =>
            `<a href="#page=${encodeURIComponent(page.id)}">${svg("paper")}${e(page.title || tr("Sans titre"))}</a>`,
        )
        .join("");
    }
    function renderDiscussion() {
      if (!localComments) return;
      const comments = Array.isArray(row.comments) ? row.comments : [];
      discussion.innerHTML =
        `<h3>${tr("Commentaires")}${comments.length ? " · " + comments.length : ""}</h3>` +
        comments
          .map(
            (c, i) =>
              `<div class="rc-comment"><i class="rc-avatar">${e((c.name || "?").slice(0, 1).toUpperCase())}</i><div><b>${e(c.name)}</b> <time>${e(new Date(c.at).toLocaleString(locale, { dateStyle: "short", timeStyle: "short" }))}</time><p>${e(c.text)}</p></div>${ro || !user.id || user.id !== c.author ? "" : button("discard-" + i, "trash", tr("Supprimer mon commentaire"))}</div>`,
          )
          .join("") +
        (ro
          ? ""
          : `<form class="rc-add"><textarea rows="1" placeholder="${tr("Ajouter un commentaire…")}" aria-label="${tr("Ajouter un commentaire")}" maxlength="8000" required></textarea><button type="submit" class="rc-btn" aria-label="${tr("Publier un commentaire")}">${svg("send")}</button></form>`);
      if (!ro) {
        const form = discussion.querySelector("form"),
          field = form.querySelector("textarea");
        field.oninput = () => autoSize(field);
        field.onkeydown = (ev) => {
          if (
            (ev.ctrlKey || ev.metaKey) &&
            ev.key === "Enter" &&
            !ev.isComposing
          ) {
            ev.preventDefault();
            form.requestSubmit();
          }
        };
        form.onsubmit = (ev) => {
          ev.preventDefault();
          const text = field.value.trim();
          if (!text) return;
          row.comments = [
            ...comments,
            {
              id: crypto.randomUUID(),
              author: user.id || "",
              name: user.name || tr("Membre"),
              text,
              at: Date.now(),
            },
          ];
          edit();
          navigation();
          renderDiscussion();
          discussion.scrollIntoView({ block: "end" });
        };
      }
    }
    function indicator(t) {
      const label = q(".rc-save");
      label.textContent = ro
        ? opts.discuss && opts.canComment
          ? tr("Commentaires autorisés")
          : tr("Lecture seule")
        : t;
      label.title = label.textContent;
      label.toggleAttribute("data-saving", t === tr("Enregistrement…"));
      label.toggleAttribute(
        "data-alert",
        !ro && !!t && t !== tr("Enregistrement…"),
      );
    }
    function showEmoji(fromMenu = false) {
      popup(
        actionBtn(fromMenu ? "more" : "icon"),
        (fromMenu
          ? button("go-back", "back", tr("Icône"), true) + "<hr>"
          : "") +
          '<div class="rc-emojis">' +
          emojis
            .map(
              (icon) =>
                `<button type="button" data-emoji="${icon}">${icon}</button>`,
            )
            .join("") +
          "</div>" +
          button("unset", "close", tr("Retirer l’icône"), true),
        tr("Icône de la fiche"),
      );
    }
    const picker = q(".rc-picker");
    async function upload(file) {
      pendingFiles++;
      try {
        return await opts.upload(file);
      } finally {
        pendingFiles--;
      }
    }
    picker.onchange = async () => {
      const files = [...picker.files];
      picker.value = "";
      try {
        if (picker.accept) {
          await editor?.insertFiles(files);
          return;
        }
        for (const file of files) {
          const attachment = await upload(file);
          if (disposed) return;
          (row.attachments ??= []).push(attachment);
          edit();
          renderFiles();
        }
      } catch (err) {
        message(err.message);
      }
    };
    function exportText() {
      const details = available()
        .filter((k) => value(k) !== "" && !hidden.has(k))
        .map(
          (k) =>
            fieldName(k) +
            " — " +
            (fieldType(k) === "checkbox"
              ? yes(value(k))
                ? tr("Oui")
                : tr("Non")
              : display(optionLabel(k, value(k)))),
        );
      const text = [
        title(),
        "",
        ...details,
        "",
        rowContentText(rowContentHTML(row, opts.pages)),
      ].join("\n");
      const a = document.createElement("a");
      a.download =
        title()
          .replace(/[\\/:?*"<>|]/g, "-")
          .slice(0, 125) + ".txt";
      a.href = URL.createObjectURL(
        new Blob([text], { type: "text/plain;charset=utf-8" }),
      );
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    }
    async function act(cmd) {
      if (cmd === "more") {
        if (popupOwner === actionBtn("more")) hideMenu(true);
        else showOptions();
        return;
      }
      hideMenu();
      if (cmd === "versions" && !draft()) return opts.versions?.(row);
      if (cmd === "close") {
        leave();
        return;
      }
      if (cmd === "prev" || cmd === "next") {
        switchRow(rowSequence[pos + (cmd === "prev" ? -1 : 1)]);
        return;
      }
      if (cmd === "expand") {
        full = !full;
        sheet.classList.toggle("rc-full", full);
        const b = actionBtn("expand");
        b.innerHTML = svg(full ? "reduce" : "expand");
        b.title = full ? tr("Revenir au volet") : tr("Ouvrir en pleine page");
        b.setAttribute("aria-label", b.title);
        autoSize(heading);
        if (!draft()) opts.onRecord?.(row, full);
        return;
      }
      if (cmd === "properties") {
        expanded = !expanded;
        renderProps();
        return;
      }
      if (cmd === "discussion") {
        if (opts.discuss) {
          if (draft()) return;
          if (pendingFiles) return message(tr("Envoi en cours…"));
          if ((await opts.flush?.()) === false || disposed) return;
          return opts.discuss(row, legacy);
        }
        if (!localComments) return;
        if (discussion.hidden) {
          renderDiscussion();
          discussion.hidden = false;
        }
        discussion.scrollIntoView({ block: "start" });
        discussion.querySelector("textarea")?.focus();
        return;
      }
      if (cmd === "export") {
        exportText();
        return;
      }
      if (cmd === "copy" && !draft() && opts.recordLink) {
        try {
          await navigator.clipboard.writeText(recordLink());
          message(tr("Lien copié · Accès réservé aux membres"));
        } catch {
          popup(
            actionBtn("more"),
            `<input type="text" aria-label="${tr("Lien de la fiche")}" readonly value="${e(recordLink())}">`,
            tr("Copier le lien"),
          );
          pop.querySelector("input").select();
        }
        return;
      }
      if (cmd === "calm") {
        opts.calm?.(row);
        return;
      }
      if (ro) return;
      if (cmd === "go-back") {
        showOptions();
        return;
      }
      if (cmd === "record-cover")
        return window.AtlasDecoration?.chooseCover({
          current: row,
          upload: opts.upload,
          onPick: applyCover,
          anchor: actionBtn("more"),
        });
      if (cmd === "change-icon") {
        pickIcon(actionBtn("more"), true);
        return;
      }
      if (cmd === "background") {
        popup(
          actionBtn("more"),
          button("go-back", "back", tr("Arrière-plan"), true) +
            "<hr>" +
            colorChoices("record-color", row.background),
          tr("Arrière-plan"),
        );
        return;
      }
      if (cmd === "icon") {
        pickIcon(actionBtn("icon"), false);
        return;
      }
      if (cmd === "unset") {
        row.emoji = "";
        navigation();
        edit();
        return;
      }
      if (cmd === "attach" || cmd === "image") {
        picker.accept = cmd === "image" ? "image/*" : "";
        picker.click();
        return;
      }
      if (
        cmd.startsWith("detach-") &&
        confirm(tr("Détacher le fichier de cette fiche ?"))
      ) {
        row.attachments.splice(+cmd.slice(7), 1);
        renderFiles();
        edit();
        return;
      }
      if (localComments && cmd.startsWith("discard-")) {
        const n = +cmd.slice(8);
        if (
          user.id &&
          row.comments?.[n]?.author === user.id &&
          confirm(tr("Supprimer ce commentaire ?"))
        ) {
          row.comments.splice(n, 1);
          renderDiscussion();
          navigation();
          edit();
        }
        return;
      }
      if (pendingFiles) {
        message(tr("Envoi en cours…"));
        return;
      }
      if (!schemaLocked && !draft() && cmd === "template" && saveTemplate) {
        saveTemplate(actionBtn("more"), () => {
          q(".ndb-pop:popover-open")?.hidePopover();
          showOptions();
        });
        return;
      }
      if (!schemaLocked && !draft() && cmd === "child" && opts.createChild) {
        if (leave()) opts.createChild(row);
        return;
      }
      if (!schemaLocked && !draft() && cmd === "delete" && remove(row)) {
        finish(false);
        return;
      }
      if (!draft() && cmd === "duplicate") {
        const next = {
          ...structuredClone(row),
          id: crypto.randomUUID(),
          title: tr("{0} (copie)", title()),
        };
        delete next.comments;
        delete next.atlasArchived;
        if (opts.contentOnly) delete next.cellStyles;
        for (const field of db.properties || [])
          if (opts.imported && field.name === "url") delete next[field.id];
        db.rows.splice(db.rows.indexOf(row) + 1, 0, next);
        edit();
        switchRow(next);
      }
    }
    const resize = window.ResizeObserver
      ? new ResizeObserver(() => {
          if (heading.clientWidth !== Number(heading.dataset.width)) {
            heading.dataset.width = heading.clientWidth;
            autoSize(heading);
          }
        })
      : null;
    resize?.observe(heading);
    on(sheet, "cancel", (ev) => {
      ev.preventDefault();
      if (q(".ndb-pop:popover-open,.ap-picker:popover-open")) return;
      if (!pop.hidden) hideMenu(true);
      else if (!q(".ne-pop:not([hidden])")) leave();
    });
    on(sheet, "close", () => finish());
    on(sheet, "keydown", (ev) => {
      if (
        ev.defaultPrevented ||
        ev.isComposing ||
        ev.target.closest(".ndb-pop,.ap-picker")
      )
        return;
      if (!pop.hidden) {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopPropagation();
          if (pop.querySelector('[data-rc="go-back"]')) showOptions();
          else hideMenu(true);
          return;
        }
        if (["ArrowDown", "ArrowUp", "Home", "End"].includes(ev.key)) {
          const controls = [...pop.querySelectorAll("button:not(:disabled)")];
          if (!controls.length) return;
          ev.preventDefault();
          const i = controls.indexOf(document.activeElement);
          controls[
            ev.key === "Home"
              ? 0
              : ev.key === "End"
                ? controls.length - 1
                : (i + controls.length + (ev.key === "ArrowUp" ? -1 : 1)) %
                  controls.length
          ]?.focus();
        }
        return;
      }
      if (ev.key === "Escape" && !q(".ne-pop:not([hidden])")) {
        ev.preventDefault();
        ev.stopPropagation();
        leave();
        return;
      }
      if ((ev.metaKey || ev.ctrlKey) && ev.key === "s") {
        ev.preventDefault();
        opts.flush?.();
        return;
      }
      if (
        ev.altKey &&
        !ev.ctrlKey &&
        !ev.metaKey &&
        ["ArrowUp", "ArrowDown"].includes(ev.key) &&
        !ev.target.closest("[contenteditable],textarea,input")
      ) {
        ev.preventDefault();
        act(ev.key === "ArrowUp" ? "prev" : "next");
      }
    });
    on(sheet, "pointerdown", (ev) => {
      if (
        !pop.hidden &&
        !pop.contains(ev.target) &&
        !popupOwner?.contains(ev.target)
      )
        hideMenu();
    });
    on(sheet, "click", (ev) => {
      if (ev.target === sheet) {
        leave();
        return;
      }
      if (ev.target.closest(".ap-picker,.ndb-pop")) return;
      const color = ev.target.closest("[data-record-color]");
      if (color && !ro) {
        if (color.dataset.recordColor === "default") delete row.background;
        else row.background = color.dataset.recordColor;
        paint();
        edit();
        hideMenu(true);
        return;
      }
      const config = ev.target.closest("[data-rc-field]");
      if (config && !schemaLocked) {
        hideMenu();
        const key = config.dataset.rcField;
        propMenu(config, key ? field(key) : null, null, (changedKey) => {
          if (disposed) return;
          changed = true;
          if (!key) expanded = true;
          renderProps();
          const control = [...props.querySelectorAll("[data-prop]")].find(
            (x) => x.dataset.prop === changedKey,
          );
          if (control) control.focus({ preventScroll: !!key });
        });
        return;
      }
      const emoji = ev.target.closest("[data-emoji]");
      if (emoji && !ro) {
        row.emoji = emoji.dataset.emoji;
        hideMenu(true);
        navigation();
        edit();
        return;
      }
      const property = ev.target.closest("[data-prop]");
      if (property) {
        if (popupOwner === property) hideMenu(true);
        else editProperty(property);
        return;
      }
      const b = ev.target.closest("[data-rc]");
      if (b) act(b.dataset.rc).catch((err) => message(err.message));
    });
    on(
      scroller,
      "scroll",
      () => {
        if (activeField) hideMenu();
      },
      { passive: true },
    );
    on(window, "resize", positionMenu);
    on(window.visualViewport, "resize", positionMenu);
    if (opts.discuss)
      on(window, "atlas-discussion", ({ detail }) => {
        if (detail.pageId === opts.pageId && detail.rowId === row.id)
          actionBtn("discussion").classList.toggle(
            "rc-unread",
            !!detail.count || !!legacy.length,
          );
      });
    on(window, "atlas-save", (ev) => indicator(ev.detail));
    if (!ro) {
      heading.oninput = () => {
        row.title = heading.value.replace(/[\n\r]+/g, " ");
        if (row.title !== heading.value) heading.value = row.title;
        autoSize(heading);
        edit();
        document.title = (row.title || tr("Sans titre")) + " · Atlas";
      };
      heading.onkeydown = (ev) => {
        if (ev.key === "Enter" && !ev.isComposing) {
          ev.preventDefault();
          const first = body.querySelector("[contenteditable=true]");
          if (first) first.focus();
          else editor?.focusEnd();
        }
      };
    }
    navigation();
    recordCover();
    on(props, "click", (ev) => {
      const key = ev.target.closest("[data-comment-property]")?.dataset
        .commentProperty;
      if (key && !draft()) opts.cellComment?.(row, key, fieldName(key));
    });
    renderProps();
    renderFiles();
    indicator("");
    const markup = rowContentHTML(row, opts.pages);
    sheet.showModal();
    if (!draft()) detachReaders = opts.attachReaders?.(q(".rc-top"), row);
    autoSize(heading);
    editor = renderEditor(body, markup, {
      comment:
        opts.comment && !draft() ? (anchor) => opts.comment(row, anchor) : null,
      readonly: ro,
      upload: ro || !opts.upload ? null : upload,
      placeholder: tr("Écrire ou taper / pour insérer un bloc…"),
      change: (html) => {
        if (ro || disposed) return;
        row.notesHTML = html;
        row.notes = rowContentText(html);
        edit();
      },
    });
    renderChildren();
    if (localComments && row.comments?.length) {
      discussion.hidden = false;
      renderDiscussion();
    }
    if (!draft()) opts.onRecord?.(row, full);
    scroller.scrollTop = 0;
    if (fresh && !ro) {
      if (!row.title) heading.focus();
      else editor?.focusEnd();
    } else actionBtn("close").focus({ preventScroll: true });
    return () => finish(false);
  };
})();
