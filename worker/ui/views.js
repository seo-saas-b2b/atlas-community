// Stored layouts share one set of records. A person's open tab, search, scroll
// and temporary filters are deliberately kept out of the database snapshot.
(() => {
  "use strict";
  const configKeys = [
    "view",
    "conditionalColors",
    "fullPageRecords",
    "query",
    "hiddenColumns",
    "cardFields",
    "tableLayout",
    "chartGroup",
    "colorGroups",
    "groupBy",
    "tableGroup",
    "calendarField",
    "calendarWeekStart",
    "galleryPreview",
    "gallerySize",
    "galleryFit",
    "hideEmptyGroups",
    "compactCards",
    "showPreview",
  ];
  function capture(obj) {
    const out = {};
    for (const key of configKeys)
      if (obj?.[key] !== undefined) out[key] = structuredClone(obj[key]);
    return out;
  }
  function apply(obj, config) {
    for (const key of configKeys)
      if (config?.[key] === undefined) delete obj[key];
    Object.assign(obj, capture(config));
  }
  const csvCell = (v) => {
    let s = String(v ?? "");
    // Prevent user-authored text from being evaluated as a spreadsheet formula.
    if (typeof v !== "number" && /^(?:\s*[=+\-@＝＋－＠]|[\t\r\n])/.test(s))
      s = "'" + s;
    return '"' + s.replaceAll('"', '""') + '"';
  };
  function csv(keys, rows, heading, read) {
    return (
      "\ufeff" +
      [
        keys.map((k) => csvCell(heading(k))).join(","),
        ...rows.map((r) => keys.map((k) => csvCell(read(r, k))).join(",")),
      ].join("\r\n") +
      "\r\n"
    );
  }
  function create(ctx) {
    const {
      db,
      sourceDatabase: source,
      schemaLocked,
      views,
      uid,
      opts,
      tr,
      locale,
      esc,
      svg,
      navItem,
      back,
      divider,
      closeMenu,
      paintMenu,
      popup,
      pop,
      q,
      notify,
      draw,
      refreshLayout,
      hidden,
      columns,
      fieldName,
      value,
      display,
      optionLabel,
      visibleKeys,
      visible,
    } = ctx;
    const validLayout = (layout) => Object.hasOwn(views, layout);
    const original = capture(source);
    if (!validLayout(original.view)) original.view = "board";
    const autoHidden = [...hidden];
    let entries = Array.isArray(source.savedViews)
      ? structuredClone(
          source.savedViews.filter(
            (x) =>
              x &&
              typeof x.id === "string" &&
              x.id &&
              typeof x.name === "string" &&
              validLayout(x.config?.view),
          ),
        )
      : [];
    let persisted = entries.length > 0;
    if (!entries.length) entries = [{ id: "main", name: "", config: original }];
    const label = (v) => v.name || tr(views[v.config.view]);
    const memoryKey =
      opts.user?.id && opts.pageId
        ? "atlas.tab." + opts.user.id + "." + opts.pageId
        : null;
    let active = entries[0],
      local = schemaLocked;
    try {
      if (memoryKey)
        active =
          entries.find((x) => x.id === localStorage.getItem(memoryKey)) ||
          active;
    } catch {}
    if (opts.viewId) {
      const linked = entries.find((x) => x.id === opts.viewId);
      if (linked) {
        active = linked;
        remember();
      }
    }
    function restore() {
      apply(db, active.config);
      hidden.clear();
      for (const k of Array.isArray(db.hiddenColumns)
        ? db.hiddenColumns
        : autoHidden)
        hidden.add(k);
    }
    restore();
    function sync() {
      if (schemaLocked) return;
      for (const key of [
        "rows",
        "properties",
        "fieldOptions",
        "fieldColors",
        "templates",
        "automations",
        "defaultTemplate",
        "fieldAliases",
      ]) {
        if (Object.hasOwn(db, key)) source[key] = db[key];
        else delete source[key];
      }
      if (local) return;
      active.config = capture(db);
      if (entries[0]) apply(source, entries[0].config);
      if (persisted) source.savedViews = structuredClone(entries);
    }
    function remember() {
      try {
        if (memoryKey) localStorage.setItem(memoryKey, active.id);
      } catch {}
    }
    function select(entry) {
      active = entry;
      restore();
      remember();
      closeMenu();
      refreshLayout();
      draw();
    }
    function render() {
      const switcher = q("[data-switch]");
      const isNamed = !!active.name || entries.length > 1;
      const title = isNamed ? label(active) : tr(views[db.view]);
      switcher.innerHTML =
        svg(db.view) + "<span>" + esc(title) + "</span>" + svg("down");
      switcher.title = title + " · " + tr("Changer de vue");
      const strip = q(".ndb-view-strip");
      strip.innerHTML =
        entries.length > 1
          ? entries
              .filter((v) => v !== active)
              .map(
                (v) =>
                  `<button type="button" class="ndb-view-tab" data-saved-tab="${esc(v.id)}" title="${esc(label(v))}">${svg(v.config.view)}<span>${esc(label(v))}</span></button>`,
              )
              .join("")
          : "";
      strip.hidden = !strip.childNodes.length;
      q("[data-tools]").classList.toggle(
        "ndb-temporary",
        local && !schemaLocked,
      );
    }
    function rename(text) {
      const name = text.trim().slice(0, 80);
      if (schemaLocked || local || !name || name === label(active)) return;
      if (
        entries.some(
          (v) =>
            v !== active &&
            label(v).toLocaleLowerCase(locale) ===
              name.toLocaleLowerCase(locale),
        )
      )
        return tr("Ce nom de vue est déjà utilisé.");
      active.name = name;
      persisted = true;
      notify();
      render();
    }
    function openCalendar() {
      const linked = entries.find((v) => v.config.view === "calendar");
      if (linked) return select(linked);
      // A one-off calendar never replaces the saved layout for the team.
      local = true;
      db.view = "calendar";
      closeMenu();
      refreshLayout();
      draw();
    }
    function openMenu(button, parent = null, allViews = false) {
      if (!parent) popup(button, "");
      const menu = () => {
        paintMenu(
          (parent
            ? back(tr(allViews ? "Vues enregistrées" : "Disposition"))
            : "") +
            (persisted && (!parent || allViews)
              ? "<div class='ndb-caption'>" +
                tr("Vues enregistrées") +
                "</div>" +
                entries
                  .map(
                    (v) =>
                      `<button type="button" data-saved-tab="${esc(v.id)}" aria-pressed="${active === v}">${svg(v.config.view)}<span>${esc(label(v))}</span>${active === v ? svg("check") : ""}</button>`,
                  )
                  .join("") +
                divider
              : "") +
            "<div class='ndb-caption'>" +
            tr("Disposition") +
            "</div>" +
            Object.entries(views)
              .map(
                ([v, name]) =>
                  `<button data-view="${v}" aria-pressed="${db.view === v}">${svg(v)}<span>${esc(tr(name))}</span>${db.view === v ? svg("check") : ""}</button>`,
              )
              .join("") +
            (schemaLocked
              ? ""
              : divider +
                navItem("data-new-view", "plus", tr("Nouvelle vue")) +
                navItem("data-copy-view", "copy", tr("Dupliquer la vue")) +
                navItem("data-name-view", "edit", tr("Renommer la vue")) +
                (entries.length > 1
                  ? navItem(
                      "data-remove-view class='ndb-danger'",
                      "trash",
                      tr("Supprimer la vue"),
                    )
                  : "")),
          parent,
          (d) => {
            if ("savedTab" in d) return switchTab(d.savedTab);
            if ("view" in d && validLayout(d.view)) {
              db.view = d.view;
              if (!parent) closeMenu();
              refreshLayout();
              if (!local) notify();
              draw();
              parent?.();
              return;
            }
            if ("newView" in d) return edit("new");
            if ("copyView" in d) return edit("duplicate");
            if ("nameView" in d) return edit("rename");
            if ("removeView" in d) remove();
          },
        );
      };
      function unique(base) {
        const used = new Set(
          entries.map((v) => label(v).toLocaleLowerCase(locale)),
        );
        let name = base,
          n = 2;
        while (used.has(name.toLocaleLowerCase(locale)))
          name = base.slice(0, 68) + " " + n++;
        return name.slice(0, 80);
      }
      function edit(mode) {
        const creating = mode === "new",
          copy = mode === "duplicate";
        const title = tr(
          creating
            ? "Nouvelle vue"
            : copy
              ? "Dupliquer la vue"
              : "Renommer la vue",
        );
        const proposed = creating
          ? unique(tr(views[db.view]))
          : copy
            ? unique(tr("{0} (copie)", label(active).slice(0, 60)))
            : label(active);
        let layout = db.view;
        const commit = () => {
          const name = input.value.trim();
          const msg = pop.querySelector("[data-view-error]");
          if (!name) {
            input.focus();
            return;
          }
          if (
            entries.some(
              (v) =>
                (v !== active || creating || copy) &&
                label(v).toLocaleLowerCase(locale) ===
                  name.toLocaleLowerCase(locale),
            )
          ) {
            msg.textContent = tr("Ce nom de vue est déjà utilisé.");
            input.focus();
            input.select();
            return;
          }
          if (creating || copy) {
            const config = copy ? capture(db) : { view: layout };
            active = { id: uid(), name, config };
            entries.push(active);
          } else active.name = name;
          persisted = true;
          local = false;
          restore();
          remember();
          closeMenu();
          refreshLayout();
          notify();
          draw();
        };
        paintMenu(
          back(title) +
            `<label class="ndb-view-input">${esc(tr("Nom de la vue"))}<input data-autofocus data-view-input maxlength="80" autocomplete="off" value="${esc(proposed)}"></label>` +
            (creating
              ? Object.entries(views)
                  .map(
                    ([k, name]) =>
                      `<button type="button" data-view-layout="${k}" aria-pressed="${layout === k}">${svg(k)}<span>${esc(tr(name))}</span>${layout === k ? svg("check") : ""}</button>`,
                  )
                  .join("")
              : "") +
            `<p class="ndb-view-note">${esc(tr(copy ? "Les réglages actuels seront partagés. Les fiches restent communes à toutes les vues." : "Cette vue est partagée avec les personnes ayant accès à la base."))}</p><div data-view-error role="alert"></div><button type="button" class="ndb-primary" data-confirm-view>${tr(creating || copy ? "Créer" : "Enregistrer")}</button>`,
          menu,
          (d, b) => {
            if ("confirmView" in d) return commit();
            if ("viewLayout" in d) {
              layout = d.viewLayout;
              for (const el of pop.querySelectorAll("[data-view-layout]")) {
                el.setAttribute("aria-pressed", String(el === b));
                el.querySelector("span + svg")?.remove();
              }
              b.insertAdjacentHTML("beforeend", svg("check"));
              if (!input.dataset.custom)
                input.value = unique(tr(views[layout]));
            }
          },
        );
        const input = pop.querySelector("[data-view-input]");
        input.oninput = () => (input.dataset.custom = "1");
        input.onkeydown = (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            commit();
          }
        };
        if (document.activeElement === input) input.select();
      }
      function remove() {
        if (schemaLocked || entries.length <= 1) return;
        paintMenu(
          back(tr("Supprimer la vue")) +
            `<p class="ndb-view-note">${esc(tr("Supprimer « {0} » ? Toutes les fiches seront conservées.", label(active)))}</p><button class="ndb-danger" data-delete-view>${svg("trash")}${tr("Supprimer la vue")}</button>`,
          menu,
          (d) => {
            if (!("deleteView" in d)) return;
            entries = entries.filter((x) => x !== active);
            local = false;
            active = entries[0];
            restore();
            remember();
            closeMenu();
            refreshLayout();
            notify();
            draw();
          },
        );
      }
      menu();
    }
    function switchTab(id) {
      const next = entries.find((v) => v.id === id);
      if (next) select(next);
    }
    function setTemporary() {
      if (schemaLocked) return;
      local = !local;
      if (!local) {
        restore();
        refreshLayout();
      }
      draw();
    }
    function eachOther(fn) {
      if (schemaLocked) return;
      const prior = capture(db);
      for (const entry of entries) {
        if (entry === active && !local) continue;
        apply(db, entry.config);
        fn();
        entry.config = capture(db);
      }
      apply(db, prior);
      if (local) {
        apply(source, entries[0].config);
        if (persisted) source.savedViews = structuredClone(entries);
      }
    }
    function exportCSV() {
      const keys = ["title", ...visibleKeys()];
      const file = csv(keys, visible(), fieldName, (r, k) => {
        const v = value(r, k);
        return typeof v === "number" || typeof v === "boolean"
          ? v
          : Array.isArray(v)
            ? v.map((x) => display(optionLabel(k, x))).join(", ")
            : display(optionLabel(k, v));
      });
      const link = document.createElement("a");
      const href = URL.createObjectURL(
        new Blob([file], { type: "text/csv;charset=utf-8" }),
      );
      link.href = href;
      link.download =
        ((opts.name || "Atlas") + " - " + label(active))
          .replace(/[\\/:?*"<>|\x00-\x1f]/g, "_")
          .slice(0, 135) + ".csv";
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(href), 30000);
      closeMenu();
    }
    return {
      sync,
      render,
      openMenu,
      openCalendar,
      rename,
      current: () => ({
        id: active.id,
        name: active.name || tr(views[db.view]),
      }),
      list: () =>
        entries.map((v) => ({ id: v.id, name: label(v), view: v.config.view })),
      switchTab,
      eachOther,
      setTemporary,
      isLocal: () => local,
      exportCSV,
    };
  }
  window.AtlasViews = { create, capture, apply, csv };
})();
