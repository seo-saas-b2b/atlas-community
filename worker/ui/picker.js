// Shared by the database grid, board, list and record sheet.
(() => {
  "use strict";
  const tr =
    window.AtlasI18n?.t ||
    ((s, ...v) => s.replace(/\{(\d+)\}/g, (_, n) => v[n]));
  const locale = window.AtlasI18n?.locale || "fr-FR";
  const optionLabel = (field, name) =>
    typeof field.label === "function" ? (field.label(name) ?? name) : name;
  let active;
  const colors = {
    default: tr("Par défaut"),
    gray: tr("Gris"),
    brown: tr("Marron"),
    orange: tr("Orange"),
    yellow: tr("Jaune"),
    green: tr("Vert"),
    blue: tr("Bleu"),
    purple: tr("Violet"),
    pink: tr("Rose"),
    red: tr("Rouge"),
  };
  const paths = {
    back: "M14 5l-7 7 7 7",
    next: "M10 5l7 7-7 7",
    up: "M12 20V4m-7 7 7-7 7 7",
    down: "M12 4v16m-7-7 7 7 7-7",
    close: "M6 6l12 12M6 18 18 6",
    check: "m5 12 4 4 10-10",
    more: "M5 12h.01M12 12h.01M19 12h.01",
    search: "M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0M15 15l5 5",
    add: "M5 12h14M12 5v14",
    time: "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M12 6v6l4 2",
    range: "M4 5h16v15H4zM8 3v4M16 3v4M4 10h16M8 15h8",
    trash: "M4 6h16M7 6l1 14h8l1-14M10 3h4M10 10l.5 6M14 10l-.5 6",
  };
  const svg = (name, size = 16) =>
    `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${name === "more" ? 3.6 : 1.75}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const esc = (value) =>
    String(value ?? "").replace(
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
  const fold = (value) =>
    String(value ?? "")
      .toLocaleLowerCase(locale)
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .trim();
  const colorList = [
    "blue",
    "green",
    "orange",
    "purple",
    "pink",
    "yellow",
    "red",
    "brown",
    "gray",
  ];
  function colorFor(name, color) {
    if (color === "grey") return "gray";
    if (typeof color === "string" && Object.hasOwn(colors, color)) return color;
    const known = {
      "a faire": "gray",
      "sans statut": "gray",
      "non definie": "gray",
      "en cours": "blue",
      "en revue": "yellow",
      termine: "green",
      haute: "red",
      moyenne: "yellow",
      basse: "blue",
    };
    const key = fold(name);
    if (Object.hasOwn(known, key)) return known[key];
    let hash = 0;
    for (const c of key) hash = (Math.imul(hash, 31) + c.codePointAt(0)) >>> 0;
    return colorList[hash % colorList.length];
  }
  function tag(name, color, kind) {
    if (name == null || name === "") return "";
    const status = kind === "status";
    return `<span class="ap-tag${status ? " ap-tag-status" : ""}" data-color="${colorFor(name, color)}" title="${esc(name)}">${status ? "<i></i>" : ""}<span>${esc(name)}</span></span>`;
  }
  function person(name) {
    if (!name) return "";
    const initials = String(name)
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => Array.from(p)[0])
      .join("")
      .toUpperCase();
    return `<span class="ap-person" title="${esc(name)}"><i data-color="${colorFor(name)}">${esc(initials)}</i><span>${esc(name)}</span></span>`;
  }
  const optionName = (o) => String(o?.name ?? o ?? "");
  const findOption = (field, n) =>
    Array.isArray(field.options)
      ? field.options.find((o) => optionName(o) === n)
      : null;
  function multiValue(field, value) {
    let source = value;
    if (typeof source === "string") {
      if (source.startsWith("["))
        try {
          source = JSON.parse(source);
        } catch {}
      if (typeof source === "string")
        source = findOption(field, source) ? [source] : source.split(/[,;]\s*/);
    }
    return [
      ...new Set(
        (Array.isArray(source) ? source : [])
          .map((x) => optionName(x).trim())
          .filter(Boolean),
      ),
    ];
  }

  // Dates are calendar values, not UTC timestamps. Using local midday avoids DST shifts.
  const pad = (n) => String(n).padStart(2, "0");
  const makeDay = (year, month, day) => {
    const date = new Date(2000, 0, 1, 12);
    date.setFullYear(year, month, day);
    return date;
  };
  const iso = (d) =>
    [
      String(d.getFullYear()).padStart(4, "0"),
      pad(d.getMonth() + 1),
      pad(d.getDate()),
    ].join("-");
  const civilDate = (d) =>
    [pad(d.getDate()), pad(d.getMonth() + 1), d.getFullYear()].join("/");
  const shift = (d, n) =>
    makeDay(d.getFullYear(), d.getMonth(), d.getDate() + n);
  function parseDay(text) {
    const value = fold(text),
      now = new Date();
    if (["demain", "tomorrow", "manana"].includes(value)) return shift(now, 1);
    if (["aujourd'hui", "aujourd’hui", "today", "hoy"].includes(value))
      return shift(now, 0);
    const ymd = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(value);
    const dmy = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{2}|\d{4}))?$/.exec(value);
    if (!ymd && !dmy) return;
    const y = +(ymd?.[1] ?? dmy[3] ?? now.getFullYear()),
      year = dmy?.[3]?.length === 2 ? 2000 + y : y;
    const m = +(ymd || dmy)[2] - 1,
      day = +(ymd?.[3] ?? dmy[1]);
    const d = makeDay(year, m, day);
    if (
      year >= 1000 &&
      year <= 9999 &&
      d.getDate() === day &&
      d.getMonth() === m &&
      d.getFullYear() === year
    )
      return d;
  }
  function parseTime(value) {
    const m = /^([01]?\d|2[0-3])(?:(?:[:h]?)([0-5]\d))?$/.exec(value.trim());
    return m ? pad(m[1]) + ":" + (m[2] || "00") : "";
  }
  function dateParts(value) {
    return String(value || "")
      .split(/\/(?=\d{4}-\d\d-\d\d)/)
      .slice(0, 2)
      .map((v) => {
        const [raw, clock] = v.split(/[T ]/);
        const day = parseDay(raw);
        return day && { day, time: parseTime((clock || "").slice(0, 5)) };
      })
      .filter(Boolean);
  }
  const shortDay = new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
  const longDay = new Intl.DateTimeFormat(locale, {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const monthLabel = new Intl.DateTimeFormat(locale, {
    month: "long",
    year: "numeric",
  });
  // 1 January 2024 was a Monday. Keep Monday first for all supported locales.
  const weekday = new Intl.DateTimeFormat(locale, { weekday: "short" });
  const weekdays = Array.from({ length: 7 }, (_, i) => {
    const text = weekday.format(makeDay(2024, 0, i + 1)).slice(0, 2);
    return text[0].toLocaleUpperCase(locale) + text.slice(1);
  });
  function display(field, value) {
    const kind = field.type;
    if (kind === "checkbox") {
      const checked = [true, 1, "1", "true", "yes", "Oui", "__YES__"].includes(
        value,
      );
      return `<span class="ap-check" role="img" aria-label="${checked ? tr("Coché") : tr("Non coché")}" data-checked="${checked}">${checked ? svg("check", 15) : ""}</span>`;
    }
    if (value == null || value === "") return "";
    if (kind === "person") return person(value);
    if (kind === "date" || kind === "datetime") {
      const parts = dateParts(value);
      if (!parts.length) return esc(value);
      return `<span class="ap-date">${parts
        .map(({ day, time }, i) => {
          const date =
            i && iso(day) === iso(parts[0].day) && time
              ? ""
              : shortDay.format(day);
          return date + (time ? (date ? " · " : "") + time : "");
        })
        .join(" → ")}</span>`;
    }
    if (kind === "select" || kind === "status" || kind === "multi_select") {
      const render = (n) =>
        tag(
          optionLabel(field, n),
          colorFor(n, findOption(field, n)?.color),
          kind,
        );
      if (kind !== "multi_select") return render(String(value));
      const names = multiValue(field, value);
      return names.length
        ? `<span class="ap-tags">${names.map(render).join("")}</span>`
        : "";
    }
    return esc(value);
  }
  function button(action, label, icon, cls = "ap-icon") {
    return `<button type="button" class="${cls}" data-ap="${action}" title="${esc(label)}" aria-label="${esc(label)}">${svg(icon)}</button>`;
  }
  const isComplete = (name) =>
    /^(?:terminé|done|completed?|archived|published)$/i.test(name);
  function isDone(db, name) {
    return (
      db.fieldOptions?.status?.find((o) => o.name === name)?.done ??
      isComplete(name)
    );
  }
  function open(config) {
    const { anchor, field, onChange, onOptions, onBack, onClose } = config;
    const parent = anchor.closest("[popover]"),
      sheet = anchor.closest("dialog");
    if (active?.anchor === anchor) {
      active.finish("toggle");
      return () => {};
    }
    active?.finish("replace");
    if (!anchor.isConnected) return () => {};
    const host = parent || sheet || document.body;
    const view = document.createElement("section");
    const isDate = ["date", "datetime"].includes(field.type);
    const isMobile = () =>
      window.matchMedia?.("(pointer:coarse)")?.matches || innerWidth < 600;
    const canType = () => config.autoFocus ?? !isMobile();
    const label = field.name || tr("Propriété");
    view.className = "ap-picker" + (isDate ? " ap-calendar" : "");
    view.tabIndex = -1;
    view.setAttribute("role", "dialog");
    view.setAttribute("aria-label", label);
    view.setAttribute("popover", "manual");
    host.append(view);
    const controls = new AbortController();
    const { signal } = controls;
    const on = (el, n, fn, opts = {}) =>
      el?.addEventListener(n, fn, { ...opts, signal });
    const q = (s) => view.querySelector(s);
    const focus = (e) => e?.focus({ preventScroll: true });
    const oldExpanded = anchor.getAttribute("aria-expanded");
    anchor.setAttribute("aria-expanded", "true");
    let changed = false,
      current = config.value,
      nestedBack,
      commitInput,
      repositionId;
    let selectAction, keyAction;
    const resize = window.ResizeObserver
      ? new ResizeObserver(schedulePosition)
      : null;
    const mutation = window.MutationObserver
      ? new MutationObserver(() => {
          if (!view.isConnected || !anchor.isConnected) finish("detached");
        })
      : null;
    active = { anchor, finish };
    function finish(reason = "close") {
      if (signal.aborted) return;
      if (reason === "outside" || reason === "replace") commitInput?.();
      controls.abort();
      resize?.disconnect();
      mutation?.disconnect();
      if (repositionId) cancelAnimationFrame(repositionId);
      if (active?.anchor === anchor) active = null;
      if (view.isConnected) {
        if (view.hidePopover)
          try {
            view.hidePopover();
          } catch {}
        view.remove();
      }
      if (oldExpanded === null) anchor.removeAttribute("aria-expanded");
      else anchor.setAttribute("aria-expanded", oldExpanded);
      if (!["replace", "outside", "detached", "tab"].includes(reason))
        focus(anchor);
      onClose?.({ changed, reason });
    }
    function publish(value) {
      if (JSON.stringify(current) === JSON.stringify(value)) return;
      current = value;
      changed = true;
      onChange?.(value);
    }
    function back() {
      if (nestedBack) {
        nestedBack();
        return;
      }
      finish("back");
      onBack?.();
    }
    function titleBar(name, showBack = !!onBack, done = false) {
      return `<div class="ap-bar">${showBack ? button("back", tr("Retour"), "back") : ""}<strong>${esc(name)}</strong>${done ? `<button type="button" class="ap-done" data-ap="done">${esc(tr("Terminé"))}</button>` : button("close", tr("Fermer"), "close")}</div>`;
    }
    function position() {
      if (signal.aborted) return;
      if (!anchor.isConnected) return finish("detached");
      const b = anchor.getBoundingClientRect(),
        viewport = window.visualViewport;
      const left = viewport?.offsetLeft || 0,
        top = viewport?.offsetTop || 0;
      const width = viewport?.width || innerWidth,
        height = viewport?.height || innerHeight;
      const gap = 8;
      view.style.maxWidth = Math.max(0, width - 2 * gap) + "px";
      view.style.maxHeight = Math.max(0, height - 2 * gap) + "px";
      const w = view.offsetWidth,
        h = view.offsetHeight;
      const x = width < 480 ? (width - w) / 2 + left : b.left;
      const bottom = b.bottom + 4;
      const y =
        bottom + h <= top + height - gap
          ? bottom
          : b.top - h - 4 >= top + gap
            ? b.top - h - 4
            : Math.min(bottom, top + height - gap - h);
      view.style.left =
        Math.max(left + gap, Math.min(x, left + width - w - gap)) + "px";
      view.style.top =
        Math.max(top + gap, Math.min(y, top + height - h - gap)) + "px";
    }
    function schedulePosition() {
      if (repositionId || signal.aborted) return;
      repositionId = requestAnimationFrame(() => {
        repositionId = 0;
        position();
      });
    }
    function cancel(event) {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation();
      if (nestedBack) nestedBack();
      else if (onBack) back();
      else finish("escape");
    }
    on(
      document,
      "keydown",
      (event) => {
        if (event.isComposing) return;
        if (event.key === "Escape") cancel(event);
      },
      { capture: true },
    );
    on(sheet, "cancel", cancel, { capture: true });
    on(view, "keydown", (event) => {
      event.stopPropagation();
      if (event.isComposing) return;
      if (event.key === "Tab") {
        const list = [
          ...view.querySelectorAll(
            "input:not(:disabled),button:not(:disabled):not([tabindex='-1'])",
          ),
        ];
        if (!list.length) return;
        if (event.shiftKey && event.target === list[0]) {
          event.preventDefault();
          focus(list.at(-1));
        } else if (!event.shiftKey && event.target === list.at(-1)) {
          event.preventDefault();
          focus(list[0]);
        }
        return;
      }
      keyAction?.(event);
    });
    on(view, "click", (event) => {
      event.stopPropagation();
      const b = event.target.closest("[data-ap]");
      if (!b || b.disabled) return;
      const action = b.dataset.ap;
      if (action === "back") return back();
      if (action === "close" || action === "done") {
        if (commitInput && !commitInput()) return;
        finish("done");
        return;
      }
      selectAction?.(action, b);
    });
    on(view, "pointerdown", (e) => e.stopPropagation());
    on(
      document,
      "pointerdown",
      (event) => {
        if (!view.contains(event.target) && !anchor.contains(event.target))
          finish("outside");
      },
      { capture: true },
    );
    on(
      document,
      "focusin",
      (event) => {
        if (!view.contains(event.target) && !anchor.contains(event.target))
          finish("outside");
      },
      { capture: true },
    );
    on(parent, "beforetoggle", (e) => {
      if (e.target === parent && e.newState === "closed") finish("detached");
    });
    on(sheet, "close", () => finish("detached"));
    on(window, "resize", schedulePosition);
    on(window.visualViewport, "resize", schedulePosition);
    on(window.visualViewport, "scroll", schedulePosition);
    on(
      document,
      "scroll",
      (e) => {
        if (!view.contains(e.target)) schedulePosition();
      },
      { capture: true, passive: true },
    );
    if (view.showPopover) view.showPopover();
    if (isDate) calendar();
    else optionsView();
    if (signal.aborted) return () => {};
    position();
    resize?.observe(view);
    mutation?.observe(document.body, { subtree: true, childList: true });
    if (!view.contains(document.activeElement)) focus(view);
    return () => finish("close");

    function optionsView() {
      const kind = field.type,
        multi = kind === "multi_select",
        people = kind === "person";
      const manage = !!field.manageOnly,
        editable = !!onOptions && !people;
      const required =
        field.required ?? ["priority", "status"].includes(field.id);
      const fullEdit = editable && !field.colorOnly;
      let selected = multi
        ? multiValue(field, current)
        : current == null || current === ""
          ? []
          : [String(current)];
      const list = [],
        known = new Set();
      function add(item) {
        const name = optionName(item);
        if (!name || known.has(name)) return;
        known.add(name);
        list.push({
          ...((typeof item === "object" && item) || {}),
          name,
          color: colorFor(name, item?.color),
        });
      }
      for (const item of config.options || field.options || []) add(item);
      if (people)
        for (const m of config.members || [])
          add(
            typeof m === "string"
              ? m
              : { name: m?.name || m?.email || "", email: m?.email },
          );
      for (const value of selected) add(value);
      const badge = (opt) =>
        people
          ? person(opt.name)
          : tag(optionLabel(field, opt.name), opt.color, kind);
      const format = (name) =>
        badge(list.find((o) => o.name === name) || { name });
      const meta = () => {
        changed = true;
        return list.map((o) => ({ ...o }));
      };
      let query = "",
        index = -1,
        rows = [],
        initial = true;
      function choose(name) {
        if (!multi) {
          publish(name);
          finish("selected");
          return;
        }
        selected = selected.includes(name)
          ? selected.filter((s) => s !== name)
          : [...selected, name];
        publish(selected.slice());
        query = "";
        q(".ap-search").value = "";
        renderSelection();
        renderChoices();
        if (canType()) focus(q(".ap-search"));
      }
      // Only localise the presentation. Keep canonical names for selection, ordering and editing.
      const optionText = (name) => (people ? name : optionLabel(field, name));
      const isEqual = (name, key) =>
        fold(name) === key || fold(optionText(name)) === key;
      function create() {
        const name = query.trim();
        if (!fullEdit || !name || name.length > 100) return;
        const existing = list.find((o) => isEqual(o.name, fold(name)));
        if (existing)
          return manage ? editOption(existing) : choose(existing.name);
        add({ name, color: colorList[list.length % colorList.length] });
        onOptions(meta());
        if (manage) {
          query = "";
          editOption(list.at(-1));
        } else choose(name);
      }
      function renderSelection() {
        const target = q(".ap-current");
        target.hidden = !selected.length || manage;
        target.innerHTML = selected
          .map(
            (name, i) =>
              `<span class="ap-token">${format(name)}${multi || !required ? button("unpick-" + i, tr("Retirer {0}", optionText(name)), "close", "ap-remove") : ""}</span>`,
          )
          .join("");
      }
      function mark(n, scroll = true) {
        const input = q(".ap-search");
        if (!rows.length) {
          input.removeAttribute("aria-activedescendant");
          return;
        }
        rows[index]?.classList.remove("ap-active");
        index = (n + rows.length) % rows.length;
        const sel = rows[index];
        sel.classList.add("ap-active");
        input.setAttribute("aria-activedescendant", sel.id);
        if (scroll) sel.scrollIntoView?.({ block: "nearest" });
      }
      function renderChoices() {
        const target = q(".ap-choices"),
          input = q(".ap-search"),
          needle = fold(query);
        const exact = list.findIndex((o) => isEqual(o.name, needle));
        const was = target.scrollTop;
        let html = "";
        const allowAdd =
          fullEdit && needle && exact < 0 && query.trim().length <= 100;
        for (const [i, opt] of list.entries()) {
          const matched =
            !needle ||
            fold(opt.name).includes(needle) ||
            fold(optionText(opt.name)).includes(needle) ||
            (people && fold(opt.email).includes(needle));
          if (!matched) continue;
          const checked = !manage && selected.includes(opt.name);
          html += `<div class="ap-row" role="presentation">
            <button type="button" class="ap-choice" role="option" aria-selected="${checked}" id="ap-option-${i}" data-ap="${manage ? "edit" : "pick"}-${i}">${badge(opt)}${checked ? svg("check") : manage ? svg("next") : ""}</button>
            ${editable && !manage ? button("edit-" + i, tr("Modifier {0}", optionText(opt.name)), "more", "ap-icon ap-more") : ""}
          </div>`;
        }
        if (allowAdd)
          html += `<div class="ap-row"><button type="button" id="ap-create" class="ap-choice ap-create" role="option" aria-selected="false" data-ap="create">${svg("add")}<span>${esc(tr("Créer"))}</span>${tag(query.trim(), colorList[list.length % colorList.length], kind)}</button></div>`;
        target.innerHTML =
          html ||
          `<div class="ap-empty">${needle ? tr("Aucun résultat") : fullEdit ? tr("Saisissez un nom pour créer une option.") : tr("Aucune option")}</div>`;
        rows = [...target.querySelectorAll(".ap-choice")];
        index = -1;
        if (!needle) target.scrollTop = was;
        const exactIndex = rows.findIndex((o) => o.id === "ap-option-" + exact);
        const selectedIndex = rows.findIndex(
          (o) => o.getAttribute("aria-selected") === "true",
        );
        mark(
          exactIndex >= 0
            ? exactIndex
            : initial && selectedIndex >= 0
              ? selectedIndex
              : 0,
          initial && selectedIndex > 0,
        );
        initial = false;
        input.setAttribute("aria-expanded", "true");
        position();
      }
      function main(focusName) {
        nestedBack = null;
        view.innerHTML =
          titleBar(label, !!onBack, multi || manage) +
          `<div class="ap-current"></div><label class="ap-query">${svg("search", 16)}
            <input autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" class="ap-search" type="text" role="combobox" aria-controls="ap-options" aria-autocomplete="list" aria-label="${esc(tr("Rechercher une option"))}" placeholder="${fullEdit ? tr("Rechercher ou créer…") : people ? tr("Rechercher un membre…") : tr("Rechercher…")}" maxlength="100">
          </label>
          <div class="ap-choices" id="ap-options" role="listbox" aria-label="${esc(label)}" aria-multiselectable="${multi}"></div>`;
        const input = q(".ap-search");
        input.value = query;
        input.oninput = () => {
          query = input.value;
          renderChoices();
        };
        q(".ap-choices").onpointermove = (e) => {
          if (e.pointerType === "touch") return;
          const n = rows.indexOf(e.target.closest(".ap-choice"));
          if (n >= 0 && n !== index) mark(n, false);
        };
        renderSelection();
        renderChoices();
        selectAction = (action) => {
          if (action === "create") return create();
          const [mode, id] = action.split("-");
          if (mode === "unpick") return choose(multi ? selected[+id] : "");
          const option = list[+id];
          if (!option) return;
          if (mode === "edit" && editable) editOption(option);
          else if (mode === "pick") choose(option.name);
        };
        keyAction = (e) => {
          const inputActive = e.target === input;
          const item = e.target.closest(".ap-choice");
          if (!inputActive && !item && e.target !== view) return;
          if (
            ["ArrowDown", "ArrowUp"].includes(e.key) ||
            (!inputActive && ["Home", "End"].includes(e.key))
          ) {
            e.preventDefault();
            mark(
              e.key === "Home"
                ? 0
                : e.key === "End"
                  ? rows.length - 1
                  : index + (e.key === "ArrowUp" ? -1 : 1),
            );
            if (!inputActive) focus(rows[index]);
          } else if (e.key === "Enter" && !item) {
            e.preventDefault();
            rows[index]?.click();
          } else if (
            e.key === "Backspace" &&
            inputActive &&
            !query &&
            multi &&
            selected.length &&
            !manage
          ) {
            e.preventDefault();
            choose(selected.at(-1));
          } else if (
            e.key === "ArrowRight" &&
            editable &&
            !inputActive &&
            !manage
          ) {
            e.preventDefault();
            rows[index]?.parentElement.querySelector(".ap-more")?.click();
          }
        };
        if (focusName) {
          const n = rows.findIndex(
            (el) =>
              el.id ===
              "ap-option-" + list.findIndex((o) => o.name === focusName),
          );
          if (n >= 0) {
            mark(n);
            focus(rows[n]);
            return;
          }
        }
        focus(canType() ? input : view);
      }
      function editOption(opt) {
        if (!editable) return;
        const old = opt.name,
          shown = optionText(old);
        const pos = list.indexOf(opt),
          workflow = field.id === "status" && kind === "status";
        const move = (dir, label, disabled) =>
          `<button type="button" class="ap-icon" aria-label="${label}" title="${label}" data-ap="${dir}" ${disabled ? "disabled" : ""}>${svg(dir)}</button>`;
        const ordering = fullEdit
          ? `<div class="ap-order"><span>${esc(tr("Position {0} sur {1}", pos + 1, list.length))}</span>${move("up", tr("Monter"), pos === 0)}${move("down", tr("Descendre"), pos === list.length - 1)}</div>`
          : "";
        const completed = workflow
          ? `<button type="button" class="ap-completed" role="switch" aria-checked="${opt.done ?? isComplete(old)}" data-ap="complete"><span>${esc(tr("Tâche terminée"))}</span><i></i></button>`
          : "";
        nestedBack = () => main(opt.name);
        view.innerHTML =
          titleBar(tr("Modifier l’option"), true) +
          (fullEdit
            ? `<div class="ap-edit"><input class="ap-name" aria-label="${esc(tr("Nom de l’option"))}" maxlength="100" value="${esc(shown)}" autocomplete="off"><button type="button" data-ap="save" class="ap-done">${esc(tr("Valider"))}</button></div>`
            : `<div class="ap-sample">${badge(opt)}</div>`) +
          ordering +
          completed +
          `<div class="ap-alert" role="alert" hidden></div>
          <div class="ap-subtitle">${esc(tr("Couleur"))}</div><div class="ap-palette">${Object.entries(
            colors,
          )
            .map(
              ([key, title]) =>
                `<button type="button" data-ap="color-${key}" aria-pressed="${opt.color === key}" aria-label="${title}" title="${title}"><span class="ap-swatch" data-color="${key}">${opt.color === key ? svg("check") : ""}</span><span>${title}</span></button>`,
            )
            .join("")}</div>` +
          (fullEdit
            ? `<div class="ap-foot"><button type="button" class="ap-danger" data-ap="remove">${svg("trash")}${esc(tr("Supprimer l’option"))}</button></div>`
            : "");
        const input = q(".ap-name");
        const warn = (s) => {
          const el = q(".ap-alert");
          el.hidden = false;
          el.textContent = s;
          focus(input);
        };
        function save(color, delta = 0) {
          const name =
            input && input.value.trim() !== shown ? input.value.trim() : old;
          if (!name) return warn(tr("Indiquez un nom."));
          if (
            name !== old &&
            list.some((x) => x !== opt && isEqual(x.name, fold(name)))
          )
            return warn(tr("Ce nom est déjà utilisé."));
          if (workflow)
            opt.done =
              q(".ap-completed").getAttribute("aria-checked") === "true";
          if (delta && pos + delta >= 0 && pos + delta < list.length) {
            list.splice(pos, 1);
            list.splice(pos + delta, 0, opt);
          }
          opt.name = name;
          if (color) opt.color = color;
          if (old !== name) {
            known.delete(old);
            known.add(name);
            selected = selected.map((s) => (s === old ? name : s));
            current = multi ? selected.slice() : selected[0] || "";
            query = "";
          }
          onOptions(meta(), old !== name ? { from: old, to: name } : undefined);
          if (delta) editOption(opt);
          else main(name);
        }
        keyAction = (e) => {
          if (e.key === "Enter" && input && e.target === input) {
            e.preventDefault();
            save();
            return;
          }
          if (
            ["ArrowUp", "ArrowDown", "ArrowRight", "ArrowLeft"].includes(
              e.key,
            ) &&
            e.target.closest(".ap-palette")
          ) {
            const items = [...view.querySelectorAll(".ap-palette button")];
            e.preventDefault();
            focus(
              items[
                (items.indexOf(e.target) +
                  items.length +
                  { ArrowUp: -2, ArrowDown: 2, ArrowRight: 1, ArrowLeft: -1 }[
                    e.key
                  ]) %
                  items.length
              ],
            );
          }
        };
        selectAction = (action) => {
          if (action.startsWith("color-")) return save(action.slice(6));
          if (action === "complete" && workflow) {
            const toggle = q(".ap-completed");
            toggle.setAttribute(
              "aria-checked",
              String(toggle.getAttribute("aria-checked") !== "true"),
            );
            return save();
          }
          if (!fullEdit) return;
          if (action === "up" || action === "down")
            return save(undefined, action === "up" ? -1 : 1);
          if (action === "save") return save();
          if (action === "remove") {
            if (required && list.length === 1)
              return warn(tr("Conservez au moins une option."));
            if (required && (selected.includes(old) || config.isUsed?.(old)))
              return warn(
                tr(
                  "Cette option est utilisée. Attribuez une autre valeur aux fiches avant de la supprimer.",
                ),
              );
            q(".ap-foot").innerHTML =
              `<span>${esc(tr("Retirer cette option de toutes les fiches ?"))}</span><div><button type="button" data-ap="keep">${esc(tr("Annuler"))}</button><button type="button" class="ap-danger" data-ap="confirm">${esc(tr("Supprimer"))}</button></div>`;
            nestedBack = () => editOption(opt);
            q(".ap-foot").scrollIntoView?.({ block: "nearest" });
            focus(q('[data-ap="keep"]'));
            position();
            return;
          }
          if (action === "keep") return editOption(opt);
          if (action === "confirm") {
            known.delete(old);
            list.splice(list.indexOf(opt), 1);
            selected = selected.filter((s) => s !== old);
            current = multi ? selected.slice() : selected[0] || "";
            query = "";
            onOptions(meta(), { from: old, to: "" });
            main();
          }
        };
        position();
        if (input && canType()) {
          focus(input);
          input.select();
        } else focus(q('.ap-palette [aria-pressed="true"]'));
      }
      main();
    }

    function calendar() {
      const today = shift(new Date(), 0),
        parts = dateParts(current);
      const initial = parts[0]?.day || today;
      let month = makeDay(initial.getFullYear(), initial.getMonth(), 1),
        active = 0;
      let range = parts.length === 2,
        timed = field.type === "datetime" || parts.some((p) => p.time);
      const dates = [initial, parts[1]?.day || initial];
      const times = [parts[0]?.time || "09:00", parts[1]?.time || "10:00"];
      const hasValue = () => !!current;
      const viewDay = () => dates[active];
      const canMove = (n) =>
        month.getFullYear() + Math.floor((month.getMonth() + n) / 12) >= 1000 &&
        month.getFullYear() + Math.floor((month.getMonth() + n) / 12) <= 9999;
      const dateString = (i) => iso(dates[i]) + (timed ? "T" + times[i] : "");
      const dateInput = (i) =>
        `<div class="ap-date-line" data-part="${i}"><input type="text" autocomplete="off" inputmode="numeric" aria-label="${i ? tr("Date de fin") : tr("Date de début")}" data-day-input="${i}" placeholder="${esc(tr("JJ/MM/AAAA"))}" maxlength="12" value="${!i && !hasValue() ? "" : civilDate(dates[i])}">${timed ? `<input type="time" aria-label="${i ? tr("Heure de fin") : tr("Heure de début")}" data-time-input="${i}" value="${times[i]}">` : ""}</div>`;
      const toggle = (key, name, icon, on) =>
        `<button type="button" class="ap-toggle" data-ap="${key}" role="switch" aria-checked="${on}">${svg(icon)}${name}<span aria-hidden="true"></span></button>`;
      function store() {
        const one = dateString(0),
          two = dateString(1);
        publish(range ? one + "/" + two : one);
      }
      function setDay(day, i) {
        if (!day || day.getFullYear() < 1000 || day.getFullYear() > 9999)
          return;
        dates[i] = day;
        if (!range) dates[1] = day;
        if (range && dateString(0) > dateString(1)) {
          if (i === 1) {
            [dates[0], dates[1]] = [dates[1], dates[0]];
            if (iso(dates[0]) === iso(dates[1]))
              [times[0], times[1]] = [times[1], times[0]];
          } else {
            dates[1] = day;
            if (times[0] > times[1]) times[1] = times[0];
          }
        }
        store();
      }
      function jump(day) {
        month = makeDay(day.getFullYear(), day.getMonth(), 1);
      }
      function highlight() {
        view
          .querySelectorAll("[data-part]")
          .forEach((node) =>
            node.classList.toggle(
              "ap-currently",
              Number(node.dataset.part) === active,
            ),
          );
      }
      function syncInputs() {
        view.querySelectorAll("[data-day-input]").forEach((el) => {
          el.value = hasValue() ? civilDate(dates[+el.dataset.dayInput]) : "";
          el.removeAttribute("aria-invalid");
          delete el.dataset.touched;
        });
        view.querySelectorAll("[data-time-input]").forEach((el) => {
          el.value = times[+el.dataset.timeInput];
          delete el.dataset.touched;
        });
        q(".ap-alert").hidden = true;
        highlight();
      }
      function grid(focusDay) {
        const year = month.getFullYear(),
          index = month.getMonth(),
          first = shift(month, -((month.getDay() + 6) % 7));
        const count =
          makeDay(year, index + 1, 0).getDate() + ((month.getDay() + 6) % 7);
        const cells = [];
        const start = iso(dates[0]),
          end = range ? iso(dates[1]) : start;
        const key = iso(focusDay || viewDay());
        const cursor =
          key.slice(0, 7) === iso(month).slice(0, 7) ? key : iso(month);
        for (let i = 0; i < Math.max(35, Math.ceil(count / 7) * 7); i++) {
          const day = shift(first, i);
          const code = iso(day);
          const disabled = day.getFullYear() < 1000 || day.getFullYear() > 9999;
          const inside = hasValue() && code >= start && code <= end;
          const firstDay = inside && code === start,
            lastDay = inside && code === end;
          const chosen = firstDay || lastDay;
          cells.push(
            `<button type="button" data-ap="day" data-day="${code}" class="ap-day${index !== day.getMonth() ? " ap-other" : ""}${inside ? " ap-inside" : ""}${firstDay ? " ap-first" : ""}${lastDay ? " ap-last" : ""}" tabindex="${code === cursor ? 0 : -1}" aria-label="${esc(longDay.format(day))}" aria-pressed="${chosen}"${code === iso(today) ? ' aria-current="date"' : ""}${disabled ? " disabled" : ""}><span>${day.getDate()}</span></button>`,
          );
        }
        q(".ap-month strong").textContent = monthLabel.format(month);
        q('[data-ap="prev"]').disabled = !canMove(-1);
        q('[data-ap="next"]').disabled = !canMove(1);
        q(".ap-days").innerHTML = cells.join("");
        if (focusDay) focus(q('[data-day="' + key + '"]'));
        position();
      }
      function chooseDay(day) {
        setDay(day, active);
        if (!range && !timed) {
          finish("selected");
          return;
        }
        if (range) active = 1 - active;
        jump(day);
        syncInputs();
        grid(range ? day : null);
        if (timed && !range && !isMobile()) focus(q("[data-time-input]"));
      }
      function setInput(el) {
        if (!el?.dataset.touched) return true;
        const isDate = el.dataset.dayInput !== undefined;
        const i = +(isDate ? el.dataset.dayInput : el.dataset.timeInput);
        const value = el.value.trim();
        const d = isDate
          ? parseDay(value.replace(/^(\d\d)(\d\d)(\d\d(?:\d\d)?)$/, "$1/$2/$3"))
          : parseTime(value);
        if (!d) {
          el.setAttribute("aria-invalid", "true");
          q(".ap-alert").textContent = isDate
            ? tr("Saisissez une date valide au format JJ/MM/AAAA.")
            : tr("Vérifiez l’heure.");
          q(".ap-alert").hidden = false;
          return false;
        }
        if (isDate) dates[i] = d;
        else times[i] = d;
        setDay(dates[i], i);
        jump(dates[i]);
        syncInputs();
        grid();
        return true;
      }
      commitInput = () => setInput(q("input[data-touched]"));
      function render() {
        view.innerHTML =
          titleBar(label, !!onBack, true) +
          `<div class="ap-dates">${dateInput(0)}${range ? dateInput(1) : ""}</div>
          <div class="ap-alert" hidden role="alert"></div>
          <div class="ap-month"><strong aria-live="polite"></strong>
          ${button("prev", tr("Mois précédent"), "back")}${button("next", tr("Mois suivant"), "next")}</div>
          <div class="ap-week" aria-hidden="true">${weekdays.map((x) => "<span>" + x + "</span>").join("")}</div>
          <div class="ap-days" role="group" aria-label="${esc(tr("Calendrier"))}"></div>
          <div class="ap-shortcuts">
            <button type="button" data-ap="today">${esc(tr("Aujourd’hui"))}</button><button type="button" data-ap="tomorrow">${esc(tr("Demain"))}</button><button type="button" data-ap="monday">${esc(tr("Lundi prochain"))}</button>
          </div>
          <div class="ap-config">${toggle("range", tr("Date de fin"), "range", range)}${field.type === "datetime" ? "" : toggle("time", tr("Inclure l’heure"), "time", timed)}
            <button type="button" class="ap-clear" data-ap="clear">${svg("close")}${esc(tr("Effacer la date"))}</button>
          </div>`;
        highlight();
        grid();
      }
      function page(n) {
        if (!canMove(n)) return;
        month = makeDay(month.getFullYear(), month.getMonth() + n, 1);
        grid();
      }
      selectAction = (action, b) => {
        if (action === "clear") {
          publish("");
          finish("selected");
          return;
        }
        if (action === "prev" || action === "next") {
          page(action === "prev" ? -1 : 1);
          return;
        }
        if (action === "day") return chooseDay(parseDay(b.dataset.day));
        if (action === "today") return chooseDay(today);
        if (action === "tomorrow") return chooseDay(shift(today, 1));
        if (action === "monday")
          return chooseDay(shift(today, 8 - (today.getDay() || 7)));
        if (action === "time" || action === "range") {
          if (action === "range") {
            range = !range;
            active = range ? 1 : 0;
            if (range && dateString(1) < dateString(0)) {
              dates[1] = dates[0];
              times[1] = times[0];
            }
          } else {
            timed = !timed;
            if (range && dateString(1) < dateString(0)) times[1] = times[0];
          }
          store();
          jump(viewDay());
          render();
          focus(q('[data-ap="' + action + '"]'));
        }
      };
      keyAction = (e) => {
        const el = e.target;
        if (el.matches("input") && e.key === "Enter") {
          e.preventDefault();
          if (setInput(el)) {
            if (!current) store();
            finish("done");
          }
          return;
        }
        if (!el.dataset.day) return;
        const date = parseDay(el.dataset.day);
        const delta = {
          ArrowLeft: -1,
          ArrowRight: 1,
          ArrowUp: -7,
          ArrowDown: 7,
          Home: -((date.getDay() + 6) % 7),
          End: 6 - ((date.getDay() + 6) % 7),
        };
        let d;
        if (Object.hasOwn(delta, e.key)) d = shift(date, delta[e.key]);
        else if (e.key === "PageDown" || e.key === "PageUp") {
          const n = e.key === "PageDown" ? 1 : -1;
          d = makeDay(
            date.getFullYear(),
            date.getMonth() + n,
            Math.min(
              date.getDate(),
              makeDay(date.getFullYear(), date.getMonth() + n + 1, 0).getDate(),
            ),
          );
        }
        if (!d) return;
        e.preventDefault();
        if (d.getFullYear() < 1000 || d.getFullYear() > 9999) return;
        jump(d);
        grid(d);
      };
      on(view, "focusin", (e) => {
        const line = e.target.closest("[data-part]");
        if (!line) return;
        active = Number(line.dataset.part);
        highlight();
        jump(viewDay());
        grid();
      });
      on(view, "input", (e) => {
        if (e.target.matches("input")) e.target.dataset.touched = "true";
      });
      on(view, "change", (e) => {
        if (e.target.matches("input")) setInput(e.target);
      });
      render();
    }
  }
  window.AtlasPicker = {
    open,
    display,
    tag,
    isDone,
    close: () => active?.finish("close"),
  };
})();
