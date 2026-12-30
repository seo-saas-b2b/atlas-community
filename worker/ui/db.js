(function () {
  "use strict";
  const tr =
    window.AtlasI18n?.t ||
    ((s, ...v) => s.replace(/\{(\d+)\}/g, (_, n) => v[n]));
  const baseStatuses = ["À faire", "En cours", "En revue", "Terminé"],
    priorities = ["Haute", "Moyenne", "Basse", "Non définie"];
  const icons = {
    sliders:
      "M3 7h3m5 0h10M3 17h10m5 0h3M11 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0M18 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0",
    source:
      "M4 6a8 3 0 1 0 16 0 8 3 0 1 0-16 0v12a8 3 0 0 0 16 0V6M4 12a8 3 0 0 0 16 0",
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    unlock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0M12 14v3",
    archive: "M3 4h18v5H3zM5 9v11h14V9M10 13h4",
    restore: "M4 4v6h6M4 10a8 8 0 1 1 0 6",
    info: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M11 11h1v5M12 8h.1",
    bolt: "M14 2 4 14h7l-1 8 10-12h-7z",
    wand: "M4 17 15 6l3 3L7 20zM12 9l3 3M5 3v6M2 6h6M18 15v6M15 18h6M20 2v3M18.5 3.5h3",
    wrap: "M4 5h16M4 11h12a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M4 18h3",
    formula: "M19 6V4H6l7 8-7 8h13v-2",
    peek: "M3 4h18v16H3zM14 4v16M6 8h5M6 12h3",
    bold: "M6 4h8a4 4 0 0 1 0 8H6zM6 12h9a4 4 0 1 1 0 8H6z",
    italic: "M11 4h8M5 20h8M15 4 9 20",
    underline: "M6 4v7a6 6 0 0 0 12 0V4M4 21h16",
    strike: "M17 7C17 2 7 2 7 7c0 3 3 4 5 5m5 3c1 6-10 7-11 1M3 12h18",
    erase: "M5 19l-3-3L14 4l7 7-8 9H6zM7 11l9 6m-4 3h10",
    range: "M4 4h16v16H4zM4 12h16M12 4v16",
    change: "M3 7h17m-4-4 4 4-4 4M21 17H4l4 4m-4-4 4-4",
    insertLeft: "M8 3H4v18h4M21 12H10m5-5-5 5 5 5",
    insertRight: "M16 3h4v18h-4M3 12h11m-5-5 5 5-5 5",

    upload: "M12 16V4m-5 5 5-5 5 5M4 15v5h16v-5",
    download: "M12 3v12m-5-5 5 5 5-5M4 15v5h16v-5",
    group: "M4 5h16v5H4zM4 14h16v5H4z",
    comments: "M4 4h16v13H9l-5 4zm4 5h8m-8 4h5",
    text: "M4 5h16M4 10h13M4 15h15M4 20h8",
    number: "M10 3 6 21M18 3l-4 18M3 9h18M3 15h18",
    select: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M9 10l3 4 3-4Z",
    status: "M7 4a9 9 0 1 0 10 0M10 3h4M8 12l3 3 5-6",
    multi_select: "M9 6h12M9 12h12M9 18h12M3 6h1M3 12h1M3 18h1",
    checkbox: "M4 4h16v16H4zM8 12l3 3 5-6",
    datetime: "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M12 7v5l3 2",
    phone: "M4 4l4-1 3 6-3 2 5 5 2-3 6 3-1 4c-9 2-18-7-16-16Z",
    email: "M3 5h18v14H3z M3 6l9 7 9-7",
    color:
      "M20 14a9 9 0 1 0-8 7c2 0 3-1 2-3s0-3 2-3h2Z M6 11h.5 M9 7h.5 M14 7h.5 M17 11h.5",
    sort: "M8 3v18m-4-4 4 4 4-4M16 21V3m-4 4 4-4 4 4",
    right: "m10 6 6 6-6 6",
    eye: "M2 12Q12 -3 22 12Q12 27 2 12Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0",
    expand: "M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5",
    edit: "M4 20h4l12-12-4-4L4 16zM13 7l4 4",
    link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    page: "M5 3h10l4 4v14H5z M14 3v5h5 M9 12h6M9 16h4",
    plus: "M12 5v14M5 12h14",
    search: "m21 21-4.5-4.5M19 11a8 8 0 1 1-16 0 8 8 0 0 1 16 0",
    board: "M4 4h6v16H4zM14 4h6v10h-6z",
    table: "M3 4h18v16H3zM3 10h18M10 4v16",
    list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
    close: "m6 6 12 12M18 6 6 18",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
    filter: "M4 5h16M7 12h10M10 19h4",
    gallery: "M3 4h8v7H3zM14 4h7v7h-7zM3 14h8v6H3zM14 14h7v6h-7z",
    templates: "M3 3h7v8H3zM14 3h7v5h-7zM3 15h7v6H3zM14 12h7v9h-7z",
    chart: "M4 3v17h17M8 16v-5m5 5V5m5 11V8",
    down: "m6 9 6 6 6-6",
    back: "m14 6-6 6 6 6",
    open: "M14 4h6v6m0-6-10 10M9 5H5a1 1 0 0 0-1 1v13a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1v-4",
    check: "m5 12 4 4L19 6",
    calendar: "M4 5h16v16H4zM8 3v4m8-4v4M4 10h16",
    user: "M5 21a7 7 0 0 1 14 0M16 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0",
    grip: "M9 5h.2M15 5h.2M9 12h.2M15 12h.2M9 19h.2M15 19h.2",
    paste: "M8 5H5v16h14V5h-3M8 3h8v4H8zM9 12h6m-6 4h6",
    copy: "M9 9h11v12H9zM5 15H4V3h11v2",
    more: "M5 12h.01M12 12h.01M19 12h.01",
  };
  const svg = (n) =>
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' +
    (icons[n] || icons.more) +
    '"/></svg>';
  const esc = (v) =>
    String(v == null ? "" : v).replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const uid = () =>
    Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  window.newDB = () => ({ rows: [], view: "board", properties: [] });

  const views = {
    board: "Kanban",
    table: "Table",
    list: "Liste",
    calendar: "Calendrier",
    gallery: "Galerie",
    chart: "Graphique",
  };
  const labels = {
    title: "Nom",
    status: "Statut",
    priority: "Priorité",
    due: "Échéance",
    assignee: "Responsable",
  };
  const kinds = {
    text: "Texte",
    number: "Nombre",
    select: "Sélection",
    multi_select: "Sélection multiple",
    status: "Statut",
    date: "Date",
    datetime: "Date et heure",
    person: "Personne",
    checkbox: "Case à cocher",
    url: "URL",
    email: "E-mail",
    phone: "Téléphone",
    formula: "Formule",
  };
  const palette = {
    default: "Par défaut",
    gray: "Gris",
    brown: "Marron",
    orange: "Orange",
    yellow: "Jaune",
    green: "Vert",
    blue: "Bleu",
    purple: "Violet",
    pink: "Rose",
    red: "Rouge",
  };
  const colors = Object.keys(palette);
  const knownColor = (c) => (Object.hasOwn(palette, c) ? c : "default");
  const tint = (c) => "ndb-tint-" + knownColor(c);
  const defaultOptions = {
    status: [...baseStatuses, "Sans statut"].map((name, i) => ({
      name,
      color: ["gray", "blue", "yellow", "green", "default"][i],
    })),
    priority: priorities.map((name, i) => ({
      name,
      color: ["red", "orange", "blue", "default"][i],
    })),
  };
  const builtin = {
    status: "status",
    priority: "select",
    assignee: "person",
    due: "date",
    title: "text",
  };
  const listType = (kind) =>
    ["status", "select", "multi_select"].includes(kind);
  const pickerType = (kind) =>
    listType(kind) || ["date", "datetime", "person"].includes(kind);
  const typeIcon = (kind) =>
    svg({ date: "calendar", person: "user", url: "link" }[kind] || kind);
  const filled = (v) =>
    v !== undefined &&
    v !== null &&
    v !== "" &&
    (!Array.isArray(v) || v.length > 0);
  const yes = (v) =>
    v === true ||
    v === 1 ||
    /^(?:oui|yes|true|1|checked|__yes__)$/i.test(String(v));
  const splitValues = (v) =>
    Array.isArray(v) ? v : filled(v) ? [String(v)] : [];
  const divider = '<div class="ndb-divider"></div>';
  const checked = (v) => (v ? svg("check") : "");
  const chooser = (name, attr, items, active) =>
    items
      .map(
        ([id, label, icon]) =>
          `<button data-${attr}="${esc(id)}" aria-pressed="${id === active}">${icon || ""}<span>${esc(label)}</span>${checked(id === active)}</button>`,
      )
      .join("");
  const swatch = (color) =>
    `<i aria-hidden="true" class="ndb-swatch ${tint(color)}"></i>`;
  const colorChoices = (attribute, current) =>
    chooser(
      tr("Couleur"),
      attribute,
      colors.map((c) => [c, tr(palette[c]), swatch(c)]),
      knownColor(current),
    );
  const back = (title) =>
    `<button type="button" class="ndb-back" data-menu-back aria-label="${esc(tr("Retour · {0}", title))}">${svg("back")}${esc(title)}</button>${divider}`;
  const iconButton = (attr, icon, name) =>
    `<button type="button" ${attr} title="${esc(name)}" aria-label="${esc(name)}">${svg(icon)}</button>`;
  const baseValue = (row, key) => {
    if (key === "status") return row.status || "À faire";
    if (key === "priority") return row.priority || "Moyenne";
    return row[key] ?? "";
  };
  window.openDBRow = (id, settings) =>
    document.querySelector(".ndb")?.openRow?.(id, settings);
  window.renderDB = function (el, db, opts = {}) {
    el._dbCleanup?.();
    const locale = window.AtlasI18n?.locale || "fr-FR";
    const optionLabel = (key, value) =>
      key === "status" || key === "priority"
        ? (window.AtlasI18n?.label(db, key, value) ?? value)
        : value;
    const ro = !!opts.readonly,
      structureLocked = db.structureLocked === true,
      schemaLocked = ro || !!opts.contentOnly || structureLocked,
      canLock = !!opts.owner && !ro && !opts.contentOnly,
      sourceDatabase = db,
      members = opts.members || [];
    // The local view and display preferences can change without altering a
    // shared schema. Only the original rows back editable cell values.
    db = { ...sourceDatabase };
    db.rows ??= [];
    db.properties ??= [];
    if (!Object.hasOwn(views, db.view)) db.view = "board";
    const value = (row, key) =>
      !Object.hasOwn(builtin, key) && property(key)?.type === "formula"
        ? (window.AtlasFormulas?.value(db, row, key) ?? "")
        : baseValue(row, key);
    const namedOptions = (key, defaults) =>
      db.fieldOptions?.[key]?.length
        ? db.fieldOptions[key].map((o) => o.name || o)
        : defaults;
    let defaultStatus, defaultPriority, statuses, levels;
    function refreshWorkflow() {
      const names = namedOptions("status", baseStatuses);
      const prioritiesHere = namedOptions("priority", priorities);
      defaultStatus =
        names.find((s) =>
          /^(?:not started|to do|to-do|todo|à faire|backlog)$/i.test(s),
        ) ||
        names[0] ||
        "À faire";
      defaultPriority =
        prioritiesHere.find((s) => /^(?:medium|normal|moyenne)$/i.test(s)) ||
        prioritiesHere[0] ||
        "Moyenne";
      statuses = [
        ...new Set([...names, ...db.rows.map((r) => value(r, "status"))]),
      ];
      levels = [
        ...new Set([
          ...prioritiesHere,
          ...db.rows.map((r) => value(r, "priority")),
        ]),
      ];
      if (
        statuses.includes("Sans statut") &&
        db.rows.length &&
        db.rows.every((r) => r.status === "Sans statut")
      ) {
        statuses.splice(statuses.indexOf("Sans statut"), 1);
        statuses.unshift("Sans statut");
      }
    }
    refreshWorkflow();
    const property = (key) => db.properties.find((p) => p.id === key);
    const fieldName = (key) => {
      if (Object.hasOwn(labels, key)) return tr(labels[key]);
      const name = String(property(key)?.name || key);
      return !opts.imported
        ? name
        : name === "url"
          ? tr("Source Notion")
          : name
              .replace(/^date:(.+):start$/, "$1")
              .replace(/^userDefined:/, "");
    };
    const aliases = new Set(Object.values(db.fieldAliases || {}));
    const columns = () => [
      "status",
      "priority",
      "due",
      "assignee",
      ...db.properties.map((p) => p.id).filter((k) => !aliases.has(k)),
    ];
    const hidden = new Set(
      Array.isArray(db.hiddenColumns) ? db.hiddenColumns : [],
    );
    if (opts.imported && !Array.isArray(db.hiddenColumns)) {
      // Only hide empty or redundant import columns. Their source values remain available.
      const aliases = {
        status: "Sans statut",
        priority: "Non définie",
        due: "",
        assignee: "",
      };
      for (const [key, none] of Object.entries(aliases))
        if (db.rows.every((r) => !r[key] || r[key] === none)) hidden.add(key);
      for (const p of db.properties) {
        if (
          p.name === "url" ||
          (p.name === "Status" && !hidden.has("status")) ||
          (p.name === "Priority" && !hidden.has("priority")) ||
          (/^date:.*:start$/.test(p.name) &&
            !hidden.has("due") &&
            db.rows.every((r) => (r[p.id] || "") === (r.due || "")))
        )
          hidden.add(p.id);
      }
    }
    const fieldType = (key) =>
      Object.hasOwn(builtin, key)
        ? builtin[key]
        : Object.hasOwn(kinds, property(key)?.type)
          ? property(key).type
          : "text";
    const fieldColor = (key) =>
      knownColor(db.fieldColors?.[key] ?? property(key)?.color);
    const fieldOptions = (key) => {
      const saved = property(key)?.options || db.fieldOptions?.[key] || [];
      const fallback = saved.length ? [] : defaultOptions[key] || [];
      const map = new Map(fallback.map((x) => [x.name, x]));
      for (const o of saved) {
        const name = typeof o === "string" ? o : o?.name;
        if (name)
          map.set(name, {
            name,
            color: knownColor(o.color),
            ...(typeof o.done === "boolean" ? { done: o.done } : {}),
          });
      }
      return [...map.values()];
    };
    const fieldCache = new Map();
    function field(key) {
      if (fieldCache.has(key)) return fieldCache.get(key);
      const type = fieldType(key),
        obj = { id: key, name: fieldName(key), type };
      if (type === "formula") obj.formula = property(key)?.formula || "";
      if (listType(type)) {
        obj.options = fieldOptions(key);
        if (Object.hasOwn(defaultOptions, key)) {
          obj.required = true;
          obj.label = (value) => optionLabel(key, value);
        }
        const names = new Set(obj.options.map((x) => x.name));
        for (const row of db.rows) {
          for (const name of splitValues(row[key]))
            if (name && !names.has(String(name))) {
              names.add(String(name));
              obj.options.push({ name: String(name), color: "gray" });
            }
        }
      }
      fieldCache.set(key, obj);
      return obj;
    }
    function optionColor(key, v) {
      return knownColor(field(key).options?.find((o) => o.name === v)?.color);
    }
    function updateOptions(key, options, rename) {
      if (schemaLocked) return;
      const p = property(key);
      const clean = options.map((o) => ({
        name: o.name,
        color: knownColor(o.color),
        ...(key === "status" && typeof o.done === "boolean"
          ? { done: o.done }
          : {}),
      }));
      if (p) p.options = clean;
      else (db.fieldOptions ??= {})[key] = clean;
      if (rename?.from) {
        const { from, to } = rename;
        for (const r of db.rows) {
          const selected = r[key];
          if (Array.isArray(selected) && selected.includes(from))
            r[key] = [
              ...new Set(
                selected.map((v) => (v === from ? to : v)).filter(Boolean),
              ),
            ];
          else if (selected === from) r[key] = to || "";
        }
        rules.renameOption(key, from, to);
        conditional?.renameOption(key, from, to);
        automations?.renameOption?.(key, from, to);
        templates.renameOption(key, from, to);
        saved.eachOther(() => {
          rules.renameOption(key, from, to);
          conditional?.renameOption(key, from, to);
        });
        if (group === key && drillValue === from) {
          drill = "";
          drillValue = undefined;
        }
      }
      if (Object.hasOwn(defaultOptions, key)) {
        const alias = property(db.fieldAliases?.[key]);
        if (alias) alias.options = clean;
        refreshWorkflow();
      }
      fieldCache.delete(key);
    }
    function format(key, v) {
      const f = field(key);
      const normalized =
        f.type === "checkbox" ? yes(v) : f.type === "person" ? display(v) : v;
      return window.AtlasPicker.display(f, normalized);
    }
    function choose(anchor, row, key, onEdit, onClose) {
      if (ro || !anchor || !row) return;
      const f = field(key);
      let schemaChanged = false;
      const change = (next) => {
        if (row[key] === next) return;
        if (key === "status" && next && !statuses.includes(next))
          statuses.push(next);
        row[key] = next;
        onEdit();
      };
      if (f.type === "checkbox") {
        change(!yes(row[key]));
        onClose({ reason: "select", changed: true });
        return;
      }
      const settings = {
        anchor,
        field: f,
        value: f.type === "person" ? display(value(row, key)) : value(row, key),
        members,
        options: f.options,
        isUsed: (name) =>
          db.rows.some((r) => value(r, key) === name) ||
          value(row, key) === name,
        onChange(next) {
          if (!next && f.required) return;
          change(next);
          if (anchor.isConnected) {
            const tmp = document.createElement("template");
            tmp.innerHTML = cell(row, key);
            if (anchor.hasAttribute("data-prop"))
              anchor.innerHTML =
                format(key, next) ||
                '<span class="rc-none">' + tr("Vide") + "</span>";
            else if (tmp.content.firstElementChild)
              anchor.replaceChildren(
                ...tmp.content.firstElementChild.childNodes,
              );
          }
        },
        onClose: (state) => onClose({ ...state, schemaChanged }),
        onOptions:
          !schemaLocked && listType(f.type)
            ? (next, rename) => {
                schemaChanged = true;
                updateOptions(key, next, rename);
                if (
                  rename?.from &&
                  row[key] === rename.from &&
                  !db.rows.includes(row)
                )
                  row[key] = rename.to;
                onEdit();
              }
            : undefined,
      };
      window.AtlasPicker.open(settings);
    }
    const find = (id) => db.rows.find((row) => String(row.id) === String(id));
    let saved,
      rules,
      conditional,
      automations,
      tableControls,
      grid,
      selection,
      closeImport,
      templates,
      calendar,
      gallery;
    const notify = () => {
      if (!ro) automations?.apply();
      saved?.sync();
      tableControls?.refresh();
      if (db.properties.some((f) => f.type === "formula")) {
        const mounted = new Map(db.rows.map((r) => [r.id, r]));
        for (const node of content.querySelectorAll("[data-result]")) {
          const row = mounted.get(node.closest("[data-row]")?.dataset.row);
          if (row) refreshCell(node, row, node.dataset.result);
        }
      }
      conditional?.refresh(content);
      if (!ro) opts.change?.(sourceDatabase);
    };
    const display = (s) => opts.displayText?.(s) ?? s ?? "";
    const q = (sel) => el.querySelector(sel);
    // Only calculate summaries for cards on screen or a database text search.
    const snippets = new WeakMap();
    function bodyText(r) {
      if (!r.notesHTML && !r.notes) return "";
      const source = r.notesHTML ?? r.notes;
      const previous = snippets.get(r);
      if (previous?.source === source) return previous.text;
      const text =
        window.rowContentText && window.rowContentHTML
          ? window.rowContentText(
              window.rowContentHTML(r, opts.pages || []),
              true,
            )
          : String(display(r.notes));
      snippets.set(r, { source, text });
      return text;
    }
    let search = "",
      chartRows = null,
      group = db.chartGroup,
      drill = "",
      drillValue,
      rowMenu;
    el.classList.add("ndb");
    el.innerHTML = `<div class="ndb-toolbar">
      <div class="ndb-view-bar"><button data-switch aria-label="${tr("Changer de vue")}" aria-expanded="false"></button>
      <div class="ndb-view-strip" hidden></div></div>
      <span class="ndb-toolbar-end">
        ${iconButton('data-quick="filters" aria-expanded="false"', "filter", tr("Filtrer"))}
        ${iconButton('data-quick="sorts" aria-expanded="false"', "sort", tr("Trier"))}
        ${iconButton('data-quick="search" aria-expanded="false"', "search", tr("Rechercher dans la base"))}
        <button data-tools aria-label="${tr("Paramètres de la vue")}" title="${tr("Paramètres de la vue")}" aria-expanded="false">${svg(structureLocked ? "lock" : "sliders")}<span></span></button>
        ${ro ? "" : `<span class="ndb-new-pair"><button class="ndb-primary" data-add data-new-record>${svg("plus")}<span>${tr("Nouveau")}</span></button><button type="button" class="ndb-primary" data-record-templates title="${tr("Modèles de fiches")}" aria-label="${tr("Modèles de fiches")}" aria-expanded="false">${svg("down")}</button></span>`}
      </span>
    </div><div class="ndb-content"></div><div class="ndb-pop" popover="auto"></div>`;
    const pop = q(".ndb-pop"),
      content = q(".ndb-content");
    let anchor, closingAnchor, positioning, anchorPoint, alignRight;
    const isOpen = () => pop.matches(":popover-open");
    let menuBack = null;
    let menuCallback = null;
    let sheetHolder = null;
    const closeMenu = () => {
      if (isOpen()) pop.hidePopover();
    };
    function paintMenu(html, backFn = null, callback = null) {
      menuBack = backFn;
      menuCallback = callback;
      pop.innerHTML = html;
      pop.scrollTop = 0;
      positionMenu();
      const focus =
        (!matchMedia("(pointer:coarse)").matches &&
          pop.querySelector("[data-autofocus]")) ||
        pop.querySelector('[aria-pressed="true"]') ||
        pop.querySelector("button:not([data-menu-back])");
      if (focus) focus.focus({ preventScroll: true });
    }
    pop.onclick = (ev) => {
      if (ev.target.closest(".ap-picker")) return;
      const button = ev.target.closest("button");
      if (!button) return;
      if (button.hasAttribute("data-menu-back") && menuBack) {
        ev.stopPropagation();
        menuBack();
        return;
      }
      if (menuCallback) {
        ev.stopPropagation();
        menuCallback(button.dataset, button);
      }
    };

    el.onpointerdown = (e) => {
      closingAnchor =
        isOpen() && anchor === e.target.closest("button") ? anchor : null;
    };
    function stopPositioning() {
      positioning?.abort();
      positioning = null;
      anchor?.setAttribute("aria-expanded", "false");
    }
    function positionMenu() {
      if (!isOpen()) return;
      if (!anchor?.isConnected && !anchorPoint) return pop.hidePopover();
      const bounds = anchor.getBoundingClientRect();
      const viewport = window.visualViewport;
      const left = viewport?.offsetLeft || 0,
        top = viewport?.offsetTop || 0;
      const width = viewport?.width || innerWidth,
        height = viewport?.height || innerHeight;
      const panel = pop.classList.contains("ndb-settings-panel");
      if (panel && width <= 580) {
        pop.style.maxHeight = Math.max(100, height * 0.88) + "px";
        pop.style.width = width + "px";
        pop.style.left = left + "px";
        pop.style.top = top + height - pop.offsetHeight + "px";
        return;
      }
      pop.style.removeProperty("width");
      const room = top + height - bounds.bottom - 13;
      pop.style.maxHeight =
        Math.max(100, panel && room >= 410 ? room : height - 16) + "px";
      const preferredX = anchorPoint
        ? anchorPoint.x
        : alignRight
          ? bounds.right - pop.offsetWidth
          : bounds.left;
      const below = anchorPoint ? anchorPoint.y : bounds.bottom + 5;
      const above =
        (anchorPoint ? anchorPoint.y : bounds.top) - 5 - pop.offsetHeight;
      const limitY = top + height - 8 - pop.offsetHeight;
      const preferredY = below > limitY && above >= top + 8 ? above : below;
      pop.style.left =
        Math.max(
          left + 8,
          Math.min(preferredX, left + width - pop.offsetWidth - 8),
        ) + "px";
      pop.style.top = Math.max(top + 8, Math.min(preferredY, limitY)) + "px";
    }
    pop.ontoggle = () => {
      if (!isOpen()) {
        stopPositioning();
        if (sheetHolder) {
          el.append(pop);
          sheetHolder.remove();
          sheetHolder = null;
        }
      }
    };
    pop.onkeydown = (e) => {
      if (e.defaultPrevented || e.target.closest(".ap-picker")) return;
      if (
        e.key === "Enter" &&
        e.target.hasAttribute("data-db-search") &&
        !e.isComposing
      ) {
        e.stopPropagation();
        e.preventDefault();
        closeMenu();
        anchor?.focus({ preventScroll: true });
        return;
      }
      if (
        e.key === "Escape" ||
        (e.key === "ArrowLeft" && !e.target.closest("input,textarea"))
      ) {
        e.stopPropagation();
        e.preventDefault();
        if (menuBack) menuBack();
        else {
          closeMenu();
          anchor?.focus({ preventScroll: true });
        }
        return;
      }
      if (e.target.closest("input,textarea,select,summary")) return;
      const buttons = [
        ...pop.querySelectorAll("button:not(:disabled):not(.ap-picker *)"),
      ];
      if (
        !buttons.length ||
        !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)
      )
        return;
      e.preventDefault();
      const index = buttons.indexOf(e.target.closest("button"));
      const n =
        e.key === "Home"
          ? 0
          : e.key === "End"
            ? buttons.length - 1
            : index + (e.key === "ArrowDown" ? 1 : -1);
      buttons[(n + buttons.length) % buttons.length].focus();
    };
    function popup(button, html, right = false, event) {
      if (isOpen()) pop.hidePopover();
      pop.classList.remove("ndb-settings-panel");
      stopPositioning();
      menuBack = menuCallback = null;
      if (sheetHolder) {
        el.append(pop);
        sheetHolder.remove();
        sheetHolder = null;
      }
      const sheet = button.closest("dialog");
      if (sheet) {
        sheetHolder = document.createElement("div");
        sheetHolder.className = "ndb ndb-sheet-holder";
        sheet.append(sheetHolder);
        sheetHolder.append(pop);
      }
      anchor = button;
      alignRight = right;
      anchorPoint = event && { x: event.clientX, y: event.clientY };
      pop.innerHTML = html;
      pop.showPopover();
      pop.scrollTop = 0;
      anchor.setAttribute("aria-expanded", "true");
      positioning = new AbortController();
      const settings = { signal: positioning.signal };
      const observer =
        window.ResizeObserver && new ResizeObserver(positionMenu);
      if (observer) {
        observer.observe(pop);
        positioning.signal.addEventListener(
          "abort",
          () => observer.disconnect(),
          { once: true },
        );
      }
      window.addEventListener("resize", positionMenu, settings);
      window.visualViewport?.addEventListener("resize", positionMenu, settings);
      window.visualViewport?.addEventListener("scroll", positionMenu, settings);
      el.closest("main")?.addEventListener("scroll", positionMenu, settings);
      q(".ndb-board,.ndb-table-scroll")?.addEventListener(
        "scroll",
        positionMenu,
        settings,
      );
      positionMenu();
      if (
        !window.matchMedia?.("(pointer:coarse)")?.matches ||
        !pop.querySelector('input[type="search"]')
      ) {
        (
          pop.querySelector('button[aria-pressed="true"]') ||
          pop.querySelector("input,button")
        )?.focus({ preventScroll: true });
      }
    }
    function defaultMetas() {
      const native = ["priority", "due", "assignee"].filter(
        (k) => !hidden.has(k),
      );
      const extra = db.properties
        .filter(
          (p) => !hidden.has(p.id) && !aliases.has(p.id) && listType(p.type),
        )
        .slice(0, 2)
        .map((p) => p.id);
      return [...native, ...extra];
    }
    function cardFields() {
      const available = new Set(columns());
      return (db.cardFields ?? defaultMetas()).filter(
        (k) => k !== "status" && available.has(k),
      );
    }
    let shownMeta = [];
    const navItem = (attr, icon, title, detail = "", go = true) =>
      `<button type="button" ${attr}>${svg(icon)}<span>${esc(title)}</span>${detail ? `<small>${detail}</small>` : ""}${go ? svg("right") : ""}</button>`;
    const switchItem = (attr, icon, label, active) =>
      `<button type="button" ${attr} role="switch" aria-checked="${active}">${icon}<span>${esc(label)}</span><i class="ndb-toggle"></i></button>`;
    const cardPreference = () => ["list", "board", "gallery"].includes(db.view);
    const actionableGroups = () =>
      columns().filter(
        (k) =>
          ["status", "select", "person", "checkbox"].includes(fieldType(k)) ||
          k === "priority",
      );
    const groupingKey = () =>
      db.view === "table"
        ? db.tableGroup && actionableGroups().includes(db.tableGroup)
          ? db.tableGroup
          : ""
        : db.groupBy === "none" && db.view === "list"
          ? ""
          : actionableGroups().includes(db.groupBy)
            ? db.groupBy
            : "status";
    const folded = new Set();
    function refreshLayout() {
      search = drill = "";
      drillValue = undefined;
      group = db.chartGroup;
      tableLimit = 45;
      folded.clear();
      fieldCache.clear();
      refreshWorkflow();
    }
    function groupByMenu(parent) {
      const current = groupingKey();
      paintMenu(
        back(tr("Regrouper par")) +
          chooser(
            tr("Groupe"),
            "card-group",
            [
              ...(db.view !== "board"
                ? [["", tr("Sans groupe"), svg("list")]]
                : []),
              ...actionableGroups().map((k) => [
                k,
                fieldName(k),
                typeIcon(fieldType(k)),
              ]),
            ],
            current,
          ) +
          (db.view === "board"
            ? divider +
              switchItem(
                "data-hide-empty",
                svg("eye"),
                tr("Masquer les groupes vides"),
                !!db.hideEmptyGroups,
              )
            : ""),
        parent,
        (d, b) => {
          if ("hideEmpty" in d) {
            db.hideEmptyGroups = !db.hideEmptyGroups;
            b.setAttribute("aria-checked", db.hideEmptyGroups);
          } else if ("cardGroup" in d) {
            if (db.view === "table") {
              if (d.cardGroup) db.tableGroup = d.cardGroup;
              else delete db.tableGroup;
              tableLimit = 45;
            } else db.groupBy = d.cardGroup || "none";
            folded.clear();
            parent();
          } else return;
          if (!saved.isLocal()) notify();
          draw();
        },
      );
    }
    let searchFrame;
    function tools(button, quick = "") {
      popup(button, "", true);
      pop.classList.add("ndb-settings-panel");
      const sourceName = opts.name || tr("Base de données");
      const caption = (text) => `<div class="ndb-caption">${esc(text)}</div>`;
      const note = (text) => `<p class="ndb-view-note">${esc(text)}</p>`;
      const archived = () =>
        db.rows.filter((r) => !r.deleted && r.atlasArchived === true);
      const csv = () =>
        db.view === "table" && opts.recordLink !== null
          ? divider +
            navItem(
              "data-export-csv",
              "download",
              tr("Exporter cette vue en CSV"),
              "",
              false,
            ) +
            (schemaLocked
              ? ""
              : navItem(
                  "data-import-csv",
                  "upload",
                  tr("Importer un CSV"),
                  "",
                  false,
                ))
          : "";
      const searchBox = (attr, text, value) =>
        `<label class="ndb-search">${svg("search")}<input type="search" ${attr} data-autofocus aria-label="${esc(text)}" placeholder="${esc(text)}" value="${esc(value)}"></label>`;
      const searchMenu = () =>
        paintMenu(
          back(tr("Rechercher dans la base")) +
            searchBox(
              "data-db-search",
              tr("Rechercher dans la base…"),
              search,
            ) +
            navItem(
              "data-clear-search",
              "close",
              tr("Effacer la recherche"),
              "",
              false,
            ),
          root,
          (d) => {
            if (!("clearSearch" in d)) return;
            search = "";
            draw();
            root();
          },
        );
      const copyView = async () => {
        const base = opts.recordLink?.();
        if (!base) return;
        const url = base + "&view=" + encodeURIComponent(saved.current().id);
        const trigger = pop.querySelector("[data-copy-view-link]");
        try {
          await navigator.clipboard.writeText(url);
          if (!isOpen() || !trigger?.isConnected) return;
          closeMenu();
          window.toast?.(tr("Lien copié"));
        } catch {
          if (!isOpen() || !trigger?.isConnected) return;
          paintMenu(
            back(tr("Copier le lien de la vue")) +
              `<label class="ndb-link-copy">${esc(tr("Copier le lien"))}<input readonly value="${esc(url)}"></label>`,
            root,
          );
          const input = pop.querySelector("input");
          input.focus();
          input.select();
        }
      };
      const source = () => {
        const active = saved.current();
        paintMenu(
          back(tr("Source")) +
            `<div class="ndb-source-name">${svg("source")}<strong>${esc(sourceName)}</strong></div>` +
            note(
              tr(
                "{0} fiches actives · {1} propriétés",
                db.rows.filter((r) => !r.deleted && r.atlasArchived !== true)
                  .length,
                columns().length + 1,
              ),
            ) +
            divider +
            caption(tr("Vues enregistrées")) +
            saved
              .list()
              .map(
                (v) =>
                  `<button data-choose-view="${esc(v.id)}" aria-pressed="${v.id === active.id}">${svg(v.view)}<span>${esc(v.name)}</span>${checked(v.id === active.id)}</button>`,
              )
              .join("") +
            (schemaLocked
              ? ""
              : divider +
                navItem("data-fields", "list", tr("Modifier les propriétés"))) +
            csv(),
          root,
          (d) => {
            if ("chooseView" in d) return saved.switchTab(d.chooseView);
            if ("fields" in d) return fields(source);
            transfer(d);
          },
        );
      };
      const sources = () => {
        const pages = opts.pages?.filter((p) => !p.deleted && p.db) || [];
        paintMenu(
          back(tr("Gérer les sources de données")) +
            note(
              tr(
                "Ouvrez une base de cet espace pour gérer ses propriétés et ses vues.",
              ),
            ) +
            searchBox("data-find-source", tr("Rechercher une base"), "") +
            navItem(
              "data-source",
              "source",
              sourceName,
              esc(tr("Cette base")),
            ) +
            pages
              .filter((p) => p.id !== opts.pageId)
              .map((p) =>
                navItem(
                  `data-other-source="${esc(p.id)}"`,
                  "source",
                  p.title || tr("Sans titre"),
                ),
              )
              .join(""),
          root,
          (d) => {
            if ("source" in d) return source();
            if (
              "otherSource" in d &&
              pages.some((p) => p.id === d.otherSource)
            ) {
              closeMenu();
              opts.openSource(d.otherSource);
            }
          },
        );
        pop.querySelector("[data-find-source]").oninput = (e) => {
          const term = e.target.value.trim().toLocaleLowerCase(locale);
          for (const item of pop.querySelectorAll(
            "[data-other-source], [data-source]",
          ))
            item.hidden = !item.textContent
              .toLocaleLowerCase(locale)
              .includes(term);
        };
      };
      const archive = (term = "", limit = 50) => {
        const items = archived();
        const matches = () =>
          items.filter((r) =>
            String(display(r.title) || tr("Sans titre"))
              .toLocaleLowerCase(locale)
              .includes(term.trim().toLocaleLowerCase(locale)),
          );
        const results = () => {
          const list = matches();
          if (!list.length)
            return note(tr("Aucune fiche ne correspond aux critères."));
          return (
            list
              .slice(0, limit)
              .map(
                (r) =>
                  `<div class="ndb-archive-result">
              <button type="button" data-archived-open="${esc(r.id)}">${svg("page")}<span>${esc(display(r.title) || tr("Sans titre"))}</span></button>
              ${schemaLocked ? "" : `<button type="button" data-restore-row="${esc(r.id)}" title="${esc(tr("Restaurer la fiche"))}">${svg("restore")}${esc(tr("Restaurer"))}</button>`}
            </div>`,
              )
              .join("") +
            (list.length > limit
              ? `<button type="button" data-more-archive>${esc(tr("Afficher plus"))}</button>`
              : "")
          );
        };
        paintMenu(
          back(tr("Fiches archivées")) +
            (items.length
              ? searchBox(
                  "data-find-archive",
                  tr("Rechercher dans les archives"),
                  term,
                ) + `<div data-archive-results>${results()}</div>`
              : note(tr("Aucune fiche archivée."))),
          root,
          (d) => {
            if ("archivedOpen" in d) return el.openRow(d.archivedOpen);
            if ("moreArchive" in d) {
              limit += 50;
              pop.querySelector("[data-archive-results]").innerHTML = results();
            }
            if ("restoreRow" in d && !schemaLocked) {
              const row = find(d.restoreRow);
              if (!row?.atlasArchived) return;
              delete row.atlasArchived;
              notify();
              draw();
              archive(term, limit);
              window.toast?.(tr("Fiche restaurée"));
            }
          },
        );
        const input = pop.querySelector("[data-find-archive]");
        if (input)
          input.oninput = () => {
            term = input.value;
            limit = 50;
            pop.querySelector("[data-archive-results]").innerHTML = results();
          };
      };
      const transfer = (d) => {
        if ("exportCsv" in d) saved.exportCSV();
        if ("importCsv" in d && !schemaLocked) {
          closeMenu();
          closeImport?.();
          closeImport = window.AtlasCSV.open(context);
        }
      };
      const more = () => {
        const keys = ["title", ...columns()];
        const wrapped = keys.every((k) => db.tableLayout?.wrap?.[k]);
        paintMenu(
          back(tr("Plus de paramètres")) +
            navItem(
              "data-saved-views",
              "templates",
              tr("Vues enregistrées"),
              String(saved.list().length),
            ) +
            switchItem(
              "data-full-record",
              svg("expand"),
              tr("Ouvrir les fiches en pleine page"),
              !!db.fullPageRecords,
            ) +
            (db.view === "table"
              ? switchItem(
                  "data-wrap-all",
                  svg("wrap"),
                  tr("Renvoyer le texte à la ligne"),
                  wrapped,
                )
              : "") +
            (!ro
              ? divider +
                navItem(
                  "data-view-templates",
                  "templates",
                  tr("Modèles de fiches"),
                  String(db.templates?.length || 0),
                )
              : "") +
            (schemaLocked
              ? ""
              : navItem(
                  "data-field-add",
                  "plus",
                  tr("Ajouter une propriété"),
                )) +
            csv(),
          root,
          (d, b) => {
            if ("savedViews" in d) return saved.openMenu(button, more, true);
            if ("viewTemplates" in d) return templates.menu(button, more);
            if ("fieldAdd" in d && !schemaLocked)
              return propMenu(button, null, more);
            if ("fullRecord" in d || "wrapAll" in d) {
              if ("fullRecord" in d) db.fullPageRecords = !db.fullPageRecords;
              else {
                const layout = (db.tableLayout ??= {});
                layout.wrap = Object.fromEntries(
                  keys.map((k) => [k, !wrapped]),
                );
              }
              if (!saved.isLocal()) notify();
              draw();
              more();
              pop
                .querySelector(
                  "fullRecord" in d ? "[data-full-record]" : "[data-wrap-all]",
                )
                ?.focus({ preventScroll: true });
              return;
            }
            transfer(d);
          },
        );
      };
      const lock = () => {
        if (!canLock) return;
        if (structureLocked) delete sourceDatabase.structureLocked;
        else sourceDatabase.structureLocked = true;
        closeMenu();
        opts.change?.(sourceDatabase);
        window.renderDB(el, sourceDatabase, {
          ...opts,
          viewId: saved.current().id,
          openRow: null,
        });
        window.toast?.(
          tr(structureLocked ? "Base déverrouillée" : "Base verrouillée"),
        );
      };
      const root = () => {
        const canRename = !schemaLocked && !saved.isLocal();
        const current = saved.current();
        const visibleCount = cardPreference()
          ? cardFields().length
          : columns().filter((k) => !hidden.has(k)).length;
        const archivedCount = archived().length;
        const local = saved.isLocal() && !schemaLocked;
        const title = tr("Paramètres de la vue");
        paintMenu(
          `<div class="ndb-settings-title">
            <strong>${esc(title)}</strong>
            ${iconButton("data-settings-search", "search", tr("Rechercher dans la base"))}
            ${iconButton("data-settings-close", "close", tr("Fermer"))}
          </div>
          <div class="ndb-settings-name">
            ${iconButton("data-view-layout-menu", db.view, tr("Disposition"))}
            <input data-settings-name maxlength="80" autocomplete="off" aria-label="${esc(tr("Nom de la vue"))}" value="${esc(current.name)}" ${canRename ? "" : "readonly"}>
            ${iconButton("data-settings-info", "info", tr("À propos de cette vue"))}
          </div>
          <div data-view-error role="alert"></div>` +
            (search
              ? navItem(
                  "data-settings-search",
                  "search",
                  tr("Rechercher dans la base"),
                  esc(search),
                )
              : "") +
            (structureLocked
              ? note(
                  tr(
                    "Structure verrouillée. Les réglages de vue restent temporaires.",
                  ),
                )
              : "") +
            navItem(
              "data-view-layout-menu",
              "table",
              tr("Disposition"),
              esc(tr(views[db.view])),
            ) +
            (!["calendar", "chart"].includes(db.view)
              ? navItem(
                  "data-columns",
                  "eye",
                  tr("Visibilité des propriétés"),
                  String(visibleCount),
                )
              : "") +
            navItem(
              "data-filters",
              "filter",
              tr("Filtrer"),
              rules.filterLabel(),
            ) +
            navItem("data-sorts", "sort", tr("Trier"), rules.sortLabel()) +
            (db.view === "calendar"
              ? calendar.settings()
              : db.view === "gallery"
                ? gallery.settings()
                : "") +
            (["table", "list", "board"].includes(db.view)
              ? navItem(
                  "data-card-groups",
                  "group",
                  tr("Regrouper par"),
                  esc(groupingKey() ? fieldName(groupingKey()) : ""),
                )
              : "") +
            (db.view === "chart"
              ? navItem(
                  "data-grouping",
                  "chart",
                  tr("Regrouper par"),
                  esc(fieldName(group)),
                )
              : "") +
            (conditional?.item() || "") +
            (opts.recordLink
              ? navItem(
                  "data-copy-view-link",
                  "link",
                  tr("Copier le lien de la vue"),
                  "",
                  false,
                )
              : "") +
            (search || rules.count()
              ? navItem(
                  "data-reset",
                  "close",
                  tr("Réinitialiser la vue"),
                  "",
                  false,
                )
              : "") +
            divider +
            caption(tr("Paramètres de la source")) +
            navItem("data-source", "source", tr("Source"), esc(sourceName)) +
            (!schemaLocked
              ? navItem("data-fields", "list", tr("Modifier les propriétés"))
              : "") +
            (!schemaLocked && automations
              ? navItem(
                  "data-automations",
                  "bolt",
                  tr("Automatisations"),
                  String(automations.count() || ""),
                )
              : "") +
            (!schemaLocked && opts.autofill && automations?.autofill
              ? navItem("data-ai-autofill", "wand", tr("Remplissage IA"))
              : "") +
            navItem(
              "data-view-archive",
              "archive",
              tr("Fiches archivées"),
              String(archivedCount || ""),
            ) +
            navItem("data-more-settings", "more", tr("Plus de paramètres")) +
            divider +
            (opts.openSource
              ? navItem(
                  "data-manage-sources",
                  "source",
                  tr("Gérer les sources de données"),
                )
              : "") +
            (canLock
              ? navItem(
                  "data-lock-source",
                  structureLocked ? "unlock" : "lock",
                  tr(
                    structureLocked
                      ? "Déverrouiller la base"
                      : "Verrouiller la base",
                  ),
                  "",
                  false,
                )
              : "") +
            (db.view !== "calendar"
              ? navItem(
                  "data-view-calendar",
                  "calendar",
                  tr("Ouvrir dans le calendrier"),
                  "",
                  false,
                )
              : "") +
            (["list", "board"].includes(db.view) ||
            (db.view === "table" && groupingKey())
              ? switchItem(
                  "data-group-colors",
                  svg("color"),
                  tr("Couleur des groupes"),
                  !!db.colorGroups,
                )
              : "") +
            (db.view === "board"
              ? switchItem(
                  "data-preview",
                  svg("page"),
                  tr("Aperçu du contenu"),
                  db.showPreview !== false,
                )
              : "") +
            (!schemaLocked
              ? switchItem(
                  "data-temporary",
                  svg("user"),
                  tr("Réglages temporaires"),
                  local,
                )
              : ""),
          null,
          (d, b) => {
            if ("settingsClose" in d) return closeMenu();
            if ("settingsSearch" in d) return searchMenu();
            if ("settingsInfo" in d)
              return paintMenu(
                back(tr("À propos de cette vue")) +
                  note(
                    tr(
                      "Cette vue est partagée avec les personnes ayant accès à la base.",
                    ),
                  ) +
                  note(
                    tr(
                      "Un lien ouvre la vue enregistrée sans accorder de nouveaux droits. Les recherches et réglages temporaires restent privés.",
                    ),
                  ),
                root,
              );
            if ("viewLayoutMenu" in d) return saved.openMenu(button, root);
            if ("viewCalendar" in d) return saved.openCalendar();
            if ("filters" in d) return rules.filterMenu(root);
            if ("sorts" in d) return rules.sortMenu(root);
            if ("conditionalColor" in d) return conditional.menu(root);
            if ("copyViewLink" in d) return copyView();
            if ("source" in d) return source();
            if ("manageSources" in d) return sources();
            if ("viewArchive" in d) return archive();
            if ("moreSettings" in d) return more();
            if ("automations" in d && !schemaLocked)
              return automations.menu(root);
            if ("aiAutofill" in d && !schemaLocked)
              return automations.autofill(root);
            if ("lockSource" in d) return lock();
            if ("temporary" in d) {
              saved.setTemporary();
              return root();
            }
            if ("cardGroups" in d) return groupByMenu(root);
            if ("calendarSettings" in d) return calendar.settingsMenu(root);
            if ("gallerySettings" in d) return gallery.settingsMenu(root);
            if ("preview" in d) {
              db.showPreview = db.showPreview === false;
              b.setAttribute("aria-checked", db.showPreview);
              if (!saved.isLocal()) notify();
              draw();
            }
            if ("columns" in d) return selectColumns();
            if ("grouping" in d) return grouping(root);
            if ("groupColors" in d) {
              db.colorGroups = !db.colorGroups;
              b.setAttribute("aria-checked", db.colorGroups);
              if (!saved.isLocal()) notify();
              draw();
            }
            if ("fields" in d) return fields();
            if ("reset" in d) {
              search = drill = "";
              rules.clear();
              draw();
              root();
            }
          },
        );
        const input = pop.querySelector("[data-settings-name]");
        if (!canRename) return;
        input.onfocus = () => input.select();
        const commit = () => {
          if (!input.isConnected || disposed) return;
          const error = saved.rename(input.value);
          pop.querySelector("[data-view-error]").textContent = error || "";
          input.value = saved.current().name;
          if (error) input.select();
          else input.blur();
        };
        input.onchange = commit;
        input.onkeydown = (e) => {
          if (e.isComposing || !["Escape", "Enter"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === "Escape") input.value = saved.current().name;
          commit();
        };
      };
      const fields = (parent = root) =>
        paintMenu(
          back(tr("Propriétés de la base")) +
            navItem("data-field-add", "plus", tr("Ajouter une propriété")) +
            divider +
            columns()
              .map(
                (k) =>
                  `<button data-config="${esc(k)}">${typeIcon(fieldType(k))}<span>${esc(fieldName(k))}</span>${svg("right")}</button>`,
              )
              .join(""),
          parent,
          (d) => {
            if ("config" in d)
              propMenu(button, field(d.config), () => fields(parent));
            else if ("fieldAdd" in d)
              propMenu(button, null, () => fields(parent));
          },
        );
      const selectColumns = () => {
        const card = cardPreference(),
          shown = new Set(
            card ? cardFields() : columns().filter((k) => !hidden.has(k)),
          );
        paintMenu(
          back(card ? tr("Propriétés affichées") : tr("Colonnes visibles")) +
            `<div class="ndb-all-columns"><button type="button" data-visibility="all">${esc(tr("Tout afficher"))}</button><button type="button" data-visibility="none">${esc(tr("Tout masquer"))}</button></div>` +
            columns()
              .filter((k) => !card || k !== "status")
              .map((k) =>
                switchItem(
                  `data-column="${esc(k)}"`,
                  typeIcon(fieldType(k)),
                  fieldName(k),
                  shown.has(k),
                ),
              )
              .join(""),
          root,
          (d, b) => {
            if ("visibility" in d) {
              const all = d.visibility === "all";
              if (card)
                db.cardFields = all
                  ? columns().filter((k) => k !== "status")
                  : [];
              else {
                hidden.clear();
                if (!all) for (const k of columns()) hidden.add(k);
                db.hiddenColumns = [...hidden];
              }
              if (!saved.isLocal()) notify();
              draw();
              selectColumns();
              return;
            }
            if (!("column" in d)) return;
            const k = d.column;
            if (shown.has(k)) {
              shown.delete(k);
              if (!card) hidden.add(k);
            } else {
              shown.add(k);
              if (!card) hidden.delete(k);
            }
            b.setAttribute("aria-checked", shown.has(k));
            if (card) db.cardFields = [...shown];
            else db.hiddenColumns = [...hidden];
            if (!saved.isLocal()) notify();
            draw();
          },
        );
      };
      if (quick === "filters") return rules.filterMenu(root);
      if (quick === "sorts") return rules.sortMenu(root);
      if (quick === "search") return searchMenu();
      root();
    }
    const chartKeys = () =>
      columns().filter((k) => k !== "due" || db.rows.some((r) => r.due));
    function grouping(parent = null) {
      const items = chartKeys().map((k) => [
        k,
        fieldName(k),
        typeIcon(fieldType(k)),
      ]);
      paintMenu(
        (parent
          ? back(tr("Regrouper par"))
          : '<div class="ndb-caption">' + tr("Regrouper par") + "</div>") +
          chooser(tr("Groupe"), "group-key", items, group),
        parent,
        (d) => {
          if (!("groupKey" in d)) return;
          group = d.groupKey;
          drill = "";
          if (db.chartGroup !== group) {
            db.chartGroup = group;
            if (!saved.isLocal()) notify();
          }
          if (!parent) closeMenu();
          draw();
          parent?.();
        },
      );
    }
    function visible() {
      const term = search.trim().toLocaleLowerCase(locale);
      const rows = db.rows.filter(
        (r) =>
          !r.deleted &&
          r.atlasArchived !== true &&
          (!term ||
            [
              r.title,
              bodyText(r),
              r.assignee,
              r.status,
              optionLabel("status", r.status),
              r.priority,
              optionLabel("priority", r.priority),
              r.due,
              ...db.properties
                .filter((p) => !aliases.has(p.id))
                .map((p) => value(r, p.id)),
            ]
              .map(display)
              .join(" ")
              .toLocaleLowerCase(locale)
              .includes(term)),
      );
      return rules.apply(rows);
    }
    function recordOrder() {
      const rows = visible();
      if (db.view === "calendar") return calendar.order();
      if (db.view === "chart" && chartRows)
        return chartRows.filter((r) => db.rows.includes(r));
      if (
        db.view === "list" ||
        db.view === "board" ||
        (db.view === "table" && groupingKey())
      )
        return buckets(rows)
          .filter((b) => !folded.has(b.key))
          .flatMap((b) => b.rows);
      return rows;
    }
    const tone = (v, key) => tint(optionColor(key, v));
    const chip = (v, key) =>
      window.AtlasPicker.tag(
        optionLabel(key, v),
        optionColor(key, v),
        key === "status" ? "status" : "select",
      );
    function cell(r, key) {
      const v = value(r, key),
        table = db.view === "table",
        type = fieldType(key);
      const attr = `class="ndb-cell ndb-${property(key) ? "custom" : esc(key)}" data-kind="${esc(type)}"`;
      if (key === "title") {
        const title = String(display(v) || tr("Sans titre"));
        const mark =
          (r.icon && window.AtlasDecoration?.icon(r.icon, 17)) ||
          (r.emoji ? esc(r.emoji) + " " : "");
        return `<button ${attr} data-open="${esc(r.id)}" aria-haspopup="dialog" title="${esc(title)}">${mark}${esc(title)}</button>`;
      }
      const label = fieldName(key),
        rich = pickerType(type) || type === "checkbox";
      const text =
        !table && key === "status"
          ? `<span class="ndb-dot ${tone(v, key)} ${window.AtlasPicker.isDone(db, v) ? "ndb-complete" : ""}"></span>`
          : rich
            ? format(key, v) ||
              (!table && key === "due"
                ? svg("calendar")
                : !table && key === "assignee"
                  ? svg("user")
                  : '<span class="ndb-empty-value">' + tr("Vide") + "</span>")
            : filled(v)
              ? esc(display(v))
              : '<span class="ndb-empty-value">' + tr("Vide") + "</span>";
      const name = esc(
        label +
          " · " +
          (type === "checkbox"
            ? yes(v)
              ? tr("Oui")
              : tr("Non")
            : filled(v)
              ? String(display(optionLabel(key, v))).slice(0, 250)
              : tr("Vide")),
      );
      if (type === "formula")
        return `<button type="button" ${attr} data-result="${esc(key)}" aria-readonly="true" title="${name}" aria-label="${name}">${text}</button>`;
      if (ro) return `<span ${attr} title="${name}">${text}</span>`;
      return `<button ${attr} data-edit="${esc(key)}" title="${name}" aria-label="${name}" ${type === "checkbox" ? `role="checkbox" aria-checked="${yes(v)}"` : rich ? 'aria-haspopup="dialog"' : ""}>${text}</button>`;
    }
    const metaCells = (r) =>
      shownMeta
        .filter(
          (k) =>
            filled(value(r, k)) ||
            (!opts.imported && !property(k)) ||
            fieldType(k) === "checkbox",
        )
        .map((k) => cell(r, k))
        .join("");
    const rowClass = (r) =>
      conditional?.className(r) ||
      (r.background && r.background !== "default"
        ? "ndb-painted " + tint(r.background)
        : "");
    const columnClass = (k) =>
      fieldColor(k) === "default"
        ? ""
        : "ndb-painted-col " + tint(fieldColor(k));
    function refreshCell(button, row, key) {
      if (!button?.isConnected) return;
      const template = document.createElement("template");
      template.innerHTML = cell(row, key);
      const next = template.content.firstElementChild;
      if (!next) return;
      for (const attr of next.attributes)
        button.setAttribute(attr.name, attr.value);
      button.replaceChildren(...next.childNodes);
    }
    function editPicker(button, row, key) {
      choose(button, row, key, notify, (state) => {
        if (disposed || !state.changed) return;
        const outside = ["outside", "replace"].includes(state.reason);
        if (outside) {
          if (state.schemaChanged) {
            for (const elem of content.querySelectorAll("[data-edit]")) {
              if (elem.dataset.edit !== key) continue;
              const r = find(elem.closest("[data-row]").dataset.row);
              if (r) refreshCell(elem, r, key);
            }
          } else refreshCell(button, row, key);
          if (
            db.view === "chart" ||
            rules.count() ||
            search ||
            (cardPreference() && key === "status") ||
            key === groupingKey()
          )
            pendingLayout = true;
        } else if (
          (cardPreference() && key === "status") ||
          key === groupingKey() ||
          db.view === "chart" ||
          rules.count() ||
          search ||
          state.schemaChanged
        ) {
          draw();
          rowControl(row, "edit", key)?.focus({ preventScroll: true });
        } else refreshCell(button, row, key);
      });
    }
    const handle = (r) =>
      iconButton(
        `class="ndb-handle" data-handle="${esc(r.id)}" aria-expanded="false"${ro ? "" : " data-draggable"}`,
        !ro && db.view === "table" ? "grip" : "more",
        ro
          ? tr("Options de la fiche")
          : tr("Options de la fiche · Maintenir et glisser pour déplacer"),
      );
    const rename = (r) =>
      ro
        ? ""
        : iconButton(
            `class="ndb-rename" data-rename="${esc(r.id)}"`,
            "edit",
            tr("Renommer"),
          );
    const open = (r) =>
      `<button class="ndb-open" data-open="${esc(r.id)}" aria-haspopup="dialog" aria-label="${esc(r.title ? tr("Ouvrir {0}", display(r.title)) : tr("Ouvrir la fiche"))}" title="${tr("Aperçu latéral")}">${svg("peek")}</button>`;
    const quickAdd = (status) =>
      ro
        ? ""
        : `<button class="ndb-add-row" data-add="${esc(status || "")}">${svg("plus")}${opts.imported ? tr("Nouvelle fiche") : tr("Nouvelle tâche")}</button>`;
    function discussionCount(row) {
      return (
        (Number(opts.commentCounts?.[row.id]) || 0) +
        (Array.isArray(row.comments) ? row.comments.length : 0)
      );
    }
    function commentBadge(row) {
      if (!opts.discuss || !discussionCount(row)) return "";
      return `<button class="ad-count" data-row-discussion="${esc(row.id)}" aria-label="${esc(tr("Commentaires"))} · ${discussionCount(row)}">${svg("comments")}${discussionCount(row)}</button>`;
    }
    async function openDiscussion(row) {
      if (!opts.discuss || !row) return;
      closeMenu();
      if ((await opts.flush?.()) === false || disposed) return;
      return opts.discuss(row, Array.isArray(row.comments) ? row.comments : []);
    }
    function card(r) {
      const excerpt =
        db.showPreview === false
          ? ""
          : bodyText(r).replace(/\s+/g, " ").trim().slice(0, 180);
      return `<div class="ndb-card ${rowClass(r)}" data-row="${esc(r.id)}" draggable="${!ro}">
        <div class="ndb-card-title">${cell(r, "status")}${cell(r, "title")}${rename(r)}${handle(r)}</div>
        ${excerpt ? `<p class="ndb-excerpt">${esc(excerpt)}</p>` : ""}
        <div class="ndb-card-meta">${metaCells(r)}${commentBadge(r)}</div>
      </div>`;
    }
    function listRow(r) {
      return `<div class="ndb-list-row ${rowClass(r)}" data-row="${esc(r.id)}">
        ${cell(r, "status")}${cell(r, "title")}${rename(r)}<div class="ndb-list-meta">${commentBadge(r)}${metaCells(r)}</div>${handle(r)}
      </div>`;
    }
    function groupValue(k, r) {
      if (!k) return "";
      if (fieldType(k) === "checkbox") return String(yes(value(r, k)));
      return String(value(r, k));
    }
    function setGroup(row, k, token) {
      if (!k || token == null) return;
      row[k] = fieldType(k) === "checkbox" ? token === "true" : token;
    }
    function buckets(rows) {
      const k = groupingKey();
      if (!k) return [{ key: "", rows }];
      const options =
        k === "status"
          ? statuses
          : k === "priority"
            ? levels
            : fieldType(k) === "checkbox"
              ? ["true", "false"]
              : field(k).options?.map((x) => x.name) || [];
      const map = new Map(options.map((x) => [String(x), []]));
      for (const row of rows) {
        const key = groupValue(k, row);
        if (!map.has(key)) map.set(key, []);
        map.get(key).push(row);
      }
      if (!map.size) map.set("", []);
      return Array.from(map, ([key, rows]) => ({ key, rows }));
    }
    function groupHeader(s, k, length) {
      const collapse = folded.has(s);
      const name = !s
        ? tr("Sans valeur")
        : fieldType(k) === "checkbox"
          ? tr(s === "true" ? "Cochée" : "Non cochée")
          : display(optionLabel(k, s));
      const tag =
        s && listType(fieldType(k))
          ? chip(s, k)
          : `<span class="ndb-group-plain">${esc(name)}</span>`;
      return `<div class="ndb-group"><button type="button" class="ndb-fold" data-fold-key="${esc(s)}" aria-expanded="${!collapse}" aria-label="${esc(name)}">${svg(collapse ? "right" : "down")}${tag}</button><span class="ndb-count">${length}</span>
        ${ro ? "" : iconButton(`data-add="${esc(s)}" data-group-add`, "plus", tr("Ajouter dans {0}", name))}</div>`;
    }
    function grouped(rows) {
      const board = db.view === "board",
        k = groupingKey();
      if (!k)
        return (
          '<div class="ndb-list ndb-flat">' +
          rows.map(listRow).join("") +
          quickAdd("") +
          "</div>"
        );
      const all = buckets(rows);
      const result = all
        .map(({ key: s, rows: subset }) => {
          if (
            !subset.length &&
            (!board ||
              ((db.hideEmptyGroups || search || rules.hasFilters()) &&
                rows.length))
          )
            return "";
          const collapse = folded.has(s);
          return `<section class="ndb-column ${db.colorGroups ? "ndb-tinted-group " + tone(s, k) : ""}" data-drop="${esc(s)}">
        ${groupHeader(s, k, subset.length)}
        ${collapse ? "" : `<div class="ndb-cards">${subset.map(board ? card : listRow).join("")}</div>${board && !subset.length ? quickAdd(s) : ""}`}</section>`;
        })
        .join("");
      return `<div class="${board ? "ndb-board" : "ndb-list"}">${result}${board || !rows.length ? "" : quickAdd("")}</div>`;
    }
    let tableLimit = 45;
    let moreRows,
      closeRecord,
      cancelDrag,
      disposed = false;
    function cleanupRecord() {
      const dispose = closeRecord;
      closeRecord = null;
      dispose?.();
    }
    function updateBadge({ detail }) {
      if (detail.pageId !== opts.pageId || !detail.rowId) return;
      const row = find(detail.rowId);
      const visibleRow =
        row && rowControl(row, "handle", row.id)?.closest("[data-row]");
      const meta = visibleRow?.querySelector(".ndb-card-meta,.ndb-list-meta");
      if (!meta) return;
      meta.querySelector(".ad-count")?.remove();
      meta.insertAdjacentHTML(
        meta.matches(".ndb-list-meta") ? "afterbegin" : "beforeend",
        commentBadge(row),
      );
    }
    if (opts.discuss) window.addEventListener("atlas-discussion", updateBadge);
    el._dbCleanup = () => {
      window.removeEventListener("atlas-discussion", updateBadge);
      disposed = true;
      grid?.cleanup();
      tableControls?.cleanup();
      selection?.cleanup();
      calendar?.cleanup();
      closeImport?.();
      moreRows?.disconnect();
      if (searchFrame) cancelAnimationFrame(searchFrame);
      window.AtlasPicker?.close();
      cleanupRecord();
      cancelDrag?.();
      if (pop.matches(":popover-open")) pop.hidePopover();
      stopPositioning();
    };
    // Headers and records share a render queue. Pagination never truncates the
    // filter, the aggregate or the selection, even when a group spans batches.
    let tablePlan = [],
      expandedRows = [];
    function planTable(rows) {
      const key = groupingKey();
      if (!key) {
        expandedRows = rows;
        tablePlan = rows.map((row) => ({ row }));
        return;
      }
      tablePlan = [];
      expandedRows = [];
      for (const section of buckets(rows)) {
        if (!section.rows.length) continue;
        tablePlan.push({ section, key });
        if (folded.has(section.key)) continue;
        for (const row of section.rows) {
          tablePlan.push({ row, token: section.key });
          expandedRows.push(row);
        }
      }
    }
    function tableRows(rows, keys) {
      return rows
        .map(({ row: r, section, key, token }) =>
          section
            ? `<tr class="tc-section" data-drop="${esc(section.key)}"><th colspan="${keys.length + (schemaLocked ? 1 : 2)}" class="${db.colorGroups ? "ndb-tinted-group " + tone(section.key, key) : ""}">${groupHeader(section.key, key, section.rows.length)}</th></tr>`
            : `<tr class="${rowClass(r)}" data-row="${esc(r.id)}" ${token === undefined ? "" : `data-drop="${esc(token)}"`}>
          <td><div class="ndb-table-title">${selection.slot(r)}${cell(r, "title")}${handle(r)}${open(r)}</div></td>
          ${keys.map((key) => `<td class="${columnClass(key)}">${cell(r, key)}</td>`).join("")}${schemaLocked ? "" : "<td></td>"}
        </tr>`,
        )
        .join("");
    }
    function table(rows) {
      planTable(rows);
      const keys = tableControls.keys();
      return `<div class="ndb-table-scroll"><table>${tableControls.header(keys)}<tbody>${tableRows(tablePlan.slice(0, tableLimit), keys)}</tbody>${tableControls.footer(rows, keys)}</table>
        ${tablePlan.length > tableLimit ? `<button type="button" class="ndb-load-next">${tr("Voir la suite · {0} / {1}", tablePlan.slice(0, tableLimit).filter((x) => x.row).length, expandedRows.length)}</button>` : ""}
        ${rows.length ? quickAdd("") : ""}</div>`;
    }
    // Append instead of re-rendering the focused field when a long table scrolls.
    function attachMore(rows) {
      const more = q(".ndb-load-next");
      if (!more) return;
      const body = q("tbody"),
        keys = tableControls.keys();
      const append = () => {
        if (!more.isConnected || tableLimit >= rows.length) return;
        const batch = rows.slice(tableLimit, tableLimit + 45);
        const fragment = document.createElement("tbody");
        fragment.innerHTML = tableRows(batch, keys);
        if (!ro) fragment.querySelectorAll("[data-handle]").forEach(drag);
        body.append(...fragment.children);
        tableLimit += batch.length;
        if (tableLimit >= rows.length) {
          moreRows?.disconnect();
          more.remove();
        } else
          more.textContent = `${tr("Voir la suite · {0} / {1}", tablePlan.slice(0, tableLimit).filter((x) => x.row).length, expandedRows.length)}`;
      };
      more.onclick = append;
      if (window.IntersectionObserver) {
        moreRows = new IntersectionObserver(
          (entries) => {
            if (entries.some((item) => item.isIntersecting)) append();
          },
          { root: el.closest("main"), rootMargin: "600px 0px" },
        );
        moreRows.observe(more);
      }
    }
    const categoryLimit = 15;
    const categoryText = (raw) => String(display(raw) ?? "").trim();
    function defaultGroup(props) {
      if (db.rows.some((r) => r.status && r.status !== "Sans statut"))
        return "status";
      const preferred = [
        /\bdecision\b/,
        /\b(country|pays)\b/,
        /\b(category|categorie|type|region|segment|stage)\b/,
      ];
      const rank = (p) => {
        const name = String(p.name)
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        const i = preferred.findIndex((pattern) => pattern.test(name));
        return i < 0 ? preferred.length : i;
      };
      for (const p of [...props].sort((a, b) => rank(a) - rank(b))) {
        const values = new Set();
        for (const r of db.rows) {
          const label = categoryText(value(r, p.id));
          if (label) values.add(label);
          if (values.size > categoryLimit) break;
        }
        if (values.size >= 2 && values.size <= categoryLimit) return p.id;
      }
      return new Set(db.rows.map((r) => value(r, "priority"))).size > 1
        ? "priority"
        : "status";
    }
    function chart(rows) {
      if (!rows.length) {
        drill = "";
        return "";
      }
      const props = db.properties.filter(
        (p) =>
          !aliases.has(p.id) &&
          !Object.hasOwn(labels, p.id) &&
          !["__proto__", "id", "attachments"].includes(p.id),
      );
      const fields = chartKeys().map((k) => [k, fieldName(k)]);
      if (!fields.some(([id]) => id === group)) {
        group = defaultGroup(props);
        drill = "";
      }
      const names =
        group === "status" ? statuses : group === "priority" ? levels : null;
      const buckets = new Map();
      for (const name of names || []) {
        buckets.set(name, {
          id: name,
          raw: name,
          label: categoryText(optionLabel(group, name)),
          color: tone(name, group),
          rows: [],
        });
      }
      for (const r of rows) {
        const raw = value(r, group),
          kind = fieldType(group);
        const distinct =
          kind === "multi_select" ? [...new Set(splitValues(raw))] : [raw];
        if (!distinct.length) distinct.push("");
        for (const entry of distinct) {
          const label =
            kind === "checkbox"
              ? yes(entry)
                ? tr("Oui")
                : tr("Non")
              : categoryText(optionLabel(group, entry));
          const id = names ? entry : label ? "v:" + label : "empty";
          if (!buckets.has(id))
            buckets.set(id, {
              id,
              raw: kind === "checkbox" ? yes(entry) : entry,
              label: label || tr("Sans valeur"),
              rows: [],
            });
          buckets.get(id).rows.push(r);
        }
      }
      let bars = [...buckets.values()];
      if (!names) {
        const compare = new Intl.Collator(locale, { numeric: true });
        bars = bars
          .filter((b) => b.id !== "empty")
          .sort(
            (a, b) =>
              b.rows.length - a.rows.length ||
              compare.compare(a.label, b.label),
          );
        const rest = bars.splice(categoryLimit);
        if (fieldType(group) !== "text")
          bars.sort((a, b) =>
            fieldType(group) === "number"
              ? Number(a.raw) - Number(b.raw)
              : compare.compare(a.label, b.label),
          );
        const colors = [
          "ndb-status-1",
          "ndb-status-3",
          "ndb-status-2",
          "ndb-priority-0",
          "ndb-priority-2",
        ];
        bars.forEach((bar, i) => {
          bar.color = listType(fieldType(group))
            ? tone(bar.raw, group)
            : colors[i % colors.length];
        });
        if (rest.length)
          bars.push({
            id: "rest",
            label: tr("Autres"),
            rows: [...new Set(rest.flatMap((b) => b.rows))],
          });
        if (buckets.has("empty")) bars.push(buckets.get("empty"));
      }
      const selected = bars.find((b) => b.id === drill && b.rows.length);
      if (!selected) drill = "";
      chartRows = selected?.rows || null;
      drillValue = selected?.raw;
      return `<div class="ndb-chart"><div class="ndb-chart-heading">
        <strong>${opts.imported ? (rows.length === 1 ? tr("{0} fiche", rows.length) : tr("{0} fiches", rows.length)) : rows.length === 1 ? tr("{0} tâche", rows.length) : tr("{0} tâches", rows.length)}</strong>
        <button data-group aria-label="${tr("Regrouper par")}">${typeIcon(fieldType(group))}<span>${esc(fieldName(group))}</span>${svg("down")}</button>
        </div>${bars
          .map((bar) => {
            const n = bar.rows.length,
              pct = (n / rows.length) * 100;
            return `<button class="ndb-bar ${bar.color || ""}" data-drill="${esc(bar.id)}" aria-pressed="${selected === bar}" ${n ? "" : "disabled"}>
            <span title="${esc(bar.label)}">${esc(bar.label)}</span><span class="ndb-track"><span style="width:${pct}%"></span></span><b>${n}</b><span>${Math.round(pct).toLocaleString(locale)}${locale.startsWith("fr") || locale.startsWith("es") ? " " : ""}%</span>
          </button>`;
          })
          .join("")}</div>${
          selected
            ? `<div class="ndb-group"><span class="ndb-chip ${selected.color || ""}">${esc(selected.label)}</span><span class="ndb-count">${selected.rows.length}</span>${iconButton("data-drill=''", "close", tr("Fermer la liste"))}</div>${selected.rows.map(listRow).join("")}`
            : '<p class="ndb-hint">' +
              tr("Sélectionnez une barre pour afficher les fiches.") +
              "</p>"
        }`;
    }
    // Leave the next cell mounted when focus moves within a sorted or filtered view.
    let pendingLayout = false;
    content.addEventListener("focusout", (e) => {
      if (pendingLayout && !content.contains(e.relatedTarget)) {
        queueMicrotask(() => {
          if (pendingLayout && !content.contains(document.activeElement))
            draw();
        });
      }
    });
    function rowControl(r, attribute, key) {
      const row = [...content.querySelectorAll("[data-row]")].find(
        (node) => node.dataset.row === String(r.id),
      );
      return (
        row &&
        [...row.querySelectorAll("[data-" + attribute + "]")].find(
          (node) => node.dataset[attribute] === key,
        )
      );
    }
    function draw() {
      if (disposed) return;
      pendingLayout = false;
      chartRows = null;
      shownMeta = cardFields();
      moreRows?.disconnect();
      const rows = visible(),
        active = search || rules.hasFilters();
      const left =
        q(db.view === "board" ? ".ndb-board" : ".ndb-table-scroll")
          ?.scrollLeft || 0;
      grid?.cleanup();
      tableControls.cleanup();
      selection.cleanup();
      calendar.cleanup();
      saved.render();
      const count = Number(!!search) + rules.count();
      q("[data-tools] span").textContent = count || "";
      for (const [action, on] of [
        ["filters", rules.hasFilters()],
        ["sorts", !!rules.sortLabel()],
        ["search", !!search],
      ])
        q('[data-quick="' + action + '"]').classList.toggle("ndb-on", on);
      content.innerHTML =
        (db.view === "table"
          ? table(rows)
          : db.view === "calendar"
            ? calendar.render(rows)
            : db.view === "gallery"
              ? rows.length
                ? gallery.render(rows)
                : ""
              : db.view === "chart"
                ? chart(rows)
                : rows.length || (db.view === "board" && !active)
                  ? grouped(rows)
                  : "") +
        (rows.length || (db.view === "calendar" && !active)
          ? ""
          : `<div class="ndb-empty" role="status">${
              active
                ? `${tr("Aucune fiche ne correspond aux critères.")}<button data-clear>${tr("Réinitialiser")}</button>`
                : ro
                  ? tr("Aucune fiche pour le moment.")
                  : db.view === "board"
                    ? tr("Ajoutez une fiche dans la colonne de votre choix.")
                    : `${tr("Aucune fiche pour le moment.")}<button data-add data-new-record>${tr("Créer une fiche")}</button>`
            }</div>`);
      const scroller = q(".ndb-board,.ndb-table-scroll");

      if (!ro) content.querySelectorAll("[data-handle]").forEach(drag);
      if (db.view === "calendar") calendar.attach(rows);
      if (db.view === "table") {
        tableControls.attach(rows);
        selection.attach(expandedRows);
        grid?.attach(expandedRows, ["title", ...tableControls.keys()]);
        attachMore(tablePlan);
      }
      if (scroller) scroller.scrollLeft = left;
    }

    function createRow(status = "", assignee = "") {
      return {
        id: uid(),
        title: "",
        status:
          status ||
          (opts.imported && hidden.has("status")
            ? "Sans statut"
            : defaultStatus),
        priority:
          opts.imported && hidden.has("priority")
            ? "Non définie"
            : defaultPriority,
        due: "",
        assignee,
        notes: "",
      };
    }
    function add(
      status,
      draft = false,
      assignee = "",
      groupToken = null,
      preset,
      when,
    ) {
      if (ro || disposed) return;
      const row = createRow(status, assignee);
      Object.assign(row, preset ?? templates.defaults(), rules.defaults());
      if (db.view === "calendar") {
        const day = when ?? calendar.selected();
        if (
          day &&
          typeof day.iso === "string" &&
          (day.key === "due" ||
            ["date", "datetime"].includes(property(day.key)?.type))
        ) {
          const previous = row[day.key];
          row[day.key] = day.iso
            ? (window.AtlasCalendar.shift(
                previous,
                String(previous ?? "").slice(0, 10),
                day.iso,
              ) ?? day.iso)
            : "";
        }
      }
      if (assignee) row.assignee = assignee;
      if (groupToken !== null) setGroup(row, groupingKey(), groupToken);
      if (db.view === "chart" && drill && drillValue !== undefined)
        row[group] =
          fieldType(group) === "multi_select"
            ? splitValues(drillValue)
            : structuredClone(drillValue);
      if (draft) return showRecord(row, { fresh: true });
      const column = [...content.querySelectorAll("[data-drop]")].find(
        (c) => c.dataset.drop === groupValue(groupingKey(), row),
      );
      const form = document.createElement("form");
      form.className = "ndb-composer";
      form.innerHTML = `<input placeholder="${opts.imported ? tr("Nouvelle fiche") : tr("Nouvelle tâche")}" aria-label="${tr("Nom de la fiche")}" required>${iconButton("data-create", "check", tr("Créer"))}${iconButton("data-cancel", "close", tr("Annuler"))}`;
      q(".ndb-composer")?.remove();
      (column?.querySelector(".ndb-cards") || content).prepend(form);
      const input = form.querySelector("input");
      input.focus();
      form.querySelector("[data-cancel]").onclick = () => form.remove();
      form.onkeydown = (e) => {
        if (e.key === "Escape") form.remove();
      };
      form.querySelector("[data-create]").onclick = () => form.requestSubmit();
      form.onsubmit = (e) => {
        e.preventDefault();
        if (!input.value.trim()) return;
        row.title = input.value.trim();
        db.rows.unshift(row);
        search = "";
        notify();
        draw();
        el.openRow(row.id, { fresh: true });
      };
    }
    function edit(button, r) {
      if (!button || !r || ro || button.hasAttribute("data-result")) return;
      const key = button.dataset.edit || "title";
      if (pickerType(fieldType(key)) || fieldType(key) === "checkbox")
        return editPicker(button, r, key);
      const multiline =
        fieldType(key) === "text" &&
        /[\r\n]/.test(String(display(value(r, key))));
      const input = document.createElement(multiline ? "textarea" : "input");
      if (!multiline)
        input.type = fieldType(key) === "phone" ? "tel" : fieldType(key);
      else input.rows = 4;
      if (input.type === "number") input.step = "any";
      input.value = display(value(r, key));
      const original = input.value;
      input.className = "ndb-inline ndb-" + (property(key) ? "custom" : key);
      input.setAttribute("aria-label", fieldName(key));
      button.replaceWith(input);
      const card = input.closest(".ndb-card");
      if (card) card.draggable = false;
      input.onkeydown = (e) => {
        if (
          e.key === "Tab" &&
          !e.isComposing &&
          input.closest("tr[data-row]")
        ) {
          const next = nextCell(input, "Tab", e.shiftKey);
          if (next) {
            e.preventDefault();
            focusCell(next);
          }
          return;
        }
        if (
          e.isComposing ||
          (multiline && e.shiftKey) ||
          !["Enter", "Escape"].includes(e.key)
        )
          return;
        e.preventDefault();
        if (e.key === "Escape") input.value = original;
        input.blur();
        (button.isConnected ? button : rowControl(r, "edit", key))?.focus();
      };
      input.onblur = (e) => {
        input.onblur = null;
        if (card) card.draggable = true;
        input.replaceWith(button);
        if (input.value === original || !input.validity.valid) return;
        r[key] =
          fieldType(key) === "number" && input.value !== ""
            ? Number(input.value)
            : input.value;
        notify();
        refreshCell(button, r, key);
        if (key === "title") {
          const check = button
            .closest("[data-row]")
            ?.querySelector(".ars-select");
          if (check) check.outerHTML = selection.slot(r);
          const opener = button
            .closest("[data-row]")
            .querySelector(".ndb-open");
          opener?.setAttribute(
            "aria-label",
            r.title
              ? tr("Ouvrir {0}", display(r.title))
              : tr("Ouvrir la fiche"),
          );
        }
        if (rules.count() || search || key === groupingKey()) {
          if (content.contains(e.relatedTarget)) pendingLayout = true;
          else draw();
        }
      };
      input.focus();
    }
    function remove(row) {
      if (
        schemaLocked ||
        !db.rows.includes(row) ||
        !confirm(tr("Supprimer cette fiche ?"))
      )
        return false;
      db.rows = db.rows.filter((r) => r !== row);
      notify();
      draw();
      return true;
    }
    function showRecord(
      row,
      { full = !!db.fullPageRecords, fresh = false } = {},
    ) {
      window.AtlasPicker?.close();
      if (!row || disposed) return;
      if (pop.matches(":popover-open")) pop.hidePopover();
      cleanupRecord();
      let draft = !db.rows.includes(row);
      const commit = () => {
        if (ro || disposed) return;
        if (draft) {
          if (!db.rows.includes(row)) db.rows.unshift(row);
          draft = false;
          search = "";
        }
        notify();
      };
      closeRecord = window.showAtlasRecord({
        row,
        db,
        opts: structureLocked ? { ...opts, contentOnly: true } : opts,
        el,
        notify: commit,
        draw,
        visible: recordOrder,
        value,
        fieldName,
        fieldType,
        field,
        fieldColor,
        typeIcon,
        choose,
        format,
        fieldTypePicker: pickerType,
        propMenu,
        yes,
        tint,
        colorChoices,
        hidden,
        columns,
        display,
        remove,
        saveTemplate: schemaLocked
          ? null
          : (button, back) => templates.saveFrom(button, row, back),
        open: el.openRow,
        full,
        fresh,
      });
    }
    el.openRow = (id, settings) => showRecord(find(id), settings);
    el.newTask = (assignee) => {
      if (!ro && !disposed) add(defaultStatus, true, assignee);
    };
    function propMenu(
      button,
      current = null,
      parent = null,
      recordChange = null,
      launch = {},
    ) {
      if (schemaLocked) return;
      if (!parent) popup(button, "", true);
      const key = current?.id || crypto.randomUUID(),
        source = property(key),
        locked = !!current && !source;
      const proposal = {
        id: key,
        name: current?.name || "",
        type: current?.type || "text",
        color: fieldColor(key),
        formula: source?.formula || "",
      };
      let choices = structuredClone(current?.options || []),
        renames = [];
      function update() {
        fieldCache.clear();
        closeMenu();
        notify();
        if (recordChange) recordChange(key);
        else draw();
      }
      function changeType(type) {
        proposal.type = type;
        if (
          !proposal.name.trim() ||
          (!current &&
            Object.values(kinds).some((label) => tr(label) === proposal.name))
        )
          proposal.name = tr(kinds[type]);
        if (listType(type) && !choices.length) {
          const names = [
            ...new Set(db.rows.flatMap((row) => splitValues(row[key]))),
          ];
          choices = names.length
            ? names.map((name, i) => ({
                name: String(name),
                color: ["blue", "yellow", "purple", "orange", "pink", "green"][
                  i % 6
                ],
              }))
            : type === "status"
              ? structuredClone(defaultOptions.status.slice(0, 4))
              : [];
        }
        editForm();
      }
      const convert = (v) => {
        if (!filled(v)) return v;
        const kind = proposal.type;
        if (kind === "multi_select")
          return [...new Set(splitValues(v).map(String))];
        if (Array.isArray(v) && v.length > 1 && kind !== "text")
          throw Error(
            tr(
              "Plusieurs valeurs sont sélectionnées. Conservez-en une avant la conversion.",
            ),
          );
        const str = Array.isArray(v) ? v.join(", ") : String(v);
        if (kind === "number") {
          if (!Number.isFinite(Number(str)))
            throw Error(tr("Une valeur ne peut pas être convertie en nombre."));
          return Number(str);
        }
        if (kind === "checkbox") {
          if (!yes(str) && !/^(?:non|no|false|0|unchecked|__no__)$/i.test(str))
            throw Error(
              tr("Une valeur ne peut pas être convertie en case à cocher."),
            );
          return yes(str);
        }
        if (kind === "date" || kind === "datetime") {
          if (
            !str
              .split("/")
              .every(
                (d) =>
                  /^\d{4}-\d\d-\d\d(?:T\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)?)?$/.test(
                    d,
                  ) && Number.isFinite(Date.parse(d)),
              )
          )
            throw Error(
              tr(
                "Utilisez des dates au format AAAA-MM-JJ avant la conversion.",
              ),
            );
        }
        return str;
      };
      function apply(confirmReplace = false) {
        const info = pop.querySelector("[data-prop-error]");
        const name = proposal.name.trim() || tr(kinds[proposal.type]);
        if (
          !locked &&
          (!current || current.name !== name) &&
          (/[\u0000-\u001f<>]/.test(name) || name.length > 120)
        ) {
          info.textContent = tr(
            "Choisissez un nom de 120 caractères maximum sans chevrons.",
          );
          pop.querySelector("input")?.focus();
          return;
        }
        if (
          !locked &&
          columns().some(
            (k) =>
              k !== key &&
              fieldName(k).toLocaleLowerCase(locale) ===
                name.toLocaleLowerCase(locale),
          )
        ) {
          info.textContent = tr("Une propriété porte déjà ce nom.");
          pop.querySelector("input")?.focus();
          return;
        }
        if (proposal.type === "formula") {
          const err =
            window.AtlasFormulas?.error(db, proposal) ??
            tr("Formule indisponible");
          if (err) {
            info.textContent = err;
            return;
          }
          if (
            !confirmReplace &&
            source &&
            current.type !== "formula" &&
            db.rows.some((r) => filled(r[key]))
          ) {
            paintMenu(
              back(tr("Changer le type")) +
                '<p class="ndb-warning">' +
                esc(
                  tr(
                    "La formule remplacera les valeurs existantes de cette propriété. Dupliquez la colonne pour les conserver.",
                  ),
                ) +
                "</p>" +
                '<button data-confirm-formula class="ndb-danger">' +
                esc(tr("Remplacer les valeurs")) +
                "</button>",
              editForm,
              (d) => {
                if ("confirmFormula" in d) apply(true);
              },
            );
            return;
          }
        }
        if (!locked) {
          let next;
          try {
            if (
              source &&
              proposal.type !== current.type &&
              proposal.type !== "formula"
            )
              next = db.rows.map((r) => convert(value(r, key)));
          } catch (err) {
            info.textContent = err.message;
            return;
          }
          if (next)
            db.rows.forEach((r, i) => {
              if (next[i] !== undefined) r[key] = next[i];
            });
          const p = source || { id: key };
          if (!source) {
            if (cardPreference() && !db.cardFields)
              db.cardFields = defaultMetas();
            db.properties.push(p);
            if (launch.neighbor)
              tableControls.insert(key, launch.neighbor, launch.before);
            if (cardPreference()) db.cardFields.push(key);
          }
          if (source && name !== current.name && name !== source.name)
            window.AtlasFormulas?.rename(db, source.name, name);
          if (!current || name !== current.name) p.name = name;
          p.type = proposal.type;
          if (p.type === "formula") {
            p.formula = proposal.formula;
            if (source && current.type !== "formula") {
              for (const row of db.rows) delete row[key];
              templates?.removeField(key);
            }
          } else delete p.formula;
          if (!listType(p.type)) delete p.options;
        }
        if (listType(proposal.type)) {
          for (const rename of renames) updateOptions(key, choices, rename);
          updateOptions(key, choices);
        }
        if (proposal.color !== "default")
          (db.fieldColors ??= {})[key] = proposal.color;
        else if (db.fieldColors) delete db.fieldColors[key];
        update();
      }
      const typeMenu = () => {
        paintMenu(
          back(tr("Type de propriété")) +
            chooser(
              tr("Type"),
              "kind",
              Object.entries(kinds).map(([id, label]) => [
                id,
                tr(label),
                typeIcon(id),
              ]),
              proposal.type,
            ),
          editForm,
          (d) => {
            if ("kind" in d) changeType(d.kind);
          },
        );
      };
      const optionsMenu = () => {
        const f = {
          ...proposal,
          options: choices,
          manageOnly: true,
          required: locked,
          ...(locked ? { label: (name) => optionLabel(key, name) } : {}),
        };
        const optionsAnchor = pop.querySelector("[data-manage]");
        window.AtlasPicker.open({
          anchor: optionsAnchor,
          field: f,
          value: f.type === "multi_select" ? [] : "",
          options: choices,
          isUsed: (name) =>
            db.rows.some(
              (r) =>
                renames.reduce(
                  (v, edit) => (edit.from === v ? edit.to : v),
                  value(r, key),
                ) === name,
            ),
          members,
          onOptions(next, rename) {
            choices = structuredClone(next);
            if (rename) renames.push(rename);
            const summary = optionsAnchor.querySelector("small");
            if (summary) summary.innerHTML = previewOptions();
          },
          onBack: () => optionsAnchor.focus({ preventScroll: true }),
        });
      };
      const previewOptions = () =>
        choices.length
          ? choices
              .slice(0, 2)
              .map((o) =>
                window.AtlasPicker.tag(
                  optionLabel(key, o.name),
                  o.color,
                  proposal.type,
                ),
              )
              .join("") +
            (choices.length > 2 ? " +" + (choices.length - 2) : "")
          : tr("Aucune");
      function editForm() {
        const heading = current
          ? tr("Modifier la propriété")
          : tr("Nouvelle propriété");
        paintMenu(
          (parent
            ? back(heading)
            : `<div class="ndb-caption">${heading}</div>`) +
            (locked
              ? `<div class="ndb-locked">${typeIcon(proposal.type)}${esc(proposal.name)}</div>`
              : `<div class="ndb-name-input"><input data-name data-autofocus aria-label="${tr("Nom de la propriété")}" maxlength="120" placeholder="${tr("Nom de la propriété")}" value="${esc(proposal.name)}"></div>` +
                navItem(
                  "data-type-menu",
                  { date: "calendar", person: "user", url: "link" }[
                    proposal.type
                  ] || proposal.type,
                  tr("Type"),
                  esc(tr(kinds[proposal.type])),
                )) +
            (proposal.type === "formula"
              ? "<div data-formula-host></div>"
              : "") +
            (listType(proposal.type)
              ? navItem("data-manage", "list", tr("Options"), previewOptions())
              : "") +
            navItem(
              "data-paint",
              "color",
              tr("Arrière-plan"),
              swatch(proposal.color) + esc(tr(palette[proposal.color])),
            ) +
            (current && !recordChange
              ? divider +
                navItem(
                  "data-sort-asc",
                  "sort",
                  tr("Trier par ordre croissant"),
                  "",
                  false,
                ) +
                navItem(
                  "data-sort-desc",
                  "sort",
                  tr("Trier par ordre décroissant"),
                  "",
                  false,
                ) +
                (db.view === "table"
                  ? navItem(
                      "data-hide",
                      "eye",
                      tr("Masquer dans la table"),
                      "",
                      false,
                    )
                  : "")
              : "") +
            (source
              ? divider +
                `<button type="button" class="ndb-danger" data-remove-property>${svg("trash")}${tr("Supprimer la propriété")}</button>`
              : "") +
            `<div data-prop-error role="alert"></div><div class="ndb-save-row"><button data-cancel-prop>${tr("Annuler")}</button><button data-apply class="ndb-primary">${current ? tr("Enregistrer") : tr("Créer")}</button></div>`,
          parent,
          (d, b) => {
            if ("typeMenu" in d) typeMenu();
            if ("paint" in d)
              paintMenu(
                back(tr("Arrière-plan")) +
                  colorChoices("paint-color", proposal.color),
                editForm,
                (item) => {
                  if (item.paintColor) {
                    proposal.color = item.paintColor;
                    editForm();
                  }
                },
              );
            if ("manage" in d) optionsMenu();
            if ("apply" in d) apply();
            if ("cancelProp" in d) parent ? parent() : closeMenu();
            if ("hide" in d) {
              hidden.add(key);
              db.hiddenColumns = [...hidden];
              update();
            }
            if ("sortAsc" in d || "sortDesc" in d) {
              rules.sortBy(key, "sortDesc" in d);
              closeMenu();
              draw();
            }
            if ("removeProperty" in d && source) {
              paintMenu(
                back(tr("Supprimer la propriété")) +
                  `<p class="ndb-warning">${esc(db.rows.length === 1 ? tr("Supprimer « {0} » et sa valeur dans la fiche ?", fieldName(key)) : tr("Supprimer « {0} » et ses valeurs dans les {1} fiches ?", fieldName(key), db.rows.length))}</p><button data-confirm-removal class="ndb-danger">${svg("trash")}${tr("Confirmer la suppression")}</button>`,
                editForm,
                (action) => {
                  if (!("confirmRemoval" in action)) return;
                  db.properties = db.properties.filter((x) => x !== source);
                  db.rows.forEach((r) => {
                    delete r[key];
                    if (r.cellStyles) delete r.cellStyles[key];
                  });
                  if (db.fieldColors) delete db.fieldColors[key];
                  if (db.cardFields)
                    db.cardFields = db.cardFields.filter((k) => k !== key);
                  if (db.hiddenColumns)
                    db.hiddenColumns = db.hiddenColumns.filter(
                      (k) => k !== key,
                    );
                  hidden.delete(key);
                  templates.removeField(key);
                  automations?.removeField?.(key);
                  const forget = () => {
                    rules.removeField(key);
                    conditional?.removeField(key);
                    if (db.groupBy === key) delete db.groupBy;
                    if (db.tableGroup === key) delete db.tableGroup;
                    if (db.calendarField === key) delete db.calendarField;
                    if (db.tableLayout) {
                      if (db.tableLayout.freezeThrough === key)
                        delete db.tableLayout.freezeThrough;
                      for (const name of ["wrap", "widths", "calculations"])
                        if (db.tableLayout[name])
                          delete db.tableLayout[name][key];
                      if (Array.isArray(db.tableLayout.order))
                        db.tableLayout.order = db.tableLayout.order.filter(
                          (id) => id !== key,
                        );
                    }
                    if (db.chartGroup === key) delete db.chartGroup;
                    if (db.cardFields)
                      db.cardFields = db.cardFields.filter((k) => k !== key);
                    if (db.hiddenColumns)
                      db.hiddenColumns = db.hiddenColumns.filter(
                        (k) => k !== key,
                      );
                  };
                  forget();
                  saved.eachOther(forget);
                  if (group === key) {
                    group = "status";
                    db.chartGroup = group;
                    drill = "";
                  }
                  update();
                },
              );
            }
          },
        );
        if (proposal.type === "formula")
          window.AtlasFormulas?.editor({
            db,
            proposal,
            host: pop.querySelector("[data-formula-host]"),
            fieldName,
            onChange: (formula, errorMessage) => {
              proposal.formula = formula;
              const error = pop.querySelector("[data-prop-error]");
              if (error) error.textContent = errorMessage || "";
            },
          });
        const input = pop.querySelector("[data-name]");
        if (input) {
          input.oninput = () => (proposal.name = input.value);
          input.onkeydown = (e) => {
            if (e.key === "Enter" && !e.isComposing) {
              e.preventDefault();
              apply();
            }
          };
          if (
            !current &&
            input.value === tr(kinds[proposal.type]) &&
            document.activeElement === input
          )
            input.select();
        }
      }
      if (launch.kind && !locked) changeType(launch.kind);
      else if (launch.types && !locked) typeMenu();
      else {
        editForm();
        if (launch.remove && source)
          pop.querySelector("[data-remove-property]")?.click();
      }
    }
    function actions(button, event) {
      rowMenu = find(button.dataset.handle);
      if (!rowMenu) return;
      popup(
        button,
        `<div class="ndb-caption">${esc(display(rowMenu.title) || tr("Sans titre"))}</div>
        <button data-open="${esc(rowMenu.id)}">${svg("page")}${tr("Ouvrir la fiche")}</button>
        <button data-open="${esc(rowMenu.id)}" data-full>${svg("expand")}${tr("Ouvrir en pleine page")}</button>
        ${opts.discuss ? `<button data-row-discussion="${esc(rowMenu.id)}">${svg("comments")}${tr("Commentaires")}${discussionCount(rowMenu) ? " · " + discussionCount(rowMenu) : ""}</button>` : ""}
        ${opts.recordLink ? `<button data-copy-link>${svg("link")}${tr("Copier le lien")}</button>` : ""}
        ${
          ro
            ? ""
            : `<div class="ndb-divider"></div>
        <button data-rename="${esc(rowMenu.id)}">${svg("edit")}${tr("Renommer")}</button>
        <button data-status-menu>${svg("board")}${tr("Changer le statut")}${svg("down")}</button>
        ${navItem("data-row-paint", "color", tr("Arrière-plan"), swatch(rowMenu.background))}
        <button data-duplicate>${svg("copy")}${tr("Dupliquer")}</button>
        ${schemaLocked ? "" : navItem("data-save-template", "templates", tr("Enregistrer comme modèle"))}
        ${
          schemaLocked
            ? ""
            : `<div class="ndb-divider"></div>
        <button data-archive-row>${svg("archive")}${tr("Archiver la fiche")}</button>
        <button class="ndb-danger" data-remove>${svg("trash")}${tr("Supprimer")}</button>`
        }`
        }`,
        true,
        event,
      );
    }
    async function copyLink(row) {
      const url = opts.recordLink?.(row.id);
      if (!url) return;
      try {
        await navigator.clipboard.writeText(url);
        if (!isOpen() || rowMenu !== row) return;
        pop.hidePopover();
        window.toast?.(tr("Lien copié"));
      } catch {
        if (!isOpen() || rowMenu !== row) return;
        pop.innerHTML = `<label class="ndb-link-copy">${tr("Copier le lien")}<input readonly value="${esc(url)}"></label>`;
        const input = pop.querySelector("input");
        input.focus();
        input.select();
      }
    }
    function nextCell(origin, key, reverse = false) {
      const current = origin.closest("td");
      if (!current) return null;
      let row = current.parentElement,
        index = current.cellIndex;
      const last = tableControls.keys().length;
      const tab = key === "Tab",
        step = reverse ? -1 : 1;
      if (tab) index += step;
      else if (key === "ArrowLeft") index--;
      else if (key === "ArrowRight") index++;
      else if (key === "Home") index = 0;
      else if (key === "End") index = last;
      let down = key === "ArrowDown" || (tab && index > last);
      if (down || key === "ArrowUp" || (tab && index < 0)) {
        if (tab) index = down ? 0 : last;
        const adjacent = () => {
          let tr = row;
          do {
            tr = down ? tr.nextElementSibling : tr.previousElementSibling;
          } while (tr && !tr.hasAttribute("data-row"));
          return tr;
        };
        let next = adjacent();
        if (!next && down && q(".ndb-load-next")) {
          q(".ndb-load-next").click();
          next = adjacent();
        }
        row = next;
      }
      return row?.cells[index]?.querySelector("button.ndb-cell");
    }
    function focusCell(button) {
      if (!button?.isConnected) return;
      button.focus({ preventScroll: true });
      button.scrollIntoView({ block: "nearest", inline: "nearest" });
      const table = button.closest("table.tc-frozen");
      const first =
        [...(table?.tHead.querySelectorAll("th.tc-pin") || [])].at(-1) ||
        table?.tHead.rows[0].cells[0];
      if (first && button.closest("td")?.cellIndex > first.cellIndex) {
        const left = button.getBoundingClientRect().left;
        const edge = first.getBoundingClientRect().right;
        if (left < edge) table.parentElement.scrollLeft -= edge - left + 4;
      }
    }
    el.onkeydown = (e) => {
      if (e.defaultPrevented || e.target.closest("input,select,textarea"))
        return;
      const row = e.target.closest("[data-row]");
      if (!row) return;
      const cellButton = e.target.closest("button.ndb-cell");
      if (
        cellButton &&
        row.matches("tr") &&
        !e.altKey &&
        !e.metaKey &&
        !e.ctrlKey &&
        !e.shiftKey &&
        [
          "ArrowUp",
          "ArrowDown",
          "ArrowLeft",
          "ArrowRight",
          "Home",
          "End",
        ].includes(e.key)
      ) {
        const next = nextCell(cellButton, e.key);
        if (next) {
          e.preventDefault();
          focusCell(next);
        }
        return;
      }
      if (e.key === "F2" && !ro) {
        e.preventDefault();
        edit(
          (row.matches("tr") && cellButton) ||
            row.querySelector("button.ndb-title"),
          find(row.dataset.row),
        );
      } else if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) {
        e.preventDefault();
        actions(row.querySelector("[data-handle]"));
      } else if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        el.openRow(row.dataset.row, { full: true });
      }
    };
    el.oncontextmenu = (e) => {
      const button = e.target
        .closest("[data-row]")
        ?.querySelector("[data-handle]");
      if (!button || e.target.closest("input,select,textarea")) return;
      e.preventDefault();
      actions(button, e);
    };
    el.onclick = (e) => {
      const b = e.target.closest("button");
      if (!b) {
        if (e.target.closest("input,textarea,select,label,summary,a,form"))
          return;
        const row = e.target.closest(".ndb-card,.ndb-list-row,tr[data-row]");
        const selection = window.getSelection?.();
        if (
          row &&
          (!row.matches("tr") || ro || e.target.closest(".ndb-table-title")) &&
          !(
            selection &&
            !selection.isCollapsed &&
            selection.containsNode(row, true)
          )
        ) {
          el.openRow(row.dataset.row, {
            full: e.ctrlKey || e.metaKey || !!db.fullPageRecords,
          });
        }
        return;
      }
      if (b.closest("dialog,.ap-picker")) return;
      if (e.detail && b === closingAnchor) {
        closingAnchor = null;
        if (pop.matches(":popover-open")) pop.hidePopover();
        return;
      }
      const d = b.dataset;
      if ("result" in d) {
        if (!schemaLocked) propMenu(b, field(d.result));
        else el.openRow(b.closest("[data-row]")?.dataset.row);
      } else if ("switch" in d) saved.openMenu(b);
      else if ("savedTab" in d) saved.switchTab(d.savedTab);
      else if ("foldKey" in d) {
        folded.has(d.foldKey)
          ? folded.delete(d.foldKey)
          : folded.add(d.foldKey);
        draw();
      } else if ("tools" in d || "quick" in d) tools(b, d.quick);
      else if ("group" in d) {
        popup(b, "", true);
        grouping();
      } else if ("clear" in d) {
        pop.hidePopover();
        search = drill = "";
        rules.clear();
        draw();
      } else if ("open" in d)
        el.openRow(d.open, {
          full: "full" in d || e.ctrlKey || e.metaKey || !!db.fullPageRecords,
        });
      else if ("rowDiscussion" in d) openDiscussion(find(d.rowDiscussion));
      else if ("copyLink" in d && rowMenu) copyLink(rowMenu);
      else if ("handle" in d) actions(b);
      else if ("drill" in d) {
        drill = drill === d.drill ? "" : d.drill;
        draw();
      } else if (!ro) {
        if ("archiveRow" in d && !schemaLocked && db.rows.includes(rowMenu)) {
          closeMenu();
          rowMenu.atlasArchived = true;
          notify();
          draw();
          window.toast?.(tr("Fiche archivée"));
          return;
        }
        if ("recordTemplates" in d) return templates.menu(b);
        if ("saveTemplate" in d && !schemaLocked && rowMenu) {
          const from = anchor;
          return templates.saveFrom(from, rowMenu, () => actions(from));
        }
        if ("add" in d) {
          const col = b.closest("[data-drop]");
          if (col && folded.has(col.dataset.drop)) {
            folded.delete(col.dataset.drop);
            draw();
          }
          add(
            "",
            "newRecord" in d || (db.view === "table" && !!col),
            "",
            col?.dataset.drop ?? null,
          );
        } else if ("rename" in d) {
          if (isOpen()) pop.hidePopover();
          const item = find(d.rename);
          const title =
            (item && rowControl(item, "edit", "title")) ||
            (item && rowControl(item, "open", d.rename));
          if (title) edit(title, item);
        } else if ("rowPaint" in d && rowMenu) {
          const goBack = () => actions(anchor);
          paintMenu(
            back(tr("Arrière-plan de la fiche")) +
              colorChoices("row-color", rowMenu.background),
            goBack,
            (d) => {
              if (!d.rowColor) return;
              closeMenu();
              if (d.rowColor === "default") delete rowMenu.background;
              else rowMenu.background = knownColor(d.rowColor);
              notify();
              draw();
            },
          );
        } else if ("statusMenu" in d && rowMenu) {
          menuBack = () => actions(anchor);
          const active = value(rowMenu, "status");
          pop.innerHTML =
            `<button data-back>${svg("back")}${tr("Statut")}</button><div class="ndb-divider"></div>` +
            statuses
              .map(
                (s) =>
                  `<button data-next-status="${esc(s)}" aria-pressed="${active === s}">${chip(s, "status")}${active === s ? svg("check") : ""}</button>`,
              )
              .join("");
          positionMenu();
          pop
            .querySelector('button[aria-pressed="true"]')
            ?.focus({ preventScroll: true });
        } else if ("back" in d && rowMenu) actions(anchor);
        else if ("nextStatus" in d && rowMenu && db.rows.includes(rowMenu)) {
          pop.hidePopover();
          if (value(rowMenu, "status") === d.nextStatus) return;
          rowMenu.status = d.nextStatus;
          notify();
          draw();
          rowControl(rowMenu, "handle", String(rowMenu.id))?.focus({
            preventScroll: true,
          });
        } else if ("edit" in d)
          edit(b, find(b.closest("[data-row]").dataset.row));
        else if ("property" in d || "newProperty" in d)
          propMenu(b, d.property ? field(d.property) : null);
        else if ("remove" in d) {
          pop.hidePopover();
          remove(rowMenu);
        } else if ("duplicate" in d) {
          pop.hidePopover();
          const copy = {
            ...structuredClone(rowMenu),
            id: uid(),
            title: tr(
              "{0} (copie)",
              display(rowMenu.title) || tr("Sans titre"),
            ),
          };
          const sourceField =
            opts.imported && db.properties.find((p) => p.name === "url");
          if (sourceField) delete copy[sourceField.id];
          delete copy.comments;
          if (schemaLocked) delete copy.cellStyles;
          db.rows.splice(db.rows.indexOf(rowMenu) + 1, 0, copy);
          notify();
          draw();
          el.openRow(copy.id);
        }
      }
    };
    pop.oninput = (e) => {
      if (!e.target.hasAttribute("data-db-search")) return;
      search = e.target.value;
      tableLimit = 45;
      cancelAnimationFrame(searchFrame);
      searchFrame = requestAnimationFrame(draw);
    };
    function drop(id, hit) {
      if (ro || !hit || !content.contains(hit)) return;
      const target = hit.closest("[data-row]"),
        col = hit.closest("[data-drop]");
      const row = find(id);
      if (!row || (!target && !col) || id === target?.dataset.row) return;
      const batch = selection.selectedRows();
      const moving = batch.includes(row) ? batch : [row];
      if (target && moving.includes(find(target.dataset.row))) return;
      const moved = new Set(moving);
      const rest = db.rows.filter((r) => !moved.has(r));
      const index = target
        ? rest.indexOf(find(target.dataset.row))
        : rest.length;
      if (index < 0) return;
      if (col)
        for (const item of moving)
          setGroup(item, groupingKey(), col.dataset.drop);
      // Content editors share the source rows, with a private view configuration.
      // Keep that array reference, even for a move involving every filtered row.
      const order = [...rest.slice(0, index), ...moving, ...rest.slice(index)];
      for (let i = 0; i < order.length; i++) db.rows[i] = order[i];
      rules.clearSorts();
      notify();
      draw();
    }
    function drag(button) {
      let ghost, frame, x, y;
      const id = button.dataset.handle;
      function move() {
        ghost.style.left = x + 10 + "px";
        ghost.style.top = y + 8 + "px";
        const pane = q(".ndb-board,.ndb-table-scroll");
        if (pane) {
          const box = pane.getBoundingClientRect();
          pane.scrollLeft +=
            x < box.left + 35 ? -8 : x > box.right - 35 ? 8 : 0;
        }
        const main = el.closest("main");
        if (main) main.scrollTop += y < 90 ? -9 : y > innerHeight - 100 ? 9 : 0;
        frame = requestAnimationFrame(move);
      }
      button.onpointerdown = (e) => {
        if (e.button !== 0 || ghost) return;
        e.preventDefault();
        button.setPointerCapture(e.pointerId);
        x = e.clientX;
        y = e.clientY;
      };
      button.onpointermove = (e) => {
        if (!button.hasPointerCapture(e.pointerId)) return;
        if (!ghost && Math.hypot(x - e.clientX, y - e.clientY) < 5) return;
        x = e.clientX;
        y = e.clientY;
        if (ghost) return;
        cancelDrag?.();
        cancelDrag = () => {
          cancelAnimationFrame(frame);
          ghost?.remove();
          ghost = null;
          cancelDrag = null;
          el.classList.remove("ndb-is-moving");
        };
        ghost = document.createElement("div");
        ghost.className = "ndb-drag-ghost";
        const batch = selection.selectedRows();
        ghost.textContent =
          batch.length > 1 && batch.includes(find(id))
            ? tr("{0} fiches", batch.length)
            : display(find(id)?.title) || tr("Sans titre");
        document.body.append(ghost);
        el.classList.add("ndb-is-moving");
        move();
      };
      button.onpointerup =
        button.onpointercancel =
        button.onlostpointercapture =
          (e) => {
            if (!ghost) return;
            cancelDrag?.();
            button.onclick = (event) => event.stopPropagation();
            setTimeout(() => {
              button.onclick = null;
            }, 0);
            if (e.type === "pointerup")
              drop(id, document.elementFromPoint(e.clientX, e.clientY));
          };
    }
    content.ondragstart = (e) => {
      const card = e.target.closest(".ndb-card");
      if (!card || ro || !card.draggable) return;
      e.dataTransfer.setData("text/plain", card.dataset.row);
      e.dataTransfer.effectAllowed = "move";
    };
    content.ondragover = (e) => {
      const col = e.target.closest("[data-drop],.ndb-gallery-card");
      if (!ro && col) {
        e.preventDefault();
        col.classList.add("drag-over");
      }
    };
    content.ondragleave = (e) =>
      e.target
        .closest("[data-drop],.ndb-gallery-card")
        ?.classList.remove("drag-over");
    content.ondrop = (e) => {
      if (ro) return;
      e.preventDefault();
      e.target
        .closest("[data-drop],.ndb-gallery-card")
        ?.classList.remove("drag-over");
      drop(e.dataTransfer.getData("text/plain"), e.target);
    };
    const context = {
      el,
      db,
      isLocal: () => saved?.isLocal(),
      sourceDatabase,
      createRow,
      handle,
      rename,
      cell,
      bodyText,
      metaCells,
      commentBadge,
      rowClass,
      tone,
      openRow: (id) => el.openRow(id),
      addDated: (key, iso) => add("", true, "", null, undefined, { key, iso }),
      addTemplate: (values) => add("", true, "", null, values),
      toast: window.toast,
      opts,
      views,
      uid,
      hidden,
      columns,
      field,
      fieldType,
      fieldName,
      value,
      display,
      esc,
      svg,
      typeIcon,
      tr,
      locale,
      yes,
      filled,
      splitValues,
      optionLabel,
      notify,
      draw,
      popup,
      paintMenu,
      closeMenu,
      navItem,
      back,
      divider,
      iconButton,
      chooser,
      pop,
      q,
      propMenu,
      columnClass,
      ro,
      schemaLocked,
      refreshLayout,
      visible,
    };
    grid = window.AtlasCellTools?.create({
      ...context,
      colorChoices,
      knownColor,
      nextCell,
      focusCell,
      clearRows: () => selection?.clear(),
      moveColumns: (keys, step) => tableControls.shiftMany(keys, step),
    });
    selection = window.AtlasSelection.create({
      ...context,
      formatRows: grid ? (rows) => grid.selectRows(rows) : null,
      onSelect: () => grid?.clear(),
    });
    saved = window.AtlasViews.create({
      ...context,
      visibleKeys: () => tableControls.keys(),
    });
    refreshLayout();
    rules = window.AtlasQueryRules.create(context);
    conditional = window.AtlasConditionalColor?.create({
      ...context,
      palette,
      swatch,
      rules,
    });
    automations = window.AtlasAutomations?.create(context);
    calendar = window.AtlasCalendar.create(context);
    gallery = window.AtlasGallery.create(context);
    templates = window.AtlasTemplates.create(context);
    tableControls = window.AtlasTableControls.create({
      ...context,
      custom: property,
      types: kinds,
      selectColumn: grid ? (k, options) => grid.selectColumn(k, options) : null,
      markedColumns: () => grid?.markedColumns() || [],
      duplicate: (key) => {
        if (schemaLocked || key === "title") return;
        const id = crypto.randomUUID();
        const raw = property(key);
        const base = fieldName(key).slice(0, 98);
        let name = tr("{0} (copie)", base),
          i = 2;
        const names = new Set(
          columns().map((k) => fieldName(k).toLocaleLowerCase(locale)),
        );
        while (names.has(name.toLocaleLowerCase(locale)))
          name = tr("{0} (copie)", base) + " " + i++;
        const p = { id, name, type: fieldType(key) };
        if (listType(p.type)) p.options = structuredClone(fieldOptions(key));
        if (p.type === "formula") p.formula = structuredClone(raw.formula);
        db.properties.push(p);
        if (fieldColor(key) !== "default")
          (db.fieldColors ??= {})[id] = fieldColor(key);
        for (const row of db.rows) {
          if (p.type !== "formula" && Object.hasOwn(row, key))
            row[id] = structuredClone(row[key]);
          if (row.cellStyles?.[key])
            row.cellStyles[id] = structuredClone(row.cellStyles[key]);
        }
        tableControls.insert(id, key, false);
        notify();
        draw();
      },
      renameProperty: (key, name) => {
        if (schemaLocked || !property(key)) return;
        if (name === fieldName(key)) {
          closeMenu();
          return "";
        }
        if (!name || name.length > 120 || /[\u0000-\u001f<>]/.test(name))
          return tr(
            "Choisissez un nom de 120 caractères maximum sans chevrons.",
          );
        if (
          ["title", ...columns()].some(
            (k) =>
              k !== key &&
              fieldName(k).toLocaleLowerCase(locale) ===
                name.toLocaleLowerCase(locale),
          )
        )
          return tr("Une propriété porte déjà ce nom.");
        window.AtlasFormulas?.rename(db, property(key).name, name);
        property(key).name = name;
        fieldCache.clear();
        closeMenu();
        notify();
        draw();
        return "";
      },
      canGroup: (k) => actionableGroups().includes(k),
      isGrouped: (k) => groupingKey() === k,
      groupBy: (k) => {
        if (groupingKey() === k) delete db.tableGroup;
        else if (actionableGroups().includes(k)) db.tableGroup = k;
        folded.clear();
        tableLimit = 45;
        if (!saved.isLocal()) notify();
        draw();
      },
      getSort: (k) => rules.getSort(k),
      sortBy: (k, desc) => {
        rules.sortBy(k, desc);
        closeMenu();
        draw();
      },
      filterBy: (k, button) => {
        const main = q("[data-tools]");
        popup(main, "", true);
        rules.filterMenu(() => tools(main), k);
      },
      addProperty: (button) => propMenu(button),
    });
    draw();
    if (opts.openRow != null) el.openRow(opts.openRow);
  };
})();
