// Database table presentation. Column IDs remain stable across edits and views;
// neither a display reorder nor a calculation changes a row or property.
(() => {
  "use strict";
  const captions = {
    none: "Aucun calcul",
    count: "Nombre de fiches",
    values: "Nombre de valeurs",
    unique: "Valeurs uniques",
    empty: "Cellules vides",
    filled: "Cellules remplies",
    emptyPct: "% de cellules vides",
    filledPct: "% de cellules remplies",
    sum: "Somme",
    average: "Moyenne",
    median: "Médiane",
    min: "Minimum",
    max: "Maximum",
    range: "Étendue",
    checked: "Cases cochées",
    unchecked: "Cases non cochées",
    checkedPct: "% de cases cochées",
    uncheckedPct: "% de cases non cochées",
    earliest: "Date la plus ancienne",
    latest: "Date la plus récente",
    span: "Écart en jours",
  };
  const supported = (type) => {
    const shared = [
      "count",
      "values",
      "unique",
      "empty",
      "filled",
      "emptyPct",
      "filledPct",
    ];
    switch (type) {
      case "formula":
      case "number":
        return ["sum", "average", "median", "min", "max", "range", ...shared];
      case "checkbox":
        return ["checked", "unchecked", "checkedPct", "uncheckedPct", "count"];
      case "date":
      case "datetime":
        return ["earliest", "latest", "span", ...shared];
      default:
        return shared;
    }
  };
  const obj = (x) => (x && typeof x === "object" && !Array.isArray(x) ? x : {});
  const get = (x, k) => (Object.hasOwn(obj(x), k) ? x[k] : undefined);
  const px = (v, key) =>
    Math.max(key === "title" ? 152 : 80, Math.min(800, Math.round(v)));
  const baseWidth = {
    text: 192,
    person: 174,
    email: 220,
    phone: 170,
    url: 212,
    date: 158,
    datetime: 205,
    checkbox: 112,
    number: 138,
    status: 154,
    select: 148,
    multi_select: 212,
  };
  const icons = {
    fit: "M3 4v16M21 4v16M6 12h12m-9-3-3 3 3 3m6-6 3 3-3 3",
    wrap: "M4 5h16M4 11h12a3.5 3.5 0 0 1 0 7h-5m3-3-3 3 3 3M4 18h3",
    pin: "M8 3h8l-1 6 4 4v2H5v-2l4-4zM12 15v6",
    hide: "M3 3l18 18M10 6q6-2 12 6l-3 3M6 7l-4 5q6 8 14 5M10 10a3 3 0 0 0 4 4",
    calculation: "M18 7V4H6l7 8-7 8h12v-3",
    asc: "M7 20V4m-4 4 4-4 4 4M13 18h8m-8-5h6m-6-5h4",
    desc: "M7 4v16m-4-4 4 4 4-4M13 6h8m-8 5h6m-6 5h4",
    start: "M4 4v16M20 12H8m5-5-5 5 5 5",
    end: "M20 4v16M4 12h12m-5-5 5 5-5 5",
    title: "M4 18l5-12 5 12M6 14h6m4-3c5-2 5 0 5 3v4m0-4c-6-1-6 5-2 4l2-1",
  };
  const icon = (key) =>
    `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[key]}"/></svg>`;
  // Dates in Atlas are local civil dates. Count days without DST effects and
  // include the end date of a range when deciding its latest date.
  function dateEndpoints(v) {
    const points = [];
    for (const part of String(v)
      .split(/\/(?=\d{4}-\d\d-\d\d)/)
      .slice(0, 2)) {
      const m =
        /^(\d{4})-(\d\d)-(\d\d)(?:[T ]([01]\d|2[0-3]):([0-5]\d)(?::[\d.]+)?(?:Z|[-+]\d\d:\d\d)?)?$/.exec(
          part.trim(),
        );
      if (!m) continue;
      const t = Date.UTC(
        +m[1],
        +m[2] - 1,
        +m[3],
        Number(m[4] || 0),
        Number(m[5] || 0),
      );
      if (new Date(t).toISOString().slice(0, 10) !== part.trim().slice(0, 10))
        continue;
      points.push({ t, timed: !!m[4] });
    }
    return points;
  }
  function create(ctx) {
    const {
      el,
      db,
      schemaLocked,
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
      notify,
      draw,
      popup,
      paintMenu,
      closeMenu,
      back,
      divider,
      iconButton,
      hidden,
      propMenu,
      sortBy,
      filterBy,
      getSort,
      columnClass,
    } = ctx;
    const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 6 });
    const percent = new Intl.NumberFormat(locale, {
      style: "percent",
      maximumFractionDigits: 1,
    });
    const dateOpts = {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    };
    const day = new Intl.DateTimeFormat(locale, dateOpts),
      instant = new Intl.DateTimeFormat(locale, {
        ...dateOpts,
        hour: "2-digit",
        minute: "2-digit",
        hourCycle: "h23",
      });
    const count = (x) => number.format(x);
    const validValue = (v) =>
      filled(v) && !(typeof v === "string" && !v.trim());
    const total = (rows, key, mode) => {
      const size = rows.length;
      if (mode === "count") return count(size);
      const ratio = (n) => (size ? percent.format(n / size) : "—");
      if (
        ["checked", "unchecked", "checkedPct", "uncheckedPct"].includes(mode)
      ) {
        const n = rows.reduce((n, r) => n + Number(yes(value(r, key))), 0);
        const result = mode.startsWith("un") ? size - n : n;
        return mode.endsWith("Pct") ? ratio(result) : count(result);
      }
      const cells = rows.map((r) => value(r, key)).filter(validValue);
      switch (mode) {
        case "filled":
          return count(cells.length);
        case "empty":
          return count(size - cells.length);
        case "filledPct":
          return ratio(cells.length);
        case "emptyPct":
          return ratio(size - cells.length);
        case "values":
          return count(cells.flat().filter(validValue).length);
        case "unique":
          return count(
            new Set(cells.flat().filter(validValue).map(String)).size,
          );
        case "earliest":
        case "latest":
        case "span": {
          let first, last;
          for (const cell of cells)
            for (const d of dateEndpoints(cell)) {
              if (!first || d.t < first.t) first = d;
              if (!last || d.t > last.t) last = d;
            }
          if (!first) return "—";
          if (mode === "span")
            return count(
              Math.floor(last.t / 86400000) - Math.floor(first.t / 86400000),
            );
          const d = mode === "earliest" ? first : last;
          return (d.timed ? instant : day).format(d.t);
        }
      }
      const nums = cells
        .filter((x) => typeof x === "number" || typeof x === "string")
        .map(Number)
        .filter(Number.isFinite);
      if (!nums.length) return mode === "sum" ? "0" : "—";
      let n = 0,
        min = Infinity,
        max = -Infinity;
      for (const v of nums) {
        n += v;
        min = Math.min(v, min);
        max = Math.max(v, max);
      }
      switch (mode) {
        case "sum":
          return count(n);
        case "average":
          return count(n / nums.length);
        case "min":
          return count(min);
        case "max":
          return count(max);
        case "range":
          return count(max - min);
        case "median": {
          nums.sort((a, b) => a - b);
          const midpoint = Math.floor(nums.length / 2);
          return count(
            nums.length % 2
              ? nums[midpoint]
              : (nums[midpoint - 1] + nums[midpoint]) / 2,
          );
        }
        default:
          return "—";
      }
    };
    const layout = () => obj(db.tableLayout);
    const config = (name, key) => get(layout()[name], key);
    const allKeys = () => {
      const current = new Set(columns());
      current.delete("title");
      const order = layout().order;
      const sorted = Array.isArray(order)
        ? order.filter((k) => current.delete(k))
        : [];
      return sorted.concat([...current]);
    };
    const keys = () => allKeys().filter((k) => !hidden.has(k));
    const keyWidth = (key) => {
      const n = config("widths", key);
      if (Number.isFinite(n)) return px(n, key);
      return key === "title"
        ? el.clientWidth > 0 && el.clientWidth < 510
          ? 212
          : 284
        : baseWidth[fieldType(key)] || 176;
    };
    const calc = (key) => {
      const v = config("calculations", key);
      return supported(fieldType(key)).includes(v) ? v : "none";
    };
    const wraps = (key) =>
      config("wrap", key) ??
      (key === "title" && el.clientWidth > 0 && el.clientWidth < 510);
    const freezes = () =>
      layout().freeze ?? !!window.matchMedia?.("(min-width:1000px)")?.matches;
    const sortDir = (key) => {
      const s = getSort?.(key);
      return s === "asc" || s === "desc" ? s : "";
    };
    const headCell = (key) => {
      const name = fieldName(key),
        title = key === "title",
        sort = sortDir(key);
      const glyph = title ? icon("title") : typeIcon(fieldType(key));
      const edit =
        title || schemaLocked
          ? ""
          : `<button type="button" class="tc-type" data-property="${esc(key)}" aria-label="${esc(tr("Modifier {0}", name))}" title="${esc(tr("Modifier {0}", name))}">${glyph}</button>`;
      const label = esc(tr("Options de la colonne {0}", name));
      const resize = esc(tr("Redimensionner {0}", name));
      const width = keyWidth(key);
      return `<th scope="col" style="width:${width}px" data-tc="${esc(key)}" class="${title ? "ndb-name-col" : columnClass?.(key) || ""}"${sort ? ` aria-sort="${sort === "asc" ? "ascending" : "descending"}"` : ""}>
        <div class="tc-heading">${edit}<button type="button" class="ndb-header tc-trigger" data-tc-menu="${esc(key)}" title="${label}" aria-label="${label}" aria-expanded="false">${edit ? "" : glyph}<span>${esc(name)}</span>${sort ? icon(sort) : svg("down")}</button></div>
        <span class="tc-resizer" tabindex="0" role="separator" aria-orientation="vertical" aria-valuemin="${title ? 152 : 80}" aria-valuemax="800" aria-valuenow="${width}" aria-label="${resize}" title="${esc(tr("Glisser pour redimensionner. Double-clic pour ajuster."))}"></span>
      </th>`;
    };
    const header = (keys) =>
      `<thead class="tc-head"><tr>${["title", ...keys].map(headCell).join("")}${schemaLocked ? "" : `<th class="tc-add">${iconButton("data-new-property", "plus", tr("Ajouter une propriété"))}</th>`}</tr></thead>`;
    const summary = (rows, key) => {
      const mode = calc(key),
        label = tr(mode === "none" ? "Calculer" : captions[mode]),
        result = mode === "none" ? "" : total(rows, key, mode);
      const full = esc(
        [fieldName(key), label, result].filter(Boolean).join(" · "),
      );
      return `<button type="button" data-tc-calc="${esc(key)}" class="tc-calc${result ? "" : " tc-empty"}" title="${full}" aria-label="${full}" aria-expanded="false"><span>${esc(label)}</span>${result ? `<b>${esc(result)}</b>` : svg("down")}</button>`;
    };
    const footer = (rows, keys) =>
      `<tfoot class="tc-foot"><tr>${["title", ...keys].map((k) => `<td>${summary(rows, k)}</td>`).join("")}${schemaLocked ? "" : "<td></td>"}</tr></tfoot>`;
    let active = null;
    function refresh() {
      const state = active;
      if (
        !state ||
        !state.table.isConnected ||
        !state.headers.some((h) => calc(h.dataset.tc) !== "none") ||
        state.update
      )
        return;
      state.update = requestAnimationFrame(() => {
        state.update = null;
        if (active !== state) return;
        for (const b of state.table.querySelectorAll("[data-tc-calc]")) {
          const k = b.dataset.tcCalc;
          if (calc(k) !== "none" && !b.matches(":focus,[aria-expanded=true]"))
            b.outerHTML = summary(state.rows, k);
        }
      });
    }
    function commit(changes, redraw = true) {
      // A locked view is a shallow session copy of the database. Replace
      // nested configuration maps instead of mutating the shared objects.
      db.tableLayout = { ...layout(), ...changes };
      if (!schemaLocked && !ctx.isLocal?.()) notify();
      if (redraw) draw();
    }
    function update(name, key, next, redraw = true) {
      const bag = { ...obj(layout()[name]), [key]: next };
      if (next === null) delete bag[key];
      commit({ [name]: bag }, redraw);
    }
    function move(key, nextOrder) {
      const previous = keys();
      if (previous.every((item, i) => item === nextOrder[i])) return;
      let i = 0;
      const order = allKeys().map((k) => (hidden.has(k) ? k : nextOrder[i++]));
      commit({ order });
      const header = active?.headers.find((h) => h.dataset.tc === key);
      header?.querySelector(".tc-trigger")?.focus({ preventScroll: true });
      header?.scrollIntoView?.({ inline: "nearest", block: "nearest" });
    }
    function insert(key, neighbor, before) {
      const order = allKeys().filter((k) => k !== key);
      const idx =
        neighbor === "title" ? 0 : order.indexOf(neighbor) + (before ? 0 : 1);
      order.splice(Math.max(0, idx), 0, key);
      db.tableLayout = { ...layout(), order };
    }
    function shiftMany(selected, step) {
      const ids = new Set(selected);
      const order = keys(),
        batch = order.filter((k) => ids.has(k));
      if (!batch.length) return;
      const rest = order.filter((k) => !ids.has(k));
      const first = order.indexOf(batch[0]),
        last = order.indexOf(batch.at(-1));
      const at =
        step < 0
          ? Math.max(0, first - 1)
          : Math.min(rest.length, last - batch.length + 2);
      rest.splice(at, 0, ...batch);
      move(batch[0], rest);
    }
    function shift(key, to) {
      const order = keys(),
        idx = order.indexOf(key);
      if (idx < 0) return;
      order.splice(idx, 1);
      order.splice(Math.max(0, Math.min(order.length, to)), 0, key);
      move(key, order);
    }
    function fit(rows, key) {
      const type = fieldType(key);
      const canvas = document.createElement("canvas");
      const context =
        typeof window.CanvasRenderingContext2D === "function"
          ? canvas.getContext("2d")
          : null;
      if (context) context.font = `14px ${getComputedStyle(el).fontFamily}`;
      const measure = (text) =>
        context?.measureText(text).width ?? text.length * 8;
      let width = measure(fieldName(key)) + 80;
      const option = field(key)?.label;
      const extra =
        key === "title"
          ? 126
          : type === "person"
            ? 52
            : ["date", "datetime"].includes(type)
              ? 50
              : ["status", "select", "multi_select"].includes(type)
                ? 44
                : 26;
      if (type !== "checkbox")
        for (const row of rows) {
          const raw = value(row, key);
          if (!filled(raw)) continue;
          const text = (Array.isArray(raw) ? raw : [raw])
            .map((x) => String(display(option ? option(x) : x) ?? ""))
            .join("    ");
          width = Math.max(width, measure(text.slice(0, 256)) + extra);
          if (width >= 640) break;
        }
      return px(Math.min(640, Math.ceil(width)), key);
    }

    const action = (
      code,
      glyph,
      label,
      { detail = "", nest = false, selected, switchOn } = {},
    ) =>
      `<button type="button" data-tc-action="${esc(code)}"${selected !== undefined ? ` aria-pressed="${!!selected}"` : ""}${switchOn !== undefined ? ` role="switch" aria-checked="${!!switchOn}"` : ""}>${Object.hasOwn(icons, glyph) ? icon(glyph) : svg(glyph)}<span>${esc(label)}</span>${detail ? `<small>${esc(detail)}</small>` : ""}${switchOn !== undefined ? '<i class="ndb-toggle"></i>' : selected ? svg("check") : nest ? svg("right") : ""}</button>`;
    function openMenu(button, event) {
      const key = button.dataset.tcMenu ?? button.dataset.tcCalc;
      if (!active || !key) return;
      const title = key === "title",
        rows = active.rows;
      const label = esc(fieldName(key));
      const caption = `<div class="ndb-caption tc-caption" title="${label}">${title ? icon("title") : typeIcon(fieldType(key))}${label}</div>`;
      popup(button, "", false, event);
      const custom = !schemaLocked && !!ctx.custom?.(key);
      const pop = ctx.pop;
      const addHere = (before) =>
        propMenu(button, null, root, null, { neighbor: key, before });
      const sortOptions = () =>
        action("asc", "asc", tr("Trier par ordre croissant"), {
          selected: sortDir(key) === "asc",
        }) +
        action("desc", "desc", tr("Trier par ordre décroissant"), {
          selected: sortDir(key) === "desc",
        });
      const runSort = ({ tcAction: code }) => {
        closeMenu();
        sortBy(key, code === "desc");
      };
      const typeOptions = () =>
        Object.entries(ctx.types)
          .map(
            ([id, name]) =>
              `<button type="button" data-kind="${esc(id)}" aria-pressed="${fieldType(key) === id}">${typeIcon(id)}<span>${esc(tr(name))}</span>${id === fieldType(key) ? svg("check") : ""}</button>`,
          )
          .join("");
      const change = ({ kind }) => {
        if (custom && Object.hasOwn(ctx.types, kind))
          propMenu(button, field(key), root, null, { kind });
      };
      const root = () => {
        const mode = calc(key);
        const frozen = freezes() && (title || layout().freezeThrough === key);
        const html =
          (custom
            ? `<div class="tc-caption tc-write">${typeIcon(fieldType(key))}<input data-tc-name maxlength="120" aria-label="${esc(tr("Nom de la propriété"))}" value="${label}">${iconButton("data-tc-action=rename", "check", tr("Enregistrer"))}</div><div role="alert" data-prop-error></div>`
            : caption) +
          (!schemaLocked && !title
            ? action("edit", "edit", tr("Modifier la propriété"), {
                nest: true,
              }) +
              (custom
                ? action("types", "change", tr("Changer le type"), {
                    nest: true,
                  })
                : "") +
              divider
            : "") +
          (typeof filterBy === "function"
            ? action("filter", "filter", tr("Filtrer"), { nest: true })
            : "") +
          action("sort", "sort", tr("Trier"), {
            nest: true,
            detail: sortDir(key)
              ? tr(sortDir(key) === "desc" ? "Décroissant" : "Croissant")
              : "",
          }) +
          (ctx.canGroup?.(key)
            ? action(
                "group",
                "group",
                ctx.isGrouped(key)
                  ? tr("Dissocier les groupes")
                  : tr("Regrouper par cette propriété"),
              )
            : "") +
          action("calc", "calculation", tr("Calculer"), {
            nest: true,
            detail: mode === "none" ? "" : tr(captions[mode]),
          }) +
          divider +
          action(
            "freeze",
            "pin",
            title ? tr("Figer la première colonne") : tr("Figer jusqu’ici"),
            { switchOn: frozen },
          ) +
          (!title ? action("hide", "hide", tr("Masquer dans la table")) : "") +
          action("wrap", "wrap", tr("Retour à la ligne"), {
            switchOn: wraps(key),
          }) +
          action("width", "fit", tr("Largeur de colonne"), {
            detail: keyWidth(key) + " px",
            nest: true,
          }) +
          (ctx.selectColumn
            ? action("select", "range", tr("Sélectionner la colonne"))
            : "") +
          (!title && keys().length > 1
            ? action("move", "grip", tr("Déplacer la colonne"), { nest: true })
            : "") +
          (!schemaLocked
            ? divider +
              (!title
                ? action("left", "insertLeft", tr("Insérer à gauche"))
                : "") +
              action("right", "insertRight", tr("Insérer à droite")) +
              (!title
                ? action("duplicate", "copy", tr("Dupliquer la propriété"))
                : "") +
              (custom
                ? `<button type="button" class="ndb-danger" data-tc-action="delete">${svg("trash")}<span>${tr("Supprimer la propriété")}</span></button>`
                : "")
            : "");
        paintMenu(html, null, ({ tcAction: code }) => {
          if (code === "rename") {
            const next = pop.querySelector("[data-tc-name]").value.trim();
            const failure = ctx.renameProperty(key, next);
            if (failure)
              pop.querySelector("[data-prop-error]").textContent = failure;
            return;
          }
          if (code === "sort")
            return paintMenu(back(tr("Trier")) + sortOptions(), root, runSort);
          if (code === "types" && custom)
            return paintMenu(
              back(tr("Changer le type")) + typeOptions(),
              root,
              change,
            );
          if (code === "delete" && custom)
            return propMenu(button, field(key), root, null, { remove: true });
          if (code === "left" || code === "right")
            return addHere(code === "left");
          if (code === "calc") return calculations(root);
          if (code === "width") return sizes();
          if (code === "move") return reorder();
          if (code === "edit") return propMenu(button, field(key), root);
          closeMenu();
          if (code === "select") ctx.selectColumn(key, {});
          if (code === "duplicate") ctx.duplicate(key);
          if (code === "group") ctx.groupBy(key);
          if (code === "wrap") update("wrap", key, !wraps(key));
          if (code === "freeze")
            commit({
              freeze: !frozen,
              freezeThrough: !frozen && !title ? key : null,
            });
          if (code === "filter") filterBy(key, button);
          if (code === "hide" && !title) {
            hidden.add(key);
            db.hiddenColumns = [...hidden];
            if (!schemaLocked && !ctx.isLocal?.()) notify();
            draw();
          }
        });
        const input = pop.querySelector("[data-tc-name]");
        if (input) {
          input.onkeydown = (e) => {
            if (e.key === "Enter" && !e.isComposing) {
              e.preventDefault();
              pop.querySelector("[data-tc-action=rename]").click();
            }
          };
        }
        // Hover uses an adjacent native popover when there is room. Click,
        // touch and keyboard use the same commands with a back button.
        const items = [...pop.querySelectorAll("button[data-tc-action]")];
        let timer, flyout;
        const hide = () => {
          clearTimeout(timer);
          if (!flyout) return;
          flyout.remove();
          flyout = null;
        };
        for (const item of items) {
          const code = item.dataset.tcAction;
          const nest = !!item.querySelector("span + svg,small + svg");
          if (nest)
            item.onkeydown = (e) => {
              if (e.key === "ArrowRight") {
                e.stopPropagation();
                e.preventDefault();
                item.click();
              }
            };
          item.onpointerenter = (e) => {
            hide();
            if (
              e.pointerType !== "mouse" ||
              !["sort", "types"].includes(code) ||
              window.innerWidth < 740
            )
              return;
            timer = setTimeout(() => {
              if (
                !item.isConnected ||
                !pop.matches(":popover-open") ||
                !item.matches(":hover")
              )
                return;
              const bounds = pop.getBoundingClientRect();
              const width = 260,
                left =
                  bounds.right + width <= window.innerWidth - 8
                    ? bounds.right - 2
                    : bounds.left - width + 2;
              if (left < 8) return;
              const menu = (flyout = document.createElement("div"));
              menu.setAttribute("popover", "auto");
              menu.className = "ndb-pop tc-fly";
              menu.innerHTML = code === "sort" ? sortOptions() : typeOptions();
              menu.style.width = width + "px";
              pop.append(menu);
              menu.showPopover();
              menu.style.left = left + "px";
              menu.style.top =
                Math.max(
                  8,
                  Math.min(
                    item.getBoundingClientRect().top - 6,
                    window.innerHeight - menu.offsetHeight - 8,
                  ),
                ) + "px";
              menu.onclick = (event) => {
                event.stopPropagation();
                const target = event.target.closest("button");
                if (!target) return;
                hide();
                (code === "sort" ? runSort : change)(target.dataset);
              };
              menu.onpointerleave = hide;
            }, 180);
          };
        }
      };
      const calculations = (previous) => {
        const mode = calc(key),
          type = fieldType(key);
        const list = ["none", ...supported(type)]
          .map((id, i) => {
            const detail = id === "none" ? "" : total(rows, key, id);
            return (
              (i === 1 || (i > 1 && id === "count") ? divider : "") +
              `<button type="button" data-tc-operation="${id}" aria-pressed="${mode === id}"><span>${esc(tr(captions[id]))}</span>${detail ? `<small>${esc(detail)}</small>` : ""}${mode === id ? svg("check") : ""}</button>`
            );
          })
          .join("");
        paintMenu(
          (previous ? back(tr("Calculer")) : caption) + list,
          previous,
          ({ tcOperation: choice }) => {
            closeMenu();
            if (
              choice !== mode &&
              (choice === "none" || supported(type).includes(choice))
            )
              update("calculations", key, choice === "none" ? null : choice);
          },
        );
      };
      const sizes = () => {
        const custom = Number.isFinite(config("widths", key));
        const values = title ? [180, 284, 440] : [110, 180, 300];
        const html =
          back(tr("Largeur de colonne")) +
          action("fit", "fit", tr("Ajuster au contenu")) +
          divider +
          values
            .map((n, i) =>
              action(
                String(n),
                "table",
                tr(["Étroite", "Largeur standard", "Large"][i]),
                { detail: n + " px", selected: custom && keyWidth(key) === n },
              ),
            )
            .join("") +
          divider +
          action("default", "close", tr("Largeur par défaut"), {
            selected: !custom,
          });
        paintMenu(html, root, ({ tcAction: id }) => {
          closeMenu();
          update(
            "widths",
            key,
            id === "fit"
              ? fit(rows, key)
              : id === "default"
                ? null
                : Number(id),
          );
        });
      };
      const reorder = () => {
        const order = keys(),
          i = order.indexOf(key),
          last = order.length - 1;
        const html =
          back(tr("Déplacer la colonne")) +
          (i > 0 ? action(String(i - 1), "back", tr("Vers la gauche")) : "") +
          (i < last
            ? action(String(i + 1), "right", tr("Vers la droite"))
            : "") +
          (i > 1 || i < last - 1 ? divider : "") +
          (i > 1 ? action("0", "start", tr("Après le nom")) : "") +
          (i < last - 1 ? action(String(last), "end", tr("À la fin")) : "");
        paintMenu(html, root, ({ tcAction: target }) => {
          closeMenu();
          shift(key, +target);
        });
      };
      if (button.hasAttribute("data-tc-calc")) calculations(null);
      else root();
    }
    function setWidth(state, header, width) {
      const key = header.dataset.tc,
        n = px(width, key);
      header.style.width = n + "px";
      if (key === "title") state.titleWidth = n;
      const grip = header.querySelector(".tc-resizer");
      grip.setAttribute("aria-valuenow", n);
      fitTable(state);
      return n;
    }
    function fitTable(state) {
      const { table, headers, scroller } = state;
      // Never let a pinned column hide the next property. Remember the preferred
      // desktop width when the same view opens on a narrower screen.
      const available = scroller.clientWidth;
      const pinned = freezes() && (!available || available >= 238);
      const maximum =
        pinned && available
          ? Math.max(152, Math.min(800, Math.floor(available * 0.62)))
          : 800;
      const titleWidth = Math.min(state.titleWidth, maximum);
      headers[0].style.width = titleWidth + "px";
      const divider = headers[0].querySelector(".tc-resizer");
      divider.setAttribute("aria-valuemax", maximum);
      divider.setAttribute("aria-valuenow", titleWidth);
      const width = headers.reduce(
        (n, h) => n + parseInt(h.style.width, 10),
        schemaLocked ? 0 : 48,
      );
      table.style.width = width + "px";
      table.classList.toggle("tc-frozen", pinned);
      table.classList.toggle("tc-small-title", titleWidth < 246);
      const last =
        pinned && layout().freezeThrough
          ? headers.findIndex((h) => h.dataset.tc === layout().freezeThrough)
          : -1;
      const offset = [];
      if (last >= 1) {
        let left = headers[0].offsetWidth || titleWidth;
        for (let i = 1; i <= last; i++) {
          const colWidth =
            headers[i].offsetWidth || parseInt(headers[i].style.width, 10);
          if (available && left + colWidth > available - 130) break;
          offset.push(left);
          left += colWidth;
        }
      }
      if (state.freeze?.join(",") === offset.join(",")) return;
      const previous = state.freeze?.length || 0;
      state.freeze = offset;
      if (previous || offset.length)
        for (const row of table.rows) freezeRow(state, row, previous);
    }
    function freezeRow(state, row, previous = 0) {
      if (!row.cells || row.classList.contains("tc-section")) return;
      for (let i = 0; i < Math.max(previous, state.freeze.length); i++) {
        const cell = row.cells[i + 1];
        if (!cell) continue;
        cell.classList.toggle("tc-pin", i < state.freeze.length);
        if (i < state.freeze.length) cell.style.left = state.freeze[i] + "px";
        else cell.style.removeProperty("left");
      }
    }
    function pointerStart(event, state) {
      if (event.button !== 0 || event.isPrimary === false || state.stop) return;
      const header = event.target.closest("th[data-tc]");
      if (!header) return;
      const resize = event.target.closest(".tc-resizer");
      const key = header.dataset.tc;
      if (
        !resize &&
        (key === "title" || event.shiftKey || event.metaKey || event.ctrlKey)
      )
        return;
      // The label remains a native horizontal scrolling surface on touch.
      if (
        !resize &&
        event.pointerType === "touch" &&
        !event.target.closest(".tc-type")
      )
        return;
      const { table, scroller, headers } = state;
      const selected = ctx.markedColumns?.() || [];
      const batch = selected.includes(key)
        ? keys().filter((k) => selected.includes(k))
        : [key];
      const startX = event.clientX,
        startY = event.clientY;
      const startWidth = parseInt(header.style.width, 10),
        preferred = state.titleWidth;
      let started = false,
        width = startWidth,
        marker = null,
        label = null,
        target = 0,
        frame = 0,
        clientX = startX;
      const pointer = new AbortController();
      const listen = (name, fn) =>
        window.addEventListener(name, fn, {
          capture: true,
          signal: pointer.signal,
        });
      const showTarget = () => {
        const bounds = scroller.getBoundingClientRect();
        // Reorder only visible properties. Hidden properties retain their slot.
        const cells = headers
          .slice(1)
          .filter((h) => !batch.includes(h.dataset.tc));
        const i = cells.findIndex((h) => {
          const rect = h.getBoundingClientRect();
          return clientX < rect.left + rect.width / 2;
        });
        target = i < 0 ? cells.length : i;
        marker?.classList.remove("tc-before", "tc-after");
        marker = i < 0 ? cells.at(-1) : cells[i];
        marker?.classList.add(i < 0 ? "tc-after" : "tc-before");
        if (label)
          label.style.left =
            Math.max(
              bounds.left,
              Math.min(bounds.right - label.offsetWidth, clientX - 24),
            ) + "px";
        const step =
          clientX < bounds.left + 36
            ? -14
            : clientX > bounds.right - 36
              ? 14
              : 0;
        if (!step || frame) return;
        frame = requestAnimationFrame(() => {
          frame = 0;
          const before = scroller.scrollLeft;
          scroller.scrollLeft += step;
          if (before !== scroller.scrollLeft) showTarget();
        });
      };
      function stop(cancel) {
        pointer.abort();
        state.stop = null;
        if (frame) cancelAnimationFrame(frame);
        label?.remove();
        marker?.classList.remove("tc-before", "tc-after");
        table.classList.remove("tc-dragging", "tc-sizing");
        header.classList.remove("tc-active");
        if (!started) return;
        if (!cancel) state.suppressClick = performance.now() + 360;
        if (resize) {
          if (cancel)
            setWidth(state, header, key === "title" ? preferred : startWidth);
          else if (width !== startWidth) update("widths", key, width, false);
        } else if (!cancel) {
          const order = keys().filter((k) => !batch.includes(k));
          order.splice(target, 0, ...batch);
          move(key, order);
        }
      }
      state.stop = () => stop(true);
      listen("pointermove", (e) => {
        if (e.pointerId !== event.pointerId) return;
        clientX = e.clientX;
        if (!started) {
          if (Math.abs(clientX - startX) < (resize ? 2 : 6)) return;
          if (
            !resize &&
            (Math.abs(e.clientY - startY) > Math.abs(clientX - startX) + 12 ||
              headers.length < 3)
          )
            return stop(true);
          started = true;
          closeMenu();
          table.classList.add(resize ? "tc-sizing" : "tc-dragging");
          header.classList.add("tc-active");
          if (!resize) {
            label = document.createElement("span");
            label.className = "tc-preview";
            label.textContent = fieldName(key);
            label.setAttribute("aria-hidden", "true");
            label.style.top = header.getBoundingClientRect().top - 5 + "px";
            document.body.append(label);
          }
        }
        if (e.cancelable) e.preventDefault();
        if (resize)
          width = setWidth(state, header, startWidth + clientX - startX);
        else showTarget();
      });
      listen("pointerup", (e) => {
        if (e.pointerId === event.pointerId) stop(false);
      });
      listen("pointercancel", (e) => {
        if (e.pointerId === event.pointerId) stop(true);
      });
      listen("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          stop(true);
        }
      });
      listen("blur", (e) => {
        if (e.target === window) stop(true);
      });
    }
    function cleanup() {
      const state = active;
      active = null;
      if (!state) return;
      state.stop?.();
      if (state.update) cancelAnimationFrame(state.update);
      state.events.abort();
      state.extraRows?.disconnect();
      state.resize?.disconnect();
    }
    function attach(rows) {
      cleanup();
      const table = el.querySelector(".ndb-table-scroll table");
      if (!table) return;
      const scroller = table.closest(".ndb-table-scroll"),
        headers = [...table.querySelectorAll("thead [data-tc]")];
      if (!headers.length) return;
      const state = (active = {
        table,
        rows,
        headers,
        scroller,
        titleWidth: keyWidth("title"),
        events: new AbortController(),
      });
      const on = (type, fn) =>
        table.addEventListener(type, fn, { signal: state.events.signal });
      table.classList.add("tc-table");
      fitTable(state);
      if (window.ResizeObserver) {
        state.resize = new ResizeObserver(() => fitTable(state));
        state.resize.observe(scroller);
      }
      const wrapIndexes = headers.flatMap((h, i) =>
        wraps(h.dataset.tc) ? [i] : [],
      );
      if ((wrapIndexes.length || layout().freezeThrough) && table.tBodies[0]) {
        const apply = (row) => {
          if (state.freeze?.length) freezeRow(state, row);
          if (row.cells)
            for (const i of wrapIndexes) row.cells[i]?.classList.add("tc-wrap");
        };
        for (const row of table.tBodies[0].rows) apply(row);
        if (window.MutationObserver) {
          state.extraRows = new MutationObserver((records) => {
            for (const r of records) for (const row of r.addedNodes) apply(row);
          });
          state.extraRows.observe(table.tBodies[0], { childList: true });
        }
      }
      on("click", (e) => {
        if (e.detail && state.suppressClick > performance.now()) {
          state.suppressClick = 0;
          e.preventDefault();
          e.stopPropagation();
          return;
        }
        const th = e.target.closest("th[data-tc]");
        if (th && ctx.selectColumn && (e.shiftKey || e.ctrlKey || e.metaKey)) {
          e.stopPropagation();
          e.preventDefault();
          ctx.selectColumn(th.dataset.tc, e);
          return;
        }
        const target = e.target.closest("[data-tc-menu],[data-tc-calc]");
        if (!target) return;
        e.stopPropagation();
        if (
          target.getAttribute("aria-expanded") === "true" &&
          el.querySelector(".ndb-pop")?.matches(":popover-open")
        ) {
          closeMenu();
          return;
        }
        openMenu(target);
      });
      on("contextmenu", (e) => {
        const target = e.target
          .closest("[data-tc]")
          ?.querySelector(".tc-trigger");
        if (!target) return;
        e.preventDefault();
        e.stopPropagation();
        openMenu(target, e);
      });
      on("dblclick", (e) => {
        const header = e.target.closest(".tc-resizer")?.closest("th");
        if (!header) return;
        const key = header.dataset.tc;
        update("widths", key, setWidth(state, header, fit(rows, key)), false);
      });
      on("keydown", (e) => {
        const header = e.target.closest("[data-tc]");
        if (!header) return;
        const key = header.dataset.tc;
        const offset =
          e.key === "ArrowLeft" ? -1 : e.key === "ArrowRight" ? 1 : 0;
        if (e.target.matches(".tc-resizer")) {
          if (!offset && !["Enter", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          e.stopPropagation();
          const n = offset
            ? parseInt(header.style.width, 10) + offset * (e.shiftKey ? 32 : 8)
            : e.key === "Home"
              ? 80
              : e.key === "End"
                ? 800
                : fit(rows, key);
          update("widths", key, setWidth(state, header, n), false);
        } else if (e.altKey && offset && key !== "title") {
          e.preventDefault();
          e.stopPropagation();
          shift(key, keys().indexOf(key) + offset);
        }
      });
      on("pointerdown", (e) => pointerStart(e, state));
    }
    return {
      keys,
      header,
      footer,
      attach,
      refresh,
      cleanup,
      insert,
      shiftMany,
    };
  }
  window.AtlasTableControls = Object.freeze({ create });
})();
