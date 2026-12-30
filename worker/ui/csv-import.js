(() => {
  "use strict";
  const maxBytes = 1024 * 1024;
  const separators = [",", ";", "\t", "|"];
  function invalid(key, ...args) {
    throw Object.assign(new Error(key), { args });
  }
  // Inspect the first record outside quotes. An explicit delimiter overrides
  // both detection and the optional Excel sep= directive.
  function detect(text) {
    const counts = new Map(separators.map((k) => [k, 0]));
    let quoted = false;
    for (const c of text.replace(/^[ \n]+/, "")) {
      if (c === '"') quoted = !quoted;
      if (quoted) continue;
      if (c === "\n") break;
      if (counts.has(c)) counts.set(c, counts.get(c) + 1);
    }
    return [...counts].sort((a, b) => b[1] - a[1])[0][0];
  }
  function parse(source, delimiter = "", headings = true) {
    if (
      source.length > maxBytes ||
      new TextEncoder().encode(source).length > maxBytes
    )
      invalid("Le fichier dépasse 1 Mo.");
    if (source.includes("\0")) invalid("Choisissez un fichier texte UTF-8.");
    const normalized = source.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    const directive = /^sep=([,;\t|])\n/i.exec(normalized);
    const text = directive ? normalized.slice(directive[0].length) : normalized;
    const separator = delimiter || directive?.[1] || detect(text);
    if (!separators.includes(separator))
      invalid("Séparateur non pris en charge.");
    const rows = [];
    let cells = [],
      cell = "",
      quoted = false,
      closed = false,
      total = 0;
    let line = directive ? 2 : 1,
      start = line;
    for (let i = 0; i <= text.length; i++) {
      const c = text[i] ?? "\n";
      if (quoted) {
        if (c === '"') {
          if (text[i + 1] === '"') {
            cell += '"';
            i++;
          } else {
            closed = true;
            quoted = false;
          }
        } else {
          if (c === "\n") line++;
          cell += c;
        }
      } else if (c === separator || c === "\n") {
        cells.push(cell);
        if (cells.length > 100 || (cells.length === 100 && c === separator))
          invalid("Maximum de 100 colonnes.");
        cell = "";
        closed = false;
        if (c === "\n") {
          if (cells.length > 1 || cells[0].trim()) {
            rows.push({ line: start, cells });
            total += cells.length;
            if (
              rows.length > 1000 + Number(headings) ||
              total > 50000 + (headings ? rows[0].cells.length : 0)
            )
              invalid("Maximum de 1 000 lignes et 50 000 cellules.");
          }
          cells = [];
          start = ++line;
        }
      } else if (c === '"' && !cell && !closed) quoted = true;
      else if (closed && c === " ") continue;
      else if (closed || c === '"')
        invalid("Guillemets incorrects à la ligne {0}.", line);
      else cell += c;
      if (cell.length > 20000)
        invalid("Cellule de plus de 20 000 caractères à la ligne {0}.", start);
    }
    if (quoted) invalid("Guillemets incorrects à la ligne {0}.", start);
    if (rows.length <= Number(headings))
      invalid("Aucune ligne de données. Vérifiez la ligne d’en-tête.");
    const headers = headings
      ? rows.shift().cells.map((s) => s.trim())
      : rows[0].cells.map(() => "");
    return { headers, rows, separator };
  }
  const normalizedName = (s) => String(s).normalize("NFC").trim().toLowerCase();
  const reserved = new Set([
    "id",
    "constructor",
    "__proto__",
    "prototype",
    "emoji",
    "background",
    "notes",
    "notesHTML",
  ]);
  const keysFor = (ctx) => [
    ...new Set([
      "title",
      ...ctx
        .columns()
        .filter(
          (k) =>
            typeof k === "string" &&
            k &&
            !reserved.has(k) &&
            ctx.fieldType?.(k) !== "formula" &&
            ctx.field?.(k)?.type !== "formula",
        ),
    ]),
  ];
  const aliases = {
    title: ["name", "nom", "nombre", "title", "titre", "título"],
    priority: ["priority", "priorité", "prioridad"],
    status: ["status", "statut", "estado"],
    assignee: ["assignee", "assigned to", "responsable", "asignado a"],
    due: ["due", "due date", "échéance", "fecha límite"],
  };
  function suggest(ctx, headers) {
    const keys = keysFor(ctx),
      used = new Set();
    return headers.map((header) => {
      if (!header) return "";
      const name = normalizedName(header);
      const matches = keys.filter(
        (k) => normalizedName(ctx.fieldName(k)) === name,
      );
      const key =
        matches.length === 1
          ? matches[0]
          : matches.length
            ? null
            : keys.find(
                (k) => Object.hasOwn(aliases, k) && aliases[k].includes(name),
              );
      if (!key || used.has(key)) return "";
      used.add(key);
      return key;
    });
  }
  function dateValue(s) {
    const parts = s.split("/").map((v) => v.trim().replace(" ", "T"));
    if (parts.length > 2) return null;
    const times = [];
    for (const part of parts) {
      if (!/^[1-9]\d{3}-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(part))
        return null;
      const iso = part.length === 10 ? part + "T00:00" : part;
      const date = new Date(iso + ":00Z");
      if (
        !Number.isFinite(date.getTime()) ||
        date.toISOString().slice(0, 16) !== iso
      )
        return null;
      times.push(iso);
    }
    return times[1] < times[0] ? null : parts.join("/");
  }
  function converter(ctx, key) {
    const kind = ctx.fieldType(key);
    if (["select", "multi_select", "status"].includes(kind)) {
      const choices = new Map();
      for (const opt of ctx.field(key).options || []) {
        const name = opt.name ?? opt;
        choices.set(normalizedName(ctx.optionLabel?.(key, name) ?? name), name);
        choices.set(normalizedName(name), name);
      }
      return (value) => {
        const exact = choices.get(normalizedName(value));
        if (kind !== "multi_select") return exact ?? null;
        if (exact) return [exact];
        const list = value
          .split(/[,;|]/)
          .map((s) => choices.get(normalizedName(s)));
        return list.length <= 100 && !list.includes(undefined)
          ? [...new Set(list)]
          : null;
      };
    }
    if (kind === "date" || kind === "datetime") return dateValue;
    if (kind === "checkbox")
      return (value) => {
        if (
          /^(?:1|true|yes|oui|vrai|sí|si|verdadero|checked|x|__yes__)$/i.test(
            value,
          )
        )
          return true;
        if (/^(?:0|false|no|non|faux|falso|unchecked|__no__)$/i.test(value))
          return false;
        return null;
      };
    if (kind === "number")
      return (value) => {
        if (
          !/^[+-]?(?:(?:\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:[.,]\d+)?|[.,]\d+)(?:[Ee][+-]?\d+)?$/.test(
            value,
          )
        )
          return null;
        const num = Number(value.replace(/\s/g, "").replace(",", "."));
        return Number.isFinite(num) && Math.abs(num) <= Number.MAX_SAFE_INTEGER
          ? num
          : null;
      };
    if (kind === "url")
      return (value) => {
        try {
          if (
            /^https?:\/\//i.test(value) &&
            !/[<>\s]/.test(value) &&
            new URL(value).hostname
          )
            return value;
        } catch {}
        return null;
      };
    if (kind === "email")
      return (value) =>
        /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) ? value : null;
    return (value) => value;
  }
  const reasons = {
    date: "date attendue au format AAAA-MM-JJ ou AAAA-MM-JJTHH:mm",
    datetime: "date attendue au format AAAA-MM-JJ ou AAAA-MM-JJTHH:mm",
    checkbox: "oui ou non attendu",
    number: "nombre invalide",
    url: "URL HTTP ou HTTPS attendue",
    email: "adresse e-mail invalide",
  };
  // Only derive field values during review. Never allocate row IDs, write
  // property options, or touch shared data until the confirmation click.
  function prepare(ctx, data, mapping) {
    const { tr } = ctx;
    const keys = new Set(keysFor(ctx)),
      selected = mapping.filter(Boolean);
    if (!selected.includes("title"))
      invalid("Associez une colonne au nom de la fiche.");
    if (
      mapping.length !== data.headers.length ||
      selected.some((k) => !keys.has(k))
    )
      invalid("Vérifiez les propriétés associées.");
    if (selected.length !== new Set(selected).size)
      invalid("Chaque propriété ne peut être utilisée qu’une fois.");
    const read = mapping.map((k) => (k ? converter(ctx, k) : null));
    const kinds = mapping.map((k) => k && ctx.fieldType(k));
    const valid = [],
      errors = [];
    for (const { line, cells } of data.rows) {
      const entry = {};
      let issue =
        cells.length !== mapping.length
          ? tr("nombre de colonnes différent de la première ligne")
          : "";
      for (let i = 0; !issue && i < mapping.length; i++) {
        const key = mapping[i];
        if (!key) continue;
        const text = cells[i].trim();
        if (!text) {
          if (key === "title") issue = tr("nom manquant");
          continue;
        }
        const value = read[i](
          key !== "title" && kinds[i] === "text" ? cells[i] : text,
        );
        if (value === null)
          issue =
            ctx.fieldName(key) +
            " · " +
            tr(reasons[kinds[i]] || "option inconnue");
        else entry[key] = value;
      }
      if (issue) errors.push(tr("Ligne {0} · {1}", line, issue));
      else valid.push(entry);
    }
    return { valid, errors };
  }

  function open(ctx) {
    if (ctx.schemaLocked || ctx.ro) return;
    const { tr } = ctx;
    const node = (parent, tag, cls = "", text) => {
      const element = document.createElement(tag);
      if (cls) element.className = cls;
      if (text !== undefined) element.textContent = text;
      parent.append(element);
      return element;
    };
    const dialog = node(document.body, "dialog", "atlas-csv");
    const button = (parent, text, action, cls) => {
      const control = node(parent, "button", cls, text);
      control.type = "button";
      control.onclick = action;
      return control;
    };
    const select = (parent, label, choices) => {
      const control = node(parent, "select");
      control.setAttribute("aria-label", label);
      for (const [key, name] of choices)
        node(control, "option", "", name).value = key;
      return control;
    };
    let stopped = false,
      request = 0,
      source = "",
      data,
      mapping,
      pending = [];
    function cleanup() {
      if (stopped) return;
      stopped = true;
      request++;
      if (dialog.open) dialog.close();
      dialog.remove();
      source = area.value = "";
      mapping = null;
      reset();
    }
    dialog.onclose = cleanup;
    dialog.onkeydown = (e) => e.stopPropagation();
    dialog.setAttribute("aria-label", tr("Importer un CSV"));
    const head = node(dialog, "div", "csv-head");
    node(head, "h2", "", tr("Importer un CSV"));
    button(head, "×", cleanup, "csv-x").setAttribute(
      "aria-label",
      tr("Fermer"),
    );
    const main = node(dialog, "div", "csv-body");
    const file = node(main, "input");
    file.type = "file";
    file.accept = ".csv,.tsv,.txt,text/csv,text/tab-separated-values";
    file.hidden = true;
    const drop = button(
      main,
      tr("Choisir ou déposer un fichier"),
      () => file.click(),
      "csv-drop",
    );
    node(
      main,
      "p",
      "csv-note",
      tr("Texte UTF-8 · 1 Mo, 1 000 lignes et 100 colonnes maximum."),
    );
    const paste = node(main, "details", "csv-paste");
    node(paste, "summary", "", tr("Coller des données"));
    const area = node(paste, "textarea");
    area.setAttribute("aria-label", tr("Coller des données"));
    area.placeholder = tr("Copiez les lignes d’un tableur ici.");
    area.rows = 4;
    button(
      paste,
      tr("Prévisualiser"),
      () => {
        request++;
        source = area.value;
        drop.textContent = tr("Choisir ou déposer un fichier");
        parseInput();
        if (data) paste.open = false;
      },
      "csv-secondary",
    );
    const options = node(main, "div", "csv-options");
    const check = node(options, "label");
    const headings = node(check, "input");
    headings.type = "checkbox";
    headings.checked = true;
    check.append(tr("Première ligne d’en-tête"));
    const auto = tr("Automatique");
    const names = new Map([
      [",", tr("Virgule")],
      [";", tr("Point-virgule")],
      ["\t", tr("Tabulation")],
      ["|", tr("Barre verticale")],
    ]);
    const delimiter = select(options, tr("Séparateur"), [["", auto], ...names]);
    headings.onchange = delimiter.onchange = () => {
      if (source) parseInput();
    };
    const feedback = node(main, "div", "csv-error");
    feedback.setAttribute("role", "alert");
    const review = node(main, "div", "csv-review");
    const footer = node(dialog, "div", "csv-foot");
    const stats = node(footer, "div", "csv-stats");
    stats.setAttribute("role", "status");
    const actions = node(footer, "div", "csv-actions");
    button(actions, tr("Annuler"), cleanup);
    const submit = button(actions, tr("Importer"), commit, "csv-primary");
    submit.disabled = true;
    const message = (e) =>
      e.args
        ? tr(e.message, ...e.args)
        : tr("Lecture impossible. Choisissez un fichier CSV en UTF-8.");
    function reset() {
      pending = [];
      data = null;
      submit.disabled = true;
      submit.textContent = tr("Importer");
      review.replaceChildren();
      feedback.textContent = stats.textContent = "";
      delimiter.options[0].textContent = auto;
    }
    async function loadFile(f) {
      if (!f) return;
      const token = ++request;
      source = "";
      reset();
      paste.open = false;
      area.value = "";
      drop.textContent = f.name;
      try {
        if (f.size > maxBytes) invalid("Le fichier dépasse 1 Mo.");
        const bytes = await f.arrayBuffer();
        if (stopped || token !== request) return;
        source = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        parseInput();
      } catch (e) {
        if (!stopped && request === token) feedback.textContent = message(e);
      }
    }
    file.onchange = () => {
      loadFile(file.files[0]);
      file.value = "";
    };
    dialog.ondragover = (e) => {
      e.preventDefault();
      drop.classList.add("is-over");
    };
    dialog.ondragleave = () => drop.classList.remove("is-over");
    dialog.ondrop = (e) => {
      e.preventDefault();
      e.stopPropagation();
      drop.classList.remove("is-over");
      loadFile(e.dataTransfer?.files[0]);
    };
    area.oninput = () => {
      request++;
      source = "";
      drop.textContent = tr("Choisir ou déposer un fichier");
      reset();
    };
    function parseInput() {
      reset();
      try {
        data = parse(source, delimiter.value, headings.checked);
        delimiter.options[0].textContent =
          auto + " · " + names.get(data.separator);
        mapping = suggest(ctx, data.headers);
      } catch (e) {
        feedback.textContent = message(e);
        return;
      }
      node(review, "h3", "", tr("Associer les colonnes"));
      node(
        review,
        "p",
        "csv-note",
        tr(
          "Le nom est obligatoire. Seules les options existantes sont acceptées.",
        ),
      );
      const keys = keysFor(ctx);
      const choices = [
        ["", tr("Ignorer")],
        ...keys.map((k) => [k, ctx.fieldName(k) + (k === "title" ? " *" : "")]),
      ];
      const grid = node(review, "div", "csv-grid");
      data.headers.forEach((s, i) => {
        const title = s || tr("Colonne {0}", i + 1);
        const row = node(grid, "label", "csv-mapping");
        const label = node(row, "span");
        node(label, "b", "", title).title = title;
        const sample =
          data.rows.find((r) => r.cells[i]?.trim())?.cells[i] || "—";
        node(label, "small", "", sample.slice(0, 200)).title = sample.slice(
          0,
          500,
        );
        const control = select(row, title, choices);
        control.value = mapping[i];
        control.onchange = () => {
          mapping[i] = control.value;
          reviewRows();
        };
      });
      const issues = node(review, "div", "csv-issues");
      const preview = node(review, "div", "csv-preview");
      function reviewRows() {
        pending = [];
        submit.disabled = true;
        issues.replaceChildren();
        preview.replaceChildren();
        stats.textContent = "";
        submit.textContent = tr("Importer");
        try {
          const { valid, errors } = prepare(ctx, data, mapping);
          pending = valid;
          stats.textContent = tr(
            "{0} à ajouter · {1} ignorées",
            valid.length,
            errors.length,
          );
          if (errors.length) {
            const detail = node(issues, "details", "csv-error");
            detail.open = true;
            node(
              detail,
              "summary",
              "",
              tr("Lignes ignorées ({0})", errors.length),
            );
            const log = node(detail, "div", "csv-log");
            log.textContent = errors.join("\n");
          }
          if (!valid.length) return;
          submit.disabled = false;
          submit.textContent = tr("Ajouter ({0})", valid.length);
          node(preview, "h3", "", tr("Aperçu des fiches à ajouter"));
          const table = node(node(preview, "div", "csv-scroll"), "table");
          const header = node(node(table, "thead"), "tr");
          const keys = mapping.filter(Boolean);
          for (const k of keys) node(header, "th", "", ctx.fieldName(k));
          const body = node(table, "tbody");
          for (const record of valid.slice(0, 5)) {
            const row = node(body, "tr");
            for (const k of keys) {
              let value = record[k];
              if (typeof value === "boolean")
                value = value ? tr("Oui") : tr("Non");
              else if (Array.isArray(value)) value = value.join(", ");
              else if (value != null)
                value = ctx.optionLabel?.(k, value) ?? value;
              node(row, "td", "", String(value ?? "—").slice(0, 500));
            }
          }
        } catch (e) {
          stats.textContent = message(e);
        }
      }
      reviewRows();
    }
    function commit() {
      if (
        stopped ||
        ctx.ro ||
        ctx.schemaLocked ||
        !dialog.open ||
        submit.disabled ||
        !pending.length ||
        ctx.el?.isConnected === false
      )
        return;
      submit.disabled = true;
      const records = pending.map((values) => ({
        ...ctx.createRow(),
        ...values,
      }));
      ctx.db.rows.push(...records);
      cleanup();
      ctx.refreshLayout?.();
      ctx.notify();
      ctx.draw();
      const done = tr("Fiches ajoutées · {0}", records.length);
      const toast = ctx.toast || ctx.opts?.toast;
      if (toast) toast(done);
      else {
        const status = node(document.body, "div", "csv-done", done);
        status.setAttribute("role", "status");
        setTimeout(() => status.remove(), 4000);
      }
    }
    dialog.showModal();
    drop.focus();
    return cleanup;
  }
  window.AtlasCSV = Object.freeze({ open, parse, suggest, prepare, converter });
})();
