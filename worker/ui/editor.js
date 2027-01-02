(function () {
  "use strict";
  const tr =
    globalThis.AtlasI18n?.t ||
    ((s, ...v) => s.replace(/\{(\d+)\}/g, (_, n) => v[n]));
  const tags = new Set(
    "P DIV BR H1 H2 H3 UL OL LI BLOCKQUOTE PRE CODE MARK HR STRONG B EM I U S STRIKE A SPAN INPUT IMG FIGURE FIGCAPTION TABLE THEAD TBODY TFOOT CAPTION TR TH TD".split(
      " ",
    ),
  );
  const tones = {
    get gray() {
      return tr("Gris");
    },
    get brown() {
      return tr("Marron");
    },
    get orange() {
      return tr("Orange");
    },
    get gold() {
      return tr("Jaune");
    },
    get green() {
      return tr("Vert");
    },
    get blue() {
      return tr("Bleu");
    },
    get violet() {
      return tr("Violet");
    },
    get pink() {
      return tr("Rose");
    },
    get red() {
      return tr("Rouge");
    },
  };
  const tintTags = new Set(
    "SPAN P DIV LI H1 H2 H3 BLOCKQUOTE PRE TABLE FIGURE HR TD TH".split(" "),
  );
  const tints = (n) =>
    ["ink", "bg"].map((k) =>
      Object.hasOwn(tones, n.dataset[k]) ? n.dataset[k] : "",
    );
  function paint(row, ink = "", bg = "") {
    for (const [k, v] of Object.entries({ ink, bg })) {
      if (Object.hasOwn(tones, v)) row.dataset[k] = v;
      else delete row.dataset[k];
    }
    return row;
  }
  const mediaURL = /^\/media\/[a-zA-Z0-9._-]+$/;
  const validLink = (url) =>
    /^(https?:\/\/|mailto:|tel:|\/(?![\\/])|#)/i.test(url) &&
    !/[\u0000-\u001f]/.test(url);
  // Translate only generated import labels in the live DOM. The serializer
  // restores their stable source wording, even after an unrelated block edit.
  function displayLabels(container) {
    if (!globalThis.AtlasI18n || !window.atlasLabelText) return;
    for (const n of container.querySelectorAll("span[data-atlas-label]")) {
      const key = n.dataset.atlasLabel;
      if (!n.childElementCount && n.textContent === window.atlasLabelText(key))
        n.textContent = window.atlasLabelText(key, true);
    }
  }
  window.safeHTML = function (html) {
    const t = document.createElement("template");
    t.innerHTML = String(html || "");
    function clean(root) {
      for (const n of Array.from(root.children)) {
        const tag = n.tagName;
        if (tag === "SPAN" && n.hasAttribute("data-atlas-caret")) {
          if (
            n.firstChild?.nodeType === 3 &&
            n.firstChild.data.startsWith("\u200b")
          )
            n.firstChild.deleteData(0, 1);
          clean(n);
          n.replaceWith(...n.childNodes);
          continue;
        }
        if (
          n.namespaceURI !== "http://www.w3.org/1999/xhtml" ||
          [
            "SCRIPT",
            "STYLE",
            "IFRAME",
            "OBJECT",
            "SVG",
            "MATH",
            "FORM",
            "BUTTON",
          ].includes(tag)
        ) {
          n.remove();
          continue;
        }
        if (!tags.has(tag)) {
          clean(n);
          n.replaceWith(...n.childNodes);
          continue;
        }
        // Turn common rich clipboard styling into semantic tags. Never keep raw CSS.
        if (tag === "SPAN" && n.hasAttribute("style")) {
          const { fontWeight, fontStyle, textDecoration, textDecorationLine } =
            n.style;
          const decoration = textDecoration + " " + textDecorationLine;
          const marks = [
            fontWeight === "bold" || Number(fontWeight) >= 600 ? "strong" : "",
            fontStyle === "italic" ? "em" : "",
            /underline/.test(decoration) ? "u" : "",
            /line-through/.test(decoration) ? "s" : "",
          ];
          for (const name of marks.filter(Boolean)) {
            const mark = document.createElement(name);
            mark.append(...n.childNodes);
            n.append(mark);
          }
        }
        const key = tag === "SPAN" && n.dataset.atlasLabel;
        const phrase = key && window.atlasLabelText?.(key);
        const generated =
          phrase &&
          !n.childElementCount &&
          (n.textContent === phrase ||
            n.textContent === window.atlasLabelText(key, true));
        if (generated) n.textContent = phrase;
        for (const a of Array.from(n.attributes)) {
          const keep =
            (generated && a.name === "data-atlas-label") ||
            (tag === "DIV" &&
              ((a.name === "data-columns" && /^[2-5]$/.test(a.value)) ||
                (a.name === "data-column" && a.value === "true"))) ||
            (["TD", "TH"].includes(tag) &&
              ((a.name === "data-cell-id" && /^[a-f0-9-]{36}$/.test(a.value)) ||
                ([
                  "data-bold",
                  "data-italic",
                  "data-underline",
                  "data-strike",
                ].includes(a.name) &&
                  a.value === "true"))) ||
            (tag === "A" && ["href", "title"].includes(a.name)) ||
            (tag === "INPUT" &&
              ["type", "checked", "disabled"].includes(a.name)) ||
            (tag === "LI" && a.name === "data-task") ||
            (tintTags.has(tag) &&
              ["data-ink", "data-bg"].includes(a.name) &&
              Object.hasOwn(tones, a.value)) ||
            (tag === "TH" &&
              a.name === "scope" &&
              ["row", "col"].includes(a.value)) ||
            (tag === "OL" && a.name === "start" && /^\d{1,6}$/.test(a.value)) ||
            (tag === "IMG" && ["src", "alt"].includes(a.name)) ||
            (["FIGURE", "A"].includes(tag) && a.name === "data-file") ||
            (["TD", "TH"].includes(tag) &&
              ["rowspan", "colspan"].includes(a.name) &&
              /^[1-9]\d?$/.test(a.value));
          if (!keep) n.removeAttribute(a.name);
        }
        if (tag === "IMG" && !mediaURL.test(n.getAttribute("src") || "")) {
          n.remove();
          continue;
        }
        if (tag === "A") {
          if (!validLink(n.getAttribute("href") || ""))
            n.removeAttribute("href");
          n.setAttribute("rel", "noopener noreferrer");
        }
        if (tag === "INPUT") {
          if (n.getAttribute("type") !== "checkbox") {
            n.remove();
            continue;
          }
          n.setAttribute("disabled", "");
        }
        clean(n);
      }
    }
    clean(t.content);
    return t.innerHTML;
  };

  const paths = {
    comment: "M4 4h16v13H9l-5 4zM8 9h8M8 13h5",
    extend: "M3 9V3h6 M15 3h6v6 M21 15v6h-6 M9 21H3v-6 M7 12h10M12 7v10",
    move: "M12 2v20M2 12h20M8 6l4-4 4 4M8 18l4 4 4-4M6 8l-4 4 4 4M18 8l4 4-4 4",
    plus: "M5 12h14M12 5v14",
    grip: "M9 5h.1M15 5h.1M9 12h.1M15 12h.1M9 19h.1M15 19h.1",
    link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    ul: "M9 5h12M9 12h12M9 19h12M3 5h1M3 12h1M3 19h1",
    ol: "M10 6h11M10 17h11M3 4l2-1v6M3 15q1-3 3-1t-3 6h4",
    task: "M20 12v8H4V4h11 M9 11l4 4 9-11",
    quote: "M4 13h5V6H3v7q0 4 4 5M15 13h5V6h-6v7q0 4 4 5",
    pre: "M7 7l-5 5 5 5M17 7l5 5-5 5M14 4l-4 16",
    columns: "M3 4h18v16H3zM9 4v16M15 4v16",
    rows: "M3 4h18v16H3zM3 9h18M3 15h18",
    left: "M21 12H3m7-7-7 7 7 7",
    right: "M3 12h18m-7-7 7 7-7 7",
    undo: "M9 5l-6 6 6 6M3 11h11a6 6 0 0 1 6 6v2",
    redo: "M15 5l6 6-6 6M21 11H10a6 6 0 0 0-6 6v2",
    more: "M5 12h.2M12 12h.2M19 12h.2",
    table: "M3 4h18v16H3z M3 9h18M3 14h18M9 9v11",
    hr: "M2 12h20",
    image: "M3 4h18v16H3zM3 17l6-6 4 4 3-3 5 5M16 8h.1",
    file: "M9 13l6-6a2 2 0 0 1 3 3L9 19a4 4 0 0 1-6-6L13 3a6 6 0 0 1 8 8L10 22",
    emoji:
      "M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M8 9h.1M16 9h.1M8 15q4 5 8 0",
    transform: "M3 8h17l-4-4M21 16H4l4 4",
    copy: "M8 8h13v13H8zM16 5V3H3v13h2",
    cut: "M9 10 20 21M9 14 20 3M5 10a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM5 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6Z",
    paste: "M8 5H5v16h14V5h-3M9 3h6v4H9zM9 12h6M9 16h4",
    trash: "M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7",
    up: "M12 21V3m-7 7 7-7 7 7",
    down: "M12 3v18m-7-7 7 7 7-7",
    palette: "M5 16l6-13h2l6 13M7 12h10M4 20h16",
    open: "M14 4h6v6M20 4l-9 9M9 5H4v15h15v-5",
    unlink:
      "M10 13l4-4M7 17l-2 2M17 7l2-2M3 3l18 18M6 9l-2 2a5 5 0 0 0 7 7l2-2M11 8l2-2a5 5 0 0 1 7 7l-1 1",
    clear: "M4 5h15M12 5l-4 14M14 13l7 7M21 13l-7 7",
    ok: "M4 12l5 5L20 6",
  };
  function icon(key) {
    if (!paths[key]) return key;
    return (
      '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' +
      paths[key] +
      '"/></svg>'
    );
  }
  function el(tag, name, label) {
    const node = document.createElement(tag);
    if (name) node.className = name;
    if (label) node.setAttribute("aria-label", label);
    return node;
  }
  function button(label, symbol, run, name) {
    const b = el("button", name, label);
    b.type = "button";
    b.title = label;
    b.innerHTML = icon(symbol);
    b.onclick = run;
    return b;
  }
  const fold = (str) =>
    str.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const listType = (type) => ["ul", "ol", "task"].includes(type);
  const markupOf = (fragment) => {
    const tmp = el("div");
    tmp.append(fragment);
    return tmp.innerHTML;
  };

  // Notion exports can put indentation between list elements. In a pre-wrap
  // editor those source newlines create visible empty lines. Only discard
  // structural whitespace, never spaces between inline marks or in code.
  function normalizeLists(root) {
    const trimLeft = (n) => {
      if (n?.nodeType !== 3) return;
      n.data = n.data.trimStart();
      if (!n.data) n.remove();
    };
    const trimEnd = (n) => {
      if (n?.nodeType !== 3) return;
      n.data = n.data.trimEnd();
      if (!n.data) n.remove();
    };
    for (const list of root.querySelectorAll("ul,ol")) {
      if (list.closest("pre,code")) continue;
      for (const child of [...list.childNodes]) {
        if (child.nodeType === 3 && !child.data.trim()) child.remove();
        // Some earlier imports put a sublist beside its parent item.
        else if (
          child.matches?.("ul,ol") &&
          child.previousSibling?.tagName === "LI"
        )
          child.previousSibling.append(child);
      }
    }
    for (const item of root.querySelectorAll("li")) {
      if (item.closest("pre,code")) continue;
      trimLeft(item.firstChild);
      trimEnd(item.lastChild);
      for (const child of item.children) {
        if (child.matches("ul,ol,p,div")) {
          trimEnd(child.previousSibling);
          trimLeft(child.nextSibling);
        }
        if (child.matches("p,div")) {
          trimLeft(child.firstChild);
          trimEnd(child.lastChild);
        }
      }
      const first = item.firstChild;
      const label = first?.matches?.("p,div") ? first : item;
      const start = label.firstChild;
      const marker =
        start?.nodeType === 3 && /^\[([ xX\u00a0])\](?=\s|$)/.exec(start.data);
      let check = start?.matches?.('input[type="checkbox"]') ? start : null;
      if (!check && !marker && !item.hasAttribute("data-task")) continue;
      if (!check) {
        check = el("input");
        check.type = "checkbox";
        check.disabled = true;
        if (marker) {
          check.defaultChecked = /x/i.test(marker[1]);
          start.deleteData(0, marker[0].length);
        }
      }
      item.dataset.task = "true";
      item.prepend(check);
      trimLeft(label === item ? check.nextSibling : label.firstChild);
      // A single unstyled wrapper is not a second paragraph. Removing it
      // also makes Enter split imported tasks like newly created ones.
      const wrapper = check.nextSibling;
      if (
        wrapper?.matches?.("p,div") &&
        !wrapper.attributes.length &&
        [...item.childNodes].every(
          (n) => n === wrapper || n === check || n.matches?.("ul,ol"),
        )
      )
        wrapper.replaceWith(...wrapper.childNodes);
      // A blank parent still needs a line above its indented children.
      if (check.nextSibling?.matches?.("ul,ol")) check.after(el("br"));
    }
  }

  // Treat contiguous inline elements as one paragraph, including standalone page links.
  function blocks(html, allowColumns = true) {
    const t = el("template");
    t.innerHTML = window.safeHTML(html);
    window.AtlasInlineMarks?.render(t.content);
    normalizeLists(t.content);
    const rows = [],
      inline = el("div");
    function flush() {
      if (inline.childNodes.length) {
        rows.push(["p", inline.innerHTML]);
        inline.replaceChildren();
      }
    }
    for (const n of Array.from(t.content.childNodes)) {
      if (n.nodeType === 8) continue;
      const type = n.tagName?.toLowerCase();
      if (
        ![
          "p",
          "div",
          "h1",
          "h2",
          "h3",
          "ul",
          "ol",
          "hr",
          "blockquote",
          "pre",
          "table",
          "figure",
        ].includes(type)
      ) {
        if (
          n.nodeType !== 3 ||
          n.textContent.trim() ||
          inline.childNodes.length
        )
          inline.append(n);
        continue;
      }
      flush();
      if (
        type === "div" &&
        n.dataset.columns &&
        n.children.length === Number(n.dataset.columns) &&
        [...n.childNodes].every(
          (c) =>
            c.nodeType === 1 || (c.nodeType === 3 && !c.textContent.trim()),
        ) &&
        [...n.children].every((c) => c.dataset.column === "true")
      ) {
        if (allowColumns)
          rows.push([
            "columns" + n.dataset.columns,
            n.innerHTML,
            false,
            null,
            ...tints(n),
          ]);
        else
          for (const column of n.children)
            rows.push(...blocks(column.innerHTML, false));
      } else if (type === "ul" || type === "ol") {
        for (const li of n.children) {
          const check = li.hasAttribute("data-task")
            ? li.querySelector(':scope > input[type="checkbox"]')
            : null;
          check?.remove();
          rows.push([
            check || li.hasAttribute("data-task") ? "task" : type,
            li.innerHTML,
            check?.checked,
            type === "ol" && li === n.firstElementChild
              ? n.getAttribute("start")
              : null,
            ...tints(li),
          ]);
        }
      } else {
        const style = tints(n);
        if (type === "table") paint(n);
        rows.push([
          type === "div" ? "p" : type,
          type === "table" ? n.outerHTML : n.innerHTML,
          false,
          null,
          ...style,
        ]);
      }
    }
    flush();
    return rows;
  }

  window.renderEditor = function (host, html, options = {}) {
    host._editorCleanup?.();
    const card = host.closest("dialog");
    const scroller = host.closest(".record-scroll, main");
    host.classList.add("notion-editor");
    host.classList.toggle("ne-readonly", !!options.readonly);
    if (options.readonly) {
      host.innerHTML = window.safeHTML(html);
      window.AtlasInlineMarks?.render(host);
      normalizeLists(host);
      displayLabels(host);
      host.querySelectorAll("table").forEach((table) => {
        const wrap = el("div", "ne-table");
        table.before(wrap);
        wrap.append(table);
      });
      if (options.comment) {
        const life = new AbortController(),
          control = button(
            tr("Commenter"),
            "comment",
            () => {
              if (anchor) {
                control.hidden = true;
                return options.comment(anchor);
              }
            },
            "ne-read-comment",
          );
        let anchor;
        control.hidden = true;
        control.onmousedown = (e) => e.preventDefault();
        host.append(control);
        function showReadComment(node, target) {
          const box = node.getBoundingClientRect?.();
          if (!box) return;
          anchor = target;
          control.hidden = false;
          control.style.left =
            Math.max(6, Math.min(innerWidth - 42, box.right - 30)) + "px";
          control.style.top =
            Math.max(6, Math.min(innerHeight - 42, box.top - 22)) + "px";
        }
        const on = (target, event, handler, capture = false) =>
          target.addEventListener(event, handler, {
            signal: life.signal,
            capture,
          });
        on(document, "selectionchange", () => {
          const sel = getSelection(),
            quote = sel?.toString().trim().slice(0, 240);
          if (
            !quote ||
            !host.contains(sel.anchorNode) ||
            !host.contains(sel.focusNode)
          ) {
            control.hidden = true;
            return;
          }
          showReadComment(sel.getRangeAt(0), { kind: "text", quote });
        });
        function readCell(e) {
          if (
            e.target.closest?.(".ne-read-comment") ||
            getSelection()?.toString()
          )
            return;
          const cell = e.target.closest?.("td,th");
          if (!cell || !host.contains(cell)) {
            control.hidden = true;
            return;
          }
          const [i, y, x] = [
            [...host.querySelectorAll("table")].indexOf(cell.closest("table")),
            cell.parentNode.rowIndex,
            cell.cellIndex,
          ];
          const key =
            cell.dataset.cellId || "legacy-table:" + i + ":" + y + ":" + x;
          showReadComment(cell, {
            kind: "table",
            key,
            quote: (cell.textContent.trim() || tr("Cellule")).slice(0, 240),
          });
        }
        on(host, "pointerover", readCell);
        on(document, "pointerdown", readCell);
        on(document, "scroll", () => (control.hidden = true), true);
        on(window, "resize", () => (control.hidden = true));
        host._editorCleanup = () => {
          life.abort();
          control.remove();
        };
        return { destroy: host._editorCleanup };
      }
      return;
    }
    // The account language can override the initial browser cache before render.
    const types = [
      ["p", tr("Texte"), "T", "text paragraph paragraphe párrafo"],
      [
        "h1",
        tr("Titre 1"),
        "H1",
        "# heading 1 title 1 titre 1 título 1 encabezado 1",
      ],
      [
        "h2",
        tr("Titre 2"),
        "H2",
        "## heading 2 title 2 titre 2 título 2 encabezado 2",
      ],
      [
        "h3",
        tr("Titre 3"),
        "H3",
        "### heading 3 title 3 titre 3 título 3 encabezado 3",
      ],
      [
        "ul",
        tr("Liste à puces"),
        "ul",
        "- bulleted list bullet list puces viñetas",
      ],
      [
        "ol",
        tr("Liste numérotée"),
        "ol",
        "1. numbered list ordered list numérotée numerada",
      ],
      [
        "task",
        tr("Liste de tâches"),
        "task",
        "to-do list todo checklist checkbox case tâches tareas []",
      ],
      ["blockquote", tr("Citation"), "quote", "> quote citation cita"],
      ["pre", tr("Code"), "pre", "snippet extrait código"],
      [
        "hr",
        tr("Séparateur"),
        "hr",
        "divider separator line ligne separador ---",
      ],
      ["table", tr("Tableau"), "table", "grid grille tabla"],
      ...[2, 3, 4, 5].map((n) => [
        "columns" + n,
        tr("{0} colonnes", n),
        "columns",
        n +
          " columns " +
          n +
          " columnas " +
          n +
          "col colonnes layout mise en page multi column multi-column multicolumn multi colonnes multi-colonnes multicolonne multicolumna varias columnas " +
          n +
          " colonnes " +
          n +
          " columnas " +
          n +
          " cols",
      ]),
      ["image", tr("Image"), "image", "photo"],
      [
        "file",
        tr("Fichier"),
        "file",
        "attachment attach upload joindre document archivo adjunto",
      ],
      ["emoji", tr("Emoji"), "emoji", "emoticon émoticône emoticono"],
    ];
    const slashTerms = new Map(
      types.map(([type, label, , aliases]) => [
        type,
        fold([type, label, aliases].join(" ")),
      ]),
    );
    const titleOf = (type) =>
      types.find((item) => item[0] === type)?.[1] || tr("Texte");
    const area = el("div", "ne-blocks"),
      pop = el("div", "ne-pop"),
      blockStatus = el("div", "ne-block-status");
    area.tabIndex = -1;
    area.setAttribute("role", "group");
    area.setAttribute("aria-label", tr("Blocs"));
    blockStatus.setAttribute("role", "status");
    pop.hidden = true;
    host.replaceChildren(area, pop, blockStatus);
    const life = new AbortController();
    function listen(target, event, handler, capture = false) {
      target?.addEventListener(event, handler, {
        signal: life.signal,
        capture,
      });
    }
    let panel, drag, saved, frame, lastBody, dismissed;
    let blockSelection, blockPointer, extendBlocks, skipBlockClick;
    const tools = el("div", "ne-row-tools");
    const plus = button(tr("Ajouter un bloc"), "plus", null, "ne-plus");
    const grip = button(tr("Actions du bloc"), "grip", null, "ne-grip");
    grip.title = tr("Cliquer pour sélectionner, glisser pour déplacer");
    grip.draggable = true;
    plus.tabIndex = grip.tabIndex = -1;
    plus.setAttribute("aria-haspopup", "menu");
    grip.setAttribute("aria-haspopup", "menu");
    tools.append(plus, grip);

    function make(
      type,
      value = "",
      before = null,
      checked = false,
      start = null,
      ink = "",
      bg = "",
      parent = before?.parentElement || area,
    ) {
      const row = el("div", "ne-row");
      row.dataset.type = type;
      paint(row, ink, bg);
      if (type === "ol" && start != null) {
        row.dataset.start = start;
        row.style.counterSet = "ne-list " + Number(start);
        row.style.counterIncrement = "none";
      }
      row.append(tools.cloneNode(true));
      if (type === "task") {
        const check = el("input", "ne-check", tr("Terminer la tâche"));
        check.type = "checkbox";
        check.checked = !!checked;
        row.append(check);
      }
      const tag = ["h1", "h2", "h3", "pre", "blockquote", "figure"].includes(
        type,
      )
        ? type
        : "div";
      const body = el(tag, "ne-content");
      row.body = body;
      // All input markup arrives through blocks(), from a sanitized clone or from a text node.
      body.innerHTML = type === "hr" ? "<hr>" : value;
      if (value.includes("data-atlas-label")) displayLabels(body);
      if (type.startsWith("columns")) {
        const n = Number(type.slice(-1));
        const values = [...body.children].map((c) => c.innerHTML);
        body.replaceChildren();
        body.className = "ne-columns";
        body.dataset.columns = n;
        for (let i = 0; i < n; i++) {
          const column = el("div", "ne-column", tr("Colonne {0}", i + 1));
          column.setAttribute("role", "group");
          body.append(column);
          const parts = blocks(values[i] || "", false);
          if (!parts.length) parts.push(["p", ""]);
          for (const [t, v, done, num, ink, bg] of parts)
            make(t, v, null, done, num, ink, bg, column);
        }
      } else if (type === "table") {
        body.classList.add("ne-table");
        if (!body.firstElementChild) {
          body.innerHTML =
            "<table><tbody><tr><th></th><th></th><th></th></tr>" +
            "<tr><td></td><td></td><td></td></tr>".repeat(2) +
            "</tbody></table>";
        }
        body.querySelectorAll("td, th, caption").forEach(editCell);
        if (tableState(row)) {
          const menuButton = button(
            tr("Actions du tableau"),
            "more",
            null,
            "ne-table-action",
          );
          menuButton.setAttribute("aria-haspopup", "menu");
          menuButton.tabIndex = -1;
          row.append(menuButton);
          initHandles(row);
        }
      } else if (type !== "hr") {
        body.contentEditable = "true";
        body.setAttribute("role", "textbox");
        body.setAttribute("aria-multiline", "true");
        body.setAttribute("aria-label", titleOf(type));
        if (type === "p") {
          body.dataset.placeholder =
            (parent.classList.contains("ne-column")
              ? parent.getAttribute("aria-label")
              : null) ||
            options.placeholder ||
            tr("Écrivez ou tapez / pour insérer un bloc");
          body.setAttribute("aria-placeholder", body.dataset.placeholder);
          body.toggleAttribute("data-empty", empty(row));
        }
      }
      body.querySelectorAll('input[type="checkbox"]').forEach((check) => {
        check.disabled = false;
        check.setAttribute("aria-label", tr("Terminer la tâche"));
      });
      row.append(body);
      parent.insertBefore(row, before);
      return row;
    }
    function editCell(cell) {
      cell.contentEditable = "true";
      cell.setAttribute(
        "aria-label",
        cell.tagName === "TH" ? tr("En-tête") : tr("Cellule"),
      );
    }
    function serialize(parent = area) {
      const out = [];
      let list = "";
      for (const row of parent.children) {
        const type = row.dataset.type;
        const nextList = listType(type) ? (type === "ol" ? "ol" : "ul") : "";
        if (list !== nextList || row.hasAttribute("data-start")) {
          if (list) out.push("</" + list + ">");
          if (nextList)
            out.push(
              "<" +
                nextList +
                (row.hasAttribute("data-start")
                  ? ' start="' + Number(row.dataset.start) + '"'
                  : "") +
                ">",
            );
          list = nextList;
        }
        if (!type.startsWith("columns") && row.clean == null)
          row.clean = window.safeHTML(row.body.innerHTML);
        const value = row.clean;
        const tint = ["ink", "bg"]
          .filter((k) => Object.hasOwn(tones, row.dataset[k]))
          .map((k) => " data-" + k + '="' + row.dataset[k] + '"')
          .join("");
        if (type.startsWith("columns")) {
          out.push(
            '<div data-columns="' + row.body.dataset.columns + '"' + tint + ">",
          );
          for (const column of row.body.children)
            out.push('<div data-column="true">', serialize(column), "</div>");
          out.push("</div>");
        } else if (type === "hr") out.push("<hr" + tint + ">");
        else if (type === "table")
          out.push(tint ? value.replace(/^<table\b/, "<table" + tint) : value);
        else if (type === "task") {
          out.push(
            '<li data-task="true"' +
              tint +
              '><input type="checkbox"' +
              (row.querySelector(".ne-check").checked ? " checked" : "") +
              " disabled>",
            value,
            "</li>",
          );
        } else {
          const tag = list ? "li" : type;
          out.push("<" + tag + tint + ">", value, "</" + tag + ">");
        }
      }
      if (list) out.push("</" + list + ">");
      return out.join("");
    }
    function emit(row) {
      if (row) {
        row.clean = null;
        row.body.toggleAttribute("data-empty", empty(row));
      }
      options.change?.(serialize());
    }
    for (const [type, value, checked, start, ink, bg] of blocks(html)) {
      const row = make(type, value, null, checked, start, ink, bg);
      // Imported blocks have already passed through safeHTML. Only re-parse changed rows.
      row.clean = type === "hr" ? "<hr>" : value;
    }
    if (!area.firstChild) make("p");

    function currentRange(body) {
      const s = getSelection();
      if (
        !s?.rangeCount ||
        !body?.contains(s.anchorNode) ||
        !body.contains(s.focusNode)
      )
        return null;
      return s.getRangeAt(0).cloneRange();
    }
    function setRange(body, range) {
      if (
        !area.contains(body) ||
        !body.contains(range.startContainer) ||
        !body.contains(range.endContainer)
      )
        return;
      clearBlocks();
      body.focus({ preventScroll: true });
      const sel = getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      saved = range.cloneRange();
      lastBody = body;
    }
    function edge(body, end) {
      const range = document.createRange();
      range.selectNodeContents(body);
      range.collapse(!end);
      return range;
    }
    function focus(row, end = true) {
      if (!row) return;
      clearBlocks();
      const body =
        end &&
        (row.dataset.type === "table" ||
          row.body?.classList.contains("ne-columns"))
          ? [...row.querySelectorAll('[contenteditable="true"]')].at(-1)
          : row.querySelector('[contenteditable="true"]');
      if (!body) {
        row.querySelector(".ne-grip").focus();
        return;
      }
      setRange(body, edge(body, end));
      body.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function focusEnd() {
      if (life.signal.aborted) return;
      let last = area.lastElementChild;
      if (
        !last ||
        ["table", "hr", "figure"].includes(last.dataset.type) ||
        last.body.classList.contains("ne-columns")
      )
        last = make("p");
      focus(last);
    }
    function empty(row) {
      return (
        !row.body.classList.contains("ne-columns") &&
        !["hr", "table", "figure"].includes(row.dataset.type) &&
        !row.body.textContent &&
        !row.body.querySelector("img, a[data-file], input")
      );
    }

    function clearBlocks() {
      if (!blockSelection) return;
      for (const row of blockSelection.rows)
        row.removeAttribute("data-block-selected");
      blockSelection = null;
      extendBlocks = false;
      blockStatus.textContent = "";
    }
    function topBlock(row) {
      return row.closest(".ne-column")?.parentElement.closest(".ne-row") || row;
    }
    function blockSpan(anchor, end) {
      if (!area.contains(anchor) || !area.contains(end)) return null;
      let first = anchor,
        last = end;
      if (first.parentElement !== last.parentElement) {
        first = topBlock(first);
        last = topBlock(last);
      }
      const siblings = [...first.parentElement.children];
      const a = siblings.indexOf(first),
        b = siblings.indexOf(last);
      return {
        anchor,
        end: last,
        rows: siblings.slice(Math.min(a, b), Math.max(a, b) + 1),
      };
    }
    function selectBlocks(anchor, end = anchor) {
      const span = blockSpan(anchor, end);
      if (!span) return;
      const selected = new Set(span.rows);
      const previous = new Set(blockSelection?.rows);
      for (const row of previous) {
        if (!selected.has(row)) row.removeAttribute("data-block-selected");
      }
      for (const row of span.rows) {
        if (!previous.has(row)) row.setAttribute("data-block-selected", "");
      }
      blockSelection = span;
      extendBlocks = false;
      blockStatus.textContent =
        span.rows.length === 1
          ? tr("Bloc sélectionné")
          : tr("{0} blocs sélectionnés", span.rows.length);
      clearGrid();
      close();
      releaseCaret();
      getSelection()?.removeAllRanges();
      saved = null;
      area.focus({ preventScroll: true });
    }
    function boundaryRow(container, offset, start) {
      const node = container.nodeType === 1 ? container : container.parentElement;
      if (node === area || node.classList.contains("ne-column")) {
        const row = node.childNodes[offset - (start ? 0 : 1)];
        return row?.classList?.contains("ne-row") ? row : null;
      }
      return node.closest(".ne-row");
    }
    function contentAtEdge(row, node, offset, before) {
      if (empty(row)) return false;
      const part = document.createRange();
      part.selectNodeContents(row.body);
      const side = part.comparePoint(node, offset);
      if (side) return before ? side > 0 : side < 0;
      if (before) part.setEnd(node, offset);
      else part.setStart(node, offset);
      const fragment = part.cloneContents();
      return !!(
        fragment.textContent.replace(/\u200b/g, "").length ||
        fragment.querySelector("img, hr, br, input")
      );
    }
    function selectCompleteNativeBlocks(allowSingle = false) {
      const selection = getSelection();
      if (
        !selection?.rangeCount ||
        selection.isCollapsed ||
        !area.contains(selection.anchorNode) ||
        !area.contains(selection.focusNode)
      )
        return false;
      const range = selection.getRangeAt(0),
        start = boundaryRow(range.startContainer, range.startOffset, true),
        end = boundaryRow(range.endContainer, range.endOffset, false);
      if (!start || !end) return false;
      const { rows } = blockSpan(start, end);
      // Keep ordinary text selection inside a single editing surface.
      if (start === end && currentRange(start.body) && !allowSingle) return false;
      if (
        contentAtEdge(rows[0], range.startContainer, range.startOffset, true) ||
        contentAtEdge(rows.at(-1), range.endContainer, range.endOffset, false)
      )
        return false;
      const forward =
        selection.anchorNode === range.startContainer &&
        selection.anchorOffset === range.startOffset;
      selectBlocks(forward ? start : end, forward ? end : start);
      return true;
    }

    function blockAtPointer(e, scope = area) {
      const near = e.target.closest?.(".ne-row");
      if (area.contains(near)) return near;
      let candidate, distance = Infinity;
      for (const row of scope.children) {
        const box = row.getBoundingClientRect();
        const gap = Math.max(box.top - e.clientY, e.clientY - box.bottom, 0);
        if (gap < distance) {
          candidate = row;
          distance = gap;
        }
      }
      return candidate;
    }
    function caretAtPointer(e) {
      const position = document.caretPositionFromPoint?.(e.clientX, e.clientY);
      if (position) {
        const range = document.createRange();
        range.setStart(position.offsetNode, position.offset);
        range.collapse(true);
        return range;
      }
      return document.caretRangeFromPoint?.(e.clientX, e.clientY);
    }
    function startBlockPointer(e) {
      skipBlockClick = false;
      if (e.button !== 0) return;
      const handle = e.target.closest(".ne-grip"),
        row = e.target.closest(".ne-row");
      if (row && ((handle && e.shiftKey) || (blockSelection && (e.shiftKey || extendBlocks)))) {
        if (e.pointerType !== "touch") e.preventDefault();
        return;
      }
      if (e.pointerType === "touch" || e.shiftKey) return;
      if (e.target.closest("button, input, a, img, td, th, caption, .ne-table")) return;
      const anchor = row || blockAtPointer(e);
      if (!anchor) return;
      const body = e.target.closest('[contenteditable="true"]');
      const caret = body && caretAtPointer(e);
      const box = caret?.getBoundingClientRect?.();
      const whitespace = !body || (box?.height && Math.abs(e.clientX - box.left) > 8);
      blockPointer = { anchor, caret, whitespace, id: e.pointerId, x: e.clientX, y: e.clientY };
    }
    function trackBlockPointer(e) {
      const pointer = blockPointer;
      if (!pointer || e.pointerId !== pointer.id) return;
      if (Math.hypot(e.clientX - pointer.x, e.clientY - pointer.y) >= 5)
        pointer.moved = true;
      if (!pointer.moved || !pointer.whitespace) return;
      const parent = pointer.anchor.parentElement;
      const bounds = parent.getBoundingClientRect();
      const row = blockAtPointer(e, e.clientX >= bounds.left && e.clientX <= bounds.right ? parent : area);
      if (!row || (row === pointer.anchor && !pointer.selecting)) return;
      e.preventDefault();
      pointer.selecting = true;
      if (pointer.end !== row) {
        pointer.end = row;
        selectBlocks(pointer.anchor, row);
      }
    }
    function selectTextDrag(pointer, end, e) {
      const start = pointer.caret,
        finish = caretAtPointer(e);
      if (!start || !finish || !area.contains(start.startContainer) || !area.contains(finish.startContainer))
        return false;
      const span = blockSpan(pointer.anchor, end);
      if (!span || span.rows.length < 2) return false;
      // Some engines stop a native range at the edge of its contenteditable.
      // Use the pointer's actual endpoints to identify fully covered siblings.
      const forward = span.end === span.rows.at(-1);
      const first = forward ? span.rows[0] : span.rows.at(-1),
        last = span.end;
      if (contentAtEdge(first, start.startContainer, start.startOffset, forward)) return false;
      if (contentAtEdge(last, finish.startContainer, finish.startOffset, !forward)) {
        if (contentAtEdge(last, finish.startContainer, finish.startOffset, forward)) return false;
        end = forward ? last.previousElementSibling : last.nextElementSibling;
      }
      selectBlocks(pointer.anchor, end);
      return true;
    }
    function releaseBlockPointer(e) {
      const pointer = blockPointer;
      if (!pointer || e.pointerId !== pointer.id) return;
      blockPointer = null;
      if (e.type === "pointercancel" || !pointer.moved) return;
      const end = blockAtPointer(e, pointer.anchor.parentElement || area);
      skipBlockClick = pointer.selecting || selectCompleteNativeBlocks() || (end === pointer.anchor
        ? selectCompleteNativeBlocks(true)
        : end && selectTextDrag(pointer, end, e));
      if (!skipBlockClick) updateEditorSelection();
    }

    // One floating surface follows the selection or block within the visible keyboard viewport.
    function close() {
      panel?.row.classList.remove("ne-open");
      panel = null;
      pop.hidden = true;
      pop.replaceChildren();
    }
    function place() {
      if (!panel) return;
      const view = window.visualViewport;
      const x = view?.offsetLeft || 0,
        y = view?.offsetTop || 0;
      const right = x + (view?.width || innerWidth) - 8;
      const bottom = y + (view?.height || innerHeight) - 8;
      const header = card
        ? null
        : host.closest("main")?.querySelector("header");
      const viewport = scroller?.getBoundingClientRect();
      const top = Math.max(
        y + 8,
        (header?.getBoundingClientRect().bottom || 0) + 4,
        (viewport?.top || 0) + 4,
      );
      const box = panel.anchor?.getBoundingClientRect?.();
      const rect =
        box && (box.width || box.height)
          ? box
          : panel.row.body.getBoundingClientRect();
      if (
        !area.contains(panel.row) ||
        (rect.height &&
          (rect.bottom < top || rect.top > bottom) &&
          !(panel.anchor?.nodeType === 1 && header?.contains(panel.anchor)) &&
          panel.kind !== "link")
      )
        return close();
      const above = rect.top - top - 7,
        below = bottom - rect.bottom - 7;
      const preferTop = ["format", "link", "colors", "url"].includes(
        panel.kind,
      );
      const needed = panel.kind === "colors" ? 250 : 56;
      const avoidSelection =
        panel.kind === "format" &&
        window.matchMedia?.("(pointer:coarse)")?.matches;
      const up = preferTop
        ? (!avoidSelection && above >= needed) ||
          (below < needed && above > below)
        : below < 240 && above > below;
      pop.style.maxWidth = Math.max(0, right - x - 8) + "px";
      pop.style.maxHeight =
        Math.max(
          0,
          Math.min(356, bottom - top, Math.max(96, up ? above : below)),
        ) + "px";
      const left = preferTop
        ? rect.left + (rect.width - pop.offsetWidth) / 2
        : rect.left;
      const target = up ? rect.top - pop.offsetHeight - 7 : rect.bottom + 7;
      const besideGrip =
        panel.anchor?.classList?.contains("ne-grip") &&
        !window.matchMedia?.("(max-width: 780px), (pointer: coarse)")?.matches;
      pop.style.left =
        Math.max(
          x + 8,
          Math.min(besideGrip ? rect.right + 4 : left, right - pop.offsetWidth),
        ) + "px";
      pop.style.top =
        Math.max(top, Math.min(target, bottom - pop.offsetHeight)) + "px";
    }
    function queuePlace(e) {
      if (!panel || e?.target === pop || frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    }
    function show(kind, row, anchor, label) {
      close();
      panel = { kind, row, anchor, index: 0 };
      if (kind !== "format") row.classList.add("ne-open");
      pop.className = "ne-pop ne-" + kind;
      pop.setAttribute(
        "role",
        kind === "format" ? "toolbar" : kind === "link" ? "dialog" : "menu",
      );
      pop.setAttribute("aria-label", label);
      pop.hidden = false;
      pop.scrollTop = 0;
      pop.scrollLeft = 0;
    }
    function highlight(index, moveFocus) {
      const buttons = pop.querySelectorAll("button:not(:disabled)");
      if (!panel || !buttons.length) return;
      index = (index + buttons.length) % buttons.length;
      panel.index = index;
      for (const b of buttons)
        b.classList.toggle("ne-selected", b === buttons[index]);
      const b = buttons[index];
      if (moveFocus) b.focus({ preventScroll: true });
      if (b.offsetTop < pop.scrollTop) pop.scrollTop = b.offsetTop;
      if (b.offsetTop + b.offsetHeight > pop.scrollTop + pop.clientHeight)
        pop.scrollTop = b.offsetTop + b.offsetHeight - pop.clientHeight;
    }
    const hints = new Map([
      [tr("Titre 1"), "#"],
      [tr("Titre 2"), "##"],
      [tr("Titre 3"), "###"],
      [tr("Liste à puces"), "-"],
      [tr("Liste numérotée"), "1."],
      [tr("Liste de tâches"), "[]"],
      [tr("Citation"), ">"],
      [tr("Code"), "```"],
      [tr("Séparateur"), "---"],
      [tr("Dupliquer"), "⌘ D"],
      [tr("Monter"), "⇧ ⌘ ↑"],
      [tr("Descendre"), "⇧ ⌘ ↓"],
    ]);
    function backRow(label, run) {
      const b = button(tr("Retour · {0}", label), "", run, "ne-return");
      b.innerHTML =
        '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="m15 5-7 7 7 7"/></svg>';
      b.append(document.createTextNode(label));
      panel.back = run;
      pop.append(b);
    }
    function menu(row, anchor, label, entries, slash = false, back = null) {
      show("menu", row, anchor, label);
      panel.slash = slash;
      const title = el("div", "ne-label");
      title.textContent = label;
      if (back) backRow(label, back);
      else pop.append(title);
      for (const [name, symbol, run, cls, checked] of entries) {
        const b = button(
          name,
          "",
          () => {
            close();
            if (blockSelection) area.focus({ preventScroll: true });
            run();
          },
          cls,
        );
        b.setAttribute("role", "menuitem");
        const glyph = el("span", "ne-symbol");
        glyph.innerHTML = icon(symbol);
        b.append(glyph, document.createTextNode(name));
        if (hints.has(name)) {
          const hint = el("kbd");
          hint.textContent = hints
            .get(name)
            .replace(
              "⌘",
              /Mac|iPad|iPhone/.test(navigator.platform) ? "⌘" : "Ctrl",
            );
          b.append(hint);
        }
        if (name === tr("Dupliquer") || name === tr("Supprimer"))
          b.classList.add("ne-separated");
        if (
          name === tr("Transformer en…") ||
          name === tr("Ajouter en dessous") ||
          name === tr("Couleur et fond")
        )
          b.classList.add("ne-submenu");
        if (b.classList.contains("ne-submenu"))
          b.setAttribute("aria-haspopup", "menu");
        if (typeof checked === "boolean") {
          b.setAttribute("role", "menuitemcheckbox");
          b.setAttribute("aria-checked", String(checked));
          if (checked) b.insertAdjacentHTML("beforeend", icon("ok"));
        }
        pop.append(b);
      }
      place();
      highlight(back ? 1 : 0, !slash);
    }
    function convert(row, type) {
      if (row.dataset.type === type) {
        focus(row);
        emit(row);
        return;
      }
      const n = make(type, row.body.innerHTML, row, false, null, ...tints(row));
      row.remove();
      focus(n);
      emit();
    }
    function insert(row, type, value = "") {
      const replace = empty(row);
      const n = make(
        type,
        value,
        row.nextSibling,
        false,
        null,
        "",
        "",
        row.parentNode,
      );
      if (replace) row.remove();
      focus(
        type === "hr"
          ? make("p", "", n.nextSibling, false, null, "", "", n.parentNode)
          : n,
        false,
      );
      emit();
      return n;
    }
    function move(row, up) {
      const sibling = up ? row.previousElementSibling : row.nextElementSibling;
      if (!sibling) return;
      row.parentElement.insertBefore(row, up ? sibling : sibling.nextSibling);
      focus(row);
      emit();
    }
    // A table's text stays in native editable cells. Only structural edits use
    // this small undo stack, and only while the matching snapshot is current.
    const tableEdits = new WeakMap();
    // Selection handles are siblings of the editable table. They never enter
    // serialized content, clipboard HTML or the table-specific undo history.
    let grid,
      gesture,
      hoverCell,
      gripClick = false,
      extendMode = false;
    const tableMarkup = (row) =>
      row.body.innerHTML.replace(/<t[dh]\b[^>]*>/gi, (tag) =>
        tag.replace(/ (?:aria-selected|data-drop)="true"/g, ""),
      );
    const sameTable = (a, b) =>
      a && b && a.closest("table") === b.closest("table");
    const cellAt = (e) => e.target.closest?.("td,th");
    const coords = (c) => [c.parentElement.rowIndex, c.cellIndex];
    const cellAttrs = [
      "ink",
      "bg",
      "bold",
      "italic",
      "underline",
      "strike",
      "cellId",
    ];
    function commentCell(cell, selection) {
      if (!options.comment || !cell?.isConnected) return;
      if (!cell.dataset.cellId) {
        cell.dataset.cellId = crypto.randomUUID();
        emit(cell.closest(".ne-row"));
      }
      const [y, x] = coords(cell);
      close();
      return options.comment({
        kind: "table",
        key: cell.dataset.cellId,
        quote: (
          selection ||
          cell.textContent.trim() ||
          tr("Ligne {0}", y + 1) + " · " + tr("Colonne {0}", x + 1)
        ).slice(0, 240),
      });
    }
    function commentSelection(body, range) {
      const quote = range.toString().trim().slice(0, 240);
      if (!quote || !options.comment) return;
      dismissed = range.cloneRange();
      close();
      if (body.matches("td,th")) return commentCell(body, quote);
      return options.comment({ kind: "text", quote });
    }
    function clearGrid() {
      for (const cell of grid?.cells || [])
        cell.removeAttribute("aria-selected");
      grid = null;
      extendMode = false;
    }
    function selectGrid(start, end = start, axis = "cell") {
      if (!sameTable(start, end)) return;
      const row = start.closest(".ne-row");
      if (!row?.querySelector(".ne-table-action")) return;
      const table = start.closest("table"),
        [r, c] = coords(start),
        [y, x] = coords(end);
      const top = axis === "column" ? 0 : Math.min(r, y),
        bottom = axis === "column" ? table.rows.length - 1 : Math.max(r, y),
        left = axis === "row" ? 0 : Math.min(x, c),
        right =
          axis === "row" ? table.rows[0].cells.length - 1 : Math.max(x, c);
      clearGrid();
      const cells = [];
      for (let i = top; i <= bottom; i++)
        for (let j = left; j <= right; j++) {
          const cell = table.rows[i].cells[j];
          cell.setAttribute("aria-selected", "true");
          cells.push(cell);
        }
      grid = { row, table, start, end, axis, top, bottom, left, right, cells };
      getSelection()?.removeAllRanges();
      close();
      hoverCell = end;
      positionCellAction();
    }
    function gridEdit(edit) {
      if (!grid || !area.contains(grid.start)) return;
      const { row, start } = grid;
      const h = tableHistory(row) || { undo: [] };
      const previous = tableSnapshot(row, start);
      edit(grid);
      if (previous.html !== tableMarkup(row)) {
        saveTableChange(row, h, previous);
        emit(row);
      }
    }
    function formatGrid(mark, value) {
      gridEdit(({ cells }) => {
        for (const c of cells) {
          if (mark === "clear") {
            paint(c);
            for (const k of ["bold", "italic", "underline", "strike"])
              delete c.dataset[k];
            for (const n of c.querySelectorAll(
              "b,strong,em,i,s,strike,u,code,mark,span[data-ink],span[data-bg]",
            ))
              n.replaceWith(...n.childNodes);
          } else if (value) c.dataset[mark] = value;
          else delete c.dataset[mark];
        }
      });
      if (mark !== "ink" && mark !== "bg") gridBar();
    }
    function gridBar() {
      if (!grid) return;
      const { row, cells, end } = grid;
      show("format", row, end, tr("Mise en forme"));
      panel.grid = true;
      const selection = el("span", "ne-cell-total");
      selection.textContent = cells.length;
      selection.title = tr("{0} cellules", cells.length);
      pop.append(selection);
      const extend = button(tr("Étendre la sélection"), "extend", () => {
        extendMode = !extendMode;
        extend.setAttribute("aria-pressed", String(extendMode));
      });
      extend.setAttribute("aria-pressed", String(extendMode));
      pop.append(extend);
      for (const [command, label, symbol] of [
        ["bold", tr("Gras"), "<b>B</b>"],
        ["italic", tr("Italique"), "<i>I</i>"],
        ["underline", tr("Souligné"), "<u>U</u>"],
        ["strike", tr("Barré"), "<s>S</s>"],
      ]) {
        const enabled = cells.every((c) => c.dataset[command]);
        const b = button(label, symbol, () => formatGrid(command, !enabled));
        b.setAttribute("aria-pressed", String(enabled));
        pop.append(b);
      }
      pop.append(
        button(tr("Couleur et fond"), "palette", () =>
          blockTints(row, end, cells),
        ),
        button(tr("Effacer la mise en forme"), "clear", () =>
          formatGrid("clear"),
        ),
      );
      if (options.comment && cells.length === 1)
        pop.append(button(tr("Commenter"), "comment", () => commentCell(end)));
      pop.append(button(tr("Actions du tableau"), "more", () => cellMenu(end)));
      place();
    }
    function moveGrid(target, origin) {
      if (!grid || !sameTable(grid.start, target)) return;
      const { start, end, table, axis, top, bottom, right, left } = grid;
      const [y, x] = coords(target),
        [oy, ox] = coords(origin);
      const dy =
        axis === "column"
          ? 0
          : Math.min(table.rows.length - 1 - bottom, Math.max(-top, y - oy));
      const dx =
        axis === "row"
          ? 0
          : Math.min(
              table.rows[0].cells.length - 1 - right,
              Math.max(-left, x - ox),
            );
      if (!dx && !dy) return;
      const get = (r, c) => table.rows[r].cells[c],
        move = (c) => get(coords(c)[0] + dy, coords(c)[1] + dx);
      // Reorder whole axes. For a translated rectangle, move displaced
      // values into the vacated slots, including overlapping selections.
      const assignments = new Map();
      if (axis !== "cell") {
        const rows = axis === "row",
          size = rows ? table.rows.length : table.rows[0].cells.length;
        const order = Array.from({ length: size }, (_, i) => i);
        const first = rows ? top : left,
          last = rows ? bottom : right;
        const moved = order.splice(first, last - first + 1);
        order.splice(first + (rows ? dy : dx), 0, ...moved);
        for (let i = 0; i < order.length; i++) {
          if (i === order[i]) continue;
          for (
            let j = 0;
            j < (rows ? table.rows[0].cells.length : table.rows.length);
            j++
          )
            assignments.set(
              rows ? get(i, j) : get(j, i),
              rows ? get(order[i], j) : get(j, order[i]),
            );
        }
      } else {
        const selected = new Set(grid.cells);
        for (const cell of selected) {
          const dest = move(cell);
          assignments.set(dest, cell);
          if (selected.has(dest)) continue;
          let [r, c] = coords(cell);
          while (selected.has(table.rows[r - dy]?.cells[c - dx])) {
            r -= dy;
            c -= dx;
          }
          assignments.set(get(r, c), dest);
        }
      }
      gridEdit(() => {
        const payload = [...assignments].map(([dest, source]) => [
          dest,
          [...source.childNodes],
          { ...source.dataset },
        ]);
        for (const [dest, nodes, attrs] of payload) {
          dest.replaceChildren(...nodes);
          for (const k of cellAttrs) {
            if (Object.hasOwn(attrs, k)) dest.dataset[k] = attrs[k];
            else delete dest.dataset[k];
          }
        }
      });
      selectGrid(move(start), move(end), axis);
      grid.end.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function initHandles(row) {
      for (const [kind, title, icon] of [
        ["row", tr("Sélectionner ou déplacer la ligne"), "grip"],
        ["column", tr("Sélectionner ou déplacer la colonne"), "grip"],
        ["cell", tr("Sélectionner ou déplacer les cellules"), "move"],
        ...(options.comment
          ? [["comment", tr("Commenter la cellule"), "comment"]]
          : []),
      ]) {
        const b = button(
          title,
          icon,
          () => {
            if (gripClick) {
              gripClick = false;
              return;
            }
            if (!row.contains(row.actionCell)) return;
            if (kind === "comment") return commentCell(row.actionCell);
            selectGrid(row.actionCell, row.actionCell, kind);
            gridBar();
          },
          "ne-cell-handle",
        );
        b.dataset.handle = kind;
        b.hidden = true;
        b.tabIndex = -1;
        row.append(b);
      }
    }
    function startGrid(e) {
      if (e.button !== 0 || e.defaultPrevented || extendBlocks) return;
      gripClick = false;
      const grip = e.target.closest(".ne-cell-handle");
      const cell = grip ? grip.closest(".ne-row").actionCell : cellAt(e);
      if (!cell?.closest(".ne-row")?.querySelector(".ne-table-action")) return;
      const axis = grip?.dataset.handle || "cell";
      if (axis === "comment") return;
      if (extendMode && grid && sameTable(grid.start, cell)) {
        e.preventDefault();
        selectGrid(grid.start, cell, grid.axis);
        gesture = {
          id: e.pointerId,
          grip,
          axis: grid.axis,
          cell,
          start: grid.start,
          shift: true,
          hit: cell,
        };
        return;
      }
      if (grip || (e.shiftKey && sameTable(grid?.start || lastBody, cell))) {
        e.preventDefault();
        if (e.shiftKey && sameTable(grid?.start || lastBody, cell))
          selectGrid(grid?.start || lastBody, cell, axis);
        else if (!grid?.cells.includes(cell) || grid.axis !== axis)
          selectGrid(cell, cell, axis);
        if (grip) grip.setPointerCapture?.(e.pointerId);
      } else {
        clearGrid();
        if (e.pointerType === "touch") return;
      }
      gesture = {
        id: e.pointerId,
        grip,
        axis,
        cell,
        start: (!grip && e.shiftKey && grid?.start) || cell,
        shift: e.shiftKey,
        hit: cell,
      };
    }
    function trackGrid(e) {
      if (!gesture || gesture.id !== e.pointerId) return;
      const { cell, grip, axis, start } = gesture;
      if (grip || gesture.moved) {
        const wrap = cell.closest(".ne-table"),
          rect = wrap.getBoundingClientRect();
        if (rect.width > 0) {
          if (e.clientX < rect.left + 22) wrap.scrollLeft -= 16;
          else if (e.clientX > rect.right - 22) wrap.scrollLeft += 16;
        }
      }
      const hit =
        grip || !cellAt(e)
          ? document.elementFromPoint?.(e.clientX, e.clientY)?.closest("td,th")
          : cellAt(e);
      if (!sameTable(hit, cell) || hit === gesture.hit) return;
      gesture.hit.removeAttribute("data-drop");
      gesture.hit = hit;
      if (!grip || gesture.shift) {
        selectGrid(start, hit, axis);
      } else {
        hit.dataset.drop = "true";
        close();
      }
      e.preventDefault();
      gesture.moved = true;
    }
    function releaseGrid(e) {
      if (!gesture || gesture.id !== e.pointerId) return;
      const { grip, cell, hit, moved, shift } = gesture;
      gesture = null;
      hit.removeAttribute("data-drop");
      if (e.type === "pointercancel") return;
      if (grip) gripClick = true;
      if (grip && moved && !shift) moveGrid(hit, cell);
      if (grid && (grip || moved || shift)) {
        grid.end.focus({ preventScroll: true });
        getSelection()?.removeAllRanges();
        gridBar();
      }
    }
    function gridKey(e) {
      const k = e.key.toLowerCase(),
        mod = e.ctrlKey || e.metaKey;
      const current =
        grid?.end || (e.target.matches("td,th") ? e.target : null);
      if (!current?.closest(".ne-row")?.querySelector(".ne-table-action"))
        return false;
      if (
        e.shiftKey &&
        !mod &&
        ["arrowdown", "arrowup", "arrowleft", "arrowright"].includes(k)
      ) {
        const [y, x] = coords(current);
        const next =
          current.closest("table").rows[
            y + (k === "arrowdown" ? 1 : k === "arrowup" ? -1 : 0)
          ]?.cells[x + (k === "arrowright" ? 1 : k === "arrowleft" ? -1 : 0)];
        if (next) {
          selectGrid(grid?.start || current, next, grid?.axis || "cell");
          next.scrollIntoView({ block: "nearest", inline: "nearest" });
          gridBar();
        }
      } else if (!grid) return false;
      else if (k === "escape") {
        clearGrid();
        close();
        focusCell(current);
      } else if (mod && ["b", "i", "u"].includes(k)) {
        const mark = { b: "bold", i: "italic", u: "underline" }[k];
        formatGrid(mark, !grid.cells.every((c) => c.dataset[mark]));
      } else if (["backspace", "delete"].includes(k))
        gridEdit(({ cells }) => cells.forEach((c) => c.replaceChildren()));
      else if (
        k === "enter" ||
        k === "tab" ||
        k.startsWith("arrow") ||
        (!mod && k.length === 1)
      ) {
        clearGrid();
        close();
        focusCell(current, true);
        if (k === "enter") {
          e.stopPropagation();
          e.preventDefault();
          return true;
        }
        return false;
      } else return false;
      e.stopPropagation();
      e.preventDefault();
      return true;
    }

    function focusCell(cell, end = false) {
      setRange(cell, edge(cell, end));
      cell.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    function tableState(row, cell) {
      const table = row.body.querySelector("table");
      if (!table || table.querySelector("table")) return;
      const rows = [...table.rows],
        width = rows[0]?.cells.length;
      // Do not guess the logical coordinates in irregular or merged imports.
      if (
        !width ||
        rows.some(
          (r) =>
            r.cells.length !== width ||
            [...r.cells].some((c) => c.rowSpan !== 1 || c.colSpan !== 1),
        )
      )
        return;
      const active =
        cell && table.contains(cell) && cell.matches("td, th")
          ? cell
          : rows[0].cells[0];
      const isHead = (c) => c.tagName === "TH";
      const headRow =
        [...rows[0].cells].every(isHead) &&
        !(width === 1 && rows[0].cells[0].scope === "row");
      const headCol =
        rows.every((r) => isHead(r.cells[0])) &&
        !(rows.length === 1 && headRow && rows[0].cells[0].scope !== "row");
      const regular = rows.every((r, y) =>
        [...r.cells].every(
          (c, x) =>
            isHead(c) === ((headRow && y === 0) || (headCol && x === 0)),
        ),
      );
      return { table, rows, width, active, headRow, headCol, regular };
    }
    function tableSnapshot(row, cell) {
      return {
        html: tableMarkup(row),
        y: cell.parentElement.rowIndex,
        x: cell.cellIndex,
      };
    }
    function tableHistory(row) {
      const h = tableEdits.get(row);
      return h && h.current === tableMarkup(row) ? h : null;
    }
    function restoreTable(row, cell, redo) {
      const h = tableHistory(row);
      const old = (redo ? h?.redo : h?.undo)?.pop();
      if (!old) return false;
      (redo ? h.undo : h.redo).push(tableSnapshot(row, cell));
      clearGrid();
      row.body.innerHTML = window.safeHTML(old.html);
      displayLabels(row.body);
      row.body.querySelectorAll("td, th, caption").forEach(editCell);
      for (const check of row.body.querySelectorAll('input[type="checkbox"]'))
        check.disabled = false;
      h.current = tableMarkup(row);
      close();
      focusCell(row.body.querySelector("table").rows[old.y].cells[old.x]);
      emit(row);
      return true;
    }
    function changeTable(row, cell, column, action, step = 0) {
      if (!area.contains(row) || !row.body.contains(cell)) return;
      const state = tableState(row, cell);
      if (!state) return;
      const { table, rows, width, regular } = state;
      let { headRow, headCol } = state;
      const pos = [cell.parentElement.rowIndex, cell.cellIndex];
      const axis = column ? 1 : 0,
        index = pos[axis],
        length = column ? width : rows.length;
      if (
        (action === "delete" && length === 1) ||
        (action === "move" && (index + step < 0 || index + step >= length))
      )
        return;
      clearGrid();
      const singleHead = regular && table.tHead?.rows.length === 1;
      const previous = tableSnapshot(row, cell);
      const h = tableHistory(row) || { undo: [] };
      if (action === "header") {
        if (column) headCol = !headCol;
        else headRow = !headRow;
        if (width === 1 && rows.length === 1 && headCol && headRow) {
          headCol = column;
          headRow = !column;
        }
      } else {
        const targets = column
          ? rows.map((r) => r.cells[index])
          : [rows[index]];
        for (const target of targets) {
          if (action === "delete") target.remove();
          else if (action === "move") {
            const adjacent = column
              ? target.parentElement.cells[index + step]
              : rows[index + step];
            // Swap in place so thead, tbody and tfoot retain their roles.
            const marker = document.createComment("");
            target.replaceWith(marker);
            adjacent.replaceWith(target);
            marker.replaceWith(adjacent);
          } else {
            const next =
              action === "copy"
                ? target.cloneNode(true)
                : el(column ? "td" : "tr");
            if (action === "copy") stripCellIds(next);
            if (action !== "copy") {
              if (column) editCell(next);
              else for (let x = 0; x < width; x++) editCell(next.insertCell());
            }
            if (
              !column &&
              target.parentElement.tagName === "THEAD" &&
              target === table.tHead?.rows[table.tHead.rows.length - 1] &&
              step > 0
            ) {
              (table.tBodies[0] || table.createTBody()).prepend(next);
            } else if (step > 0) target.after(next);
            else target.before(next);
          }
        }
        pos[axis] =
          action === "delete" ? Math.min(index, length - 2) : index + step;
      }
      // Keep one logical header in imports which explicitly group it.
      if (singleHead) {
        const head = table.tHead;
        if (!headRow || head.rows.length > 1) {
          const extra = [...head.rows].slice(headRow ? 1 : 0);
          (table.tBodies[0] || table.createTBody()).prepend(...extra);
          if (!headRow) head.remove();
        } else if (!head.rows.length && table.rows.length) {
          head.append(table.rows[0]);
        }
      }
      // Header style follows the edge, including inserts before the first
      // row/column. Preserve arbitrary header patterns in imported tables.
      if (regular)
        for (const r of table.rows)
          for (let c of [...r.cells]) {
            const top = headRow && r.rowIndex === 0,
              left = headCol && c.cellIndex === 0;
            if ((top || left) !== (c.tagName === "TH")) {
              const replacement = el(top || left ? "th" : "td");
              replacement.append(...c.childNodes);
              for (const k of cellAttrs)
                if (c.dataset[k]) replacement.dataset[k] = c.dataset[k];
              editCell(replacement);
              c.replaceWith(replacement);
              c = replacement;
            }
            if (top || left)
              c.scope =
                left && (!top || table.rows.length === 1) ? "row" : "col";
          }
      saveTableChange(row, h, previous);
      focusCell(table.rows[pos[0]].cells[pos[1]]);
      emit(row);
    }
    function saveTableChange(row, h, previous) {
      h.undo.push(previous);
      h.redo = [];
      h.current = tableMarkup(row);
      let size = 0;
      for (let i = h.undo.length - 1; i >= 0; i--) {
        size += h.undo[i].html.length;
        if (i > 0 && (size > 1000000 || h.undo.length - i >= 15)) {
          h.undo.splice(0, i);
          break;
        }
      }
      tableEdits.set(row, h);
    }
    function extendTable(row, column) {
      const table = row.body.querySelector("table");
      const last = column
        ? table.rows[0].cells[table.rows[0].cells.length - 1]
        : table.rows[table.rows.length - 1].cells[0];
      changeTable(row, last, column, "insert", 1);
    }
    function tableItems(row, cell, anchor, back) {
      const state = tableState(row, cell);
      if (!state) return [];
      const { active, rows, width, regular, headRow, headCol } = state;
      const entries = [],
        headers = [];
      for (const column of [false, true]) {
        const index = column ? active.cellIndex : active.parentElement.rowIndex;
        const length = column ? width : rows.length;
        const title = column
          ? tr("Colonne {0}", index + 1)
          : tr("Ligne {0}", index + 1);
        const run = (action, step) => () =>
          changeTable(row, active, column, action, step);
        const options = [
          [
            column ? tr("Insérer à gauche") : tr("Insérer au-dessus"),
            "plus",
            run("insert", 0),
          ],
          [
            column ? tr("Insérer à droite") : tr("Insérer en dessous"),
            "plus",
            run("insert", 1),
          ],
        ];
        if (index > 0)
          options.push([
            column ? tr("Déplacer à gauche") : tr("Déplacer vers le haut"),
            column ? "left" : "up",
            run("move", -1),
          ]);
        if (index + 1 < length)
          options.push([
            column ? tr("Déplacer à droite") : tr("Déplacer vers le bas"),
            column ? "right" : "down",
            run("move", 1),
          ]);
        options.push([
          column ? tr("Dupliquer la colonne") : tr("Dupliquer la ligne"),
          "copy",
          run("copy", 1),
        ]);
        if (length > 1)
          options.push([
            column ? tr("Supprimer la colonne") : tr("Supprimer la ligne"),
            "trash",
            run("delete"),
            "ne-danger ne-separated",
          ]);
        entries.push([
          title,
          column ? "columns" : "rows",
          () => menu(row, anchor, title, options, false, back),
          "ne-submenu",
        ]);
        if (regular)
          headers.push([
            column ? tr("Colonne d’en-tête") : tr("Ligne d’en-tête"),
            "table",
            run("header"),
            "",
            column ? headCol : headRow,
          ]);
      }
      entries.push(...headers);
      const history = tableHistory(row);
      if (history?.undo.length)
        entries.push([
          tr("Annuler la modification du tableau"),
          "undo",
          () => restoreTable(row, active, false),
          "ne-table-history",
        ]);
      if (history?.redo.length)
        entries.push([
          tr("Rétablir la modification du tableau"),
          "redo",
          () => restoreTable(row, active, true),
          "ne-table-history",
        ]);
      return entries;
    }
    function cellMenu(cell) {
      const row = cell.closest(".ne-row");
      const entries = tableItems(row, cell, cell, () => cellMenu(cell));
      if (!entries.length) return;
      entries.push([
        tr("Mise en forme"),
        "palette",
        () => {
          if (!grid?.cells.includes(cell)) selectGrid(cell);
          gridBar();
        },
      ]);
      if (options.comment)
        entries.push([
          tr("Commenter la cellule"),
          "comment",
          () => commentCell(cell),
        ]);
      for (const [axis, label, symbol] of [
        ["row", tr("Sélectionner la ligne"), "rows"],
        ["column", tr("Sélectionner la colonne"), "columns"],
      ]) {
        entries.push([
          label,
          symbol,
          () => {
            selectGrid(cell, cell, axis);
            gridBar();
          },
        ]);
      }
      lastBody = cell;
      saved = currentRange(cell) || edge(cell, true);
      menu(row, cell, tr("Tableau"), entries);
    }
    function stripCellIds(node) {
      node.removeAttribute("data-cell-id");
      for (const cell of node.querySelectorAll("[data-cell-id]"))
        cell.removeAttribute("data-cell-id");
    }
    function notifyClipboard(message) {
      if (life.signal.aborted) return;
      if (options.notify) return options.notify(message);
      let status = host.querySelector(".ne-clipboard-status");
      if (!status) {
        status = el("div", "ne-clipboard-status");
        status.setAttribute("role", "status");
        host.append(status);
      }
      clearTimeout(status.timer);
      status.textContent = message;
      status.timer = setTimeout(() => status.remove(), 2600);
    }
    async function copyMarkup(html, text) {
      const mode = await window.AtlasClipboard?.copy(html, text);
      if (mode)
        notifyClipboard(
          mode === "memory" ? tr("Copié dans Atlas") : tr("Copié"),
        );
    }
    function plainBlocks(text) {
      const tmp = el("div");
      for (const line of text.split(/\r?\n/)) {
        const para = el("p");
        para.textContent = line;
        tmp.append(para);
      }
      window.AtlasInlineMarks?.render(tmp);
      return [...tmp.children].map((p) => ["p", p.innerHTML]);
    }
    function replaceSelectedBlocks(pieces = []) {
      const { rows } = blockSelection;
      const first = rows[0],
        next = rows.at(-1).nextElementSibling,
        previous = first.previousElementSibling,
        parent = first.parentElement;
      clearBlocks();
      close();
      for (const row of rows) row.remove();
      let added;
      for (const [type, value, checked, start, ink, bg] of pieces) {
        added = make(type, value, next, checked, start, ink, bg, parent);
        stripCellIds(added);
      }
      if (added) focus(added);
      else if (next || previous) focus(next || previous, !next);
      else focus(make("p", "", null, false, null, "", "", parent), false);
      emit();
    }
    function pasteIntoSelection({ html, text }) {
      const pieces = html
        ? blocks(html, blockSelection.end.parentElement === area)
        : text
          ? plainBlocks(text)
          : [];
      if (pieces.length) replaceSelectedBlocks(pieces);
    }
    async function cutSelectedBlocks() {
      const selection = blockSelection;
      const html = serialize({ children: selection.rows });
      const mode = await window.AtlasClipboard?.copy(html);
      if (mode && selection === blockSelection && !life.signal.aborted) {
        replaceSelectedBlocks();
        notifyClipboard(mode === "memory" ? tr("Copié dans Atlas") : tr("Copié"));
      }
    }
    function copySelectedBlocks(e) {
      if (!blockSelection || !e.clipboardData) return false;
      const html = serialize({ children: blockSelection.rows });
      if (!window.AtlasClipboard?.writeEvent(e.clipboardData, html)) return false;
      e.preventDefault();
      if (e.type === "cut") replaceSelectedBlocks();
      return true;
    }
    async function pasteSelectedBlocks() {
      const selection = blockSelection;
      const data = await window.AtlasClipboard?.paste();
      if (life.signal.aborted || selection !== blockSelection) return;
      if (data?.html || data?.text) pasteIntoSelection(data);
      else notifyClipboard(tr("Utilisez le collage de votre appareil."));
    }
    function selectionActions(row) {
      const count = blockSelection.rows.length;
      const label = count === 1 ? tr("Bloc sélectionné") : tr("{0} blocs sélectionnés", count);
      const entries = [[tr("Étendre la sélection"), "extend", beginExtendBlocks]];
      if (window.AtlasClipboard) {
        entries.push(
          [tr("Copier la sélection"), "copy", () => copyMarkup(serialize({ children: blockSelection.rows }))],
          [tr("Couper la sélection"), "cut", cutSelectedBlocks],
          [tr("Coller les blocs"), "paste", pasteSelectedBlocks],
        );
      }
      entries.push([tr("Supprimer"), "trash", () => replaceSelectedBlocks(), "ne-danger"]);
      menu(row, row.querySelector(".ne-grip"), label, entries);
    }
    function beginExtendBlocks() {
      extendBlocks = true;
      blockStatus.textContent = tr("Sélectionnez le dernier bloc");
      area.focus({ preventScroll: true });
    }
    async function pasteBlocks(row) {
      if (!row) return;
      const data = await window.AtlasClipboard?.paste();
      if (life.signal.aborted || !host.isConnected || !area.contains(row))
        return;
      if (!data || (!data.html && !data.text)) {
        focus(row);
        notifyClipboard(tr("Utilisez le collage de votre appareil."));
        return;
      }
      const parent = row.parentElement;
      const next = row.nextSibling;
      const pieces = data.html
        ? blocks(data.html, parent === area)
        : plainBlocks(data.text);
      if (!pieces.length) return;
      const replace = empty(row);
      let added;
      for (const [kind, value, checked, start, ink, bg] of pieces) {
        added = make(kind, value, next, checked, start, ink, bg, parent);
        stripCellIds(added);
      }
      if (replace) row.remove();
      focus(added);
      emit();
    }
    function duplicate(row) {
      const content = row.body.classList.contains("ne-columns")
        ? [...row.body.children]
            .map((c) => '<div data-column="true">' + serialize(c) + "</div>")
            .join("")
        : row.body.innerHTML;
      const copy = make(
        row.dataset.type,
        window.safeHTML(content),
        row.nextSibling,
        row.querySelector(".ne-check")?.checked,
        row.dataset.start,
        ...tints(row),
        row.parentNode,
      );
      stripCellIds(copy);
      focus(copy);
      emit();
    }
    function fillColumn(parent) {
      if (parent?.classList.contains("ne-column") && !parent.childElementCount)
        return make("p", "", null, false, null, "", "", parent);
    }
    function moveToColumn(row, column, before = null) {
      const origin = row.parentElement;
      if (
        column !== origin &&
        column.childElementCount === 1 &&
        empty(column.firstElementChild)
      ) {
        before = null;
        column.replaceChildren();
      }
      column.insertBefore(row, before);
      fillColumn(origin);
    }
    function extractColumns(layout) {
      const parent = layout.parentNode,
        after = layout.nextSibling;
      let first;
      for (const col of layout.body.children) {
        if (col.children.length === 1 && empty(col.firstElementChild)) continue;
        for (const row of [...col.children]) {
          first ??= row;
          layout.before(row);
        }
      }
      layout.remove();
      focus(first || make("p", "", after, false, null, "", "", parent), false);
      emit();
    }
    function wrapBlock(row, n) {
      if (row?.parentNode !== area || row.body.classList.contains("ne-columns"))
        return;
      if (empty(row)) return insert(row, "columns" + n);
      const layout = make("columns" + n, "", row);
      moveToColumn(row, layout.body.children[0]);
      focus(layout.body.children[1].firstElementChild, false);
      emit();
    }
    function columnMenu(row, anchor, back, wrap = false) {
      if (!row || row.parentNode !== area) return;
      const title =
        wrap && !empty(row)
          ? tr("Placer le bloc dans des colonnes")
          : tr("Insérer des colonnes");
      menu(
        row,
        anchor,
        title,
        [2, 3, 4, 5].map((n) => [
          tr("{0} colonnes", n),
          "columns",
          () => (wrap ? wrapBlock(row, n) : insert(row, "columns" + n)),
          "ne-layout-choice",
        ]),
        false,
        back,
      );
      pop.querySelectorAll(".ne-layout-choice").forEach((choice, i) => {
        const thumb = choice.querySelector(".ne-symbol");
        thumb.replaceChildren(...Array.from({ length: i + 2 }, () => el("i")));
        const hint = el("kbd");
        hint.textContent = "/" + (i + 2) + "col";
        choice.append(hint);
      });
      place();
    }
    function activeRow() {
      const row = blockSelection?.end || (area.contains(lastBody) ? lastBody.closest(".ne-row") : null);
      return row ? topBlock(row) : area.lastElementChild;
    }
    function actions(row) {
      const anchor = row.querySelector(".ne-grip");
      const entries = [
        [tr("Ajouter en dessous"), "plus", () => choices(row, "add", anchor)],
        [tr("Sélectionner le bloc"), "extend", () => selectBlocks(row)],
        [tr("Étendre la sélection"), "extend", () => {
          selectBlocks(row);
          beginExtendBlocks();
        }],
      ];
      if (
        row.parentElement === area &&
        !row.body.classList.contains("ne-columns")
      ) {
        entries.push([
          tr("Colonnes"),
          "columns",
          () => columnMenu(row, anchor, () => actions(row), true),
          "ne-submenu",
        ]);
      }
      if (row.parentElement.classList.contains("ne-column")) {
        const layout = row.parentElement.parentNode.closest(".ne-row");
        const positions = [...layout.body.children].map((c, i) => [
          tr("Colonne {0}", i + 1),
          "columns",
          () => {
            moveToColumn(row, c);
            focus(row);
            emit();
          },
          "",
          c === row.parentNode,
        ]);
        positions.push([
          tr("Après les colonnes"),
          "down",
          () => {
            const origin = row.parentNode;
            layout.after(row);
            fillColumn(origin);
            focus(row);
            emit();
          },
        ]);
        entries.push([
          tr("Déplacer dans une colonne"),
          "columns",
          () =>
            menu(
              row,
              anchor,
              tr("Déplacer dans une colonne"),
              positions,
              false,
              () => actions(row),
            ),
          "ne-submenu",
        ]);
      }
      if (window.AtlasClipboard)
        entries.push(
          [
            tr("Copier le bloc"),
            "copy",
            () => copyMarkup(serialize({ children: [row] })),
          ],
          [tr("Couper le bloc"), "cut", () => {
            if (!blockSelection) selectBlocks(row);
            return cutSelectedBlocks();
          }],
          [tr("Coller en dessous"), "paste", () => pasteBlocks(row)],
        );
      if (row.body.classList.contains("ne-columns")) {
        entries.push([
          tr("Empiler les colonnes"),
          "rows",
          () => extractColumns(row),
        ]);
        if (row.body.childElementCount < 5)
          entries.push([
            tr("Ajouter une colonne"),
            "plus",
            () => {
              const c = el(
                "div",
                "ne-column",
                tr("Colonne {0}", row.body.childElementCount + 1),
              );
              c.setAttribute("role", "group");
              row.body.append(c);
              row.body.dataset.columns = row.body.childElementCount;
              row.dataset.type = "columns" + row.body.childElementCount;
              focus(fillColumn(c));
              emit();
            },
          ]);
      } else if (row.dataset.type === "table") {
        const items = tableItems(row, lastBody, anchor, () => actions(row));
        if (items.length)
          entries.push(
            ...items,
            [tr("Ajouter une ligne"), "plus", () => extendTable(row, false)],
            [tr("Ajouter une colonne"), "plus", () => extendTable(row, true)],
          );
      } else if (!["hr", "figure"].includes(row.dataset.type)) {
        entries.push([
          tr("Transformer en…"),
          "transform",
          () => choices(row, "convert", anchor),
        ]);
      }
      entries.push([
        tr("Couleur et fond"),
        "palette",
        () => blockTints(row, anchor),
      ]);
      entries.push([tr("Dupliquer"), "copy", () => duplicate(row)]);
      if (row.previousSibling)
        entries.push([tr("Monter"), "up", () => move(row, true)]);
      if (row.nextSibling)
        entries.push([tr("Descendre"), "down", () => move(row, false)]);
      entries.push([
        tr("Supprimer"),
        "trash",
        () => {
          const next = row.nextSibling || row.previousSibling,
            parent = row.parentElement;
          row.remove();
          focus(next || fillColumn(parent) || make("p"));
          emit();
        },
        "ne-danger",
      ]);
      menu(row, anchor, titleOf(row.dataset.type), entries);
    }
    function choices(row, mode, anchor, command, back) {
      const query = command
        ? fold(command.toString().slice(1)).replace(/\s+/g, " ")
        : "";
      const items = types.filter(([type]) => {
        if (type.startsWith("columns") && row.parentNode !== area) return false;
        if (
          mode === "convert" &&
          ["hr", "table", "image", "file", "emoji"].includes(type)
        )
          return false;
        if (!options.upload && ["image", "file"].includes(type)) return false;
        return !query || slashTerms.get(type).includes(query);
      });
      if (!items.length) return close();
      const entries = items.map(([type, name, symbol]) => [
        name,
        symbol,
        () => {
          if (type === "emoji") return emojis(row, anchor, command);
          if (command) {
            command.deleteContents();
            row.clean = null;
          }
          if (type === "image" || type === "file") {
            if (command) emit(row);
            const input = el("input");
            input.type = "file";
            input.multiple = true;
            if (type === "image") input.accept = "image/*";
            input.onchange = () => upload(row, input.files);
            input.click();
          } else if (mode === "convert" && type.startsWith("columns"))
            return wrapBlock(row, Number(type.at(-1)));
          else if (
            mode === "add" ||
            type === "hr" ||
            type === "table" ||
            type.startsWith("columns")
          )
            insert(row, type);
          else convert(row, type);
        },
      ]);
      if (!query && row.parentNode === area && !command) {
        const at = entries.findIndex(
          (item) => item[0] === tr("{0} colonnes", 2),
        );
        if (at >= 0) entries.splice(at, 4);
        entries.splice(1, 0, [
          tr("Colonnes"),
          "columns",
          () =>
            columnMenu(
              row,
              anchor,
              () => choices(row, mode, anchor, command, back),
              mode === "convert",
            ),
          "ne-submenu",
        ]);
      }
      menu(
        row,
        anchor,
        mode === "convert" ? tr("Transformer en") : tr("Insérer un bloc"),
        entries,
        !!command,
        back ||
          (!command && anchor?.classList?.contains("ne-grip")
            ? () => actions(row)
            : null),
      );
    }
    async function upload(row, files) {
      if (!options.upload) return;
      for (const file of files) {
        const status = el("div", "ne-upload");
        status.setAttribute("role", "status");
        status.textContent = tr("Envoi de {0}…", file.name);
        row.append(status);
        try {
          const result = await options.upload(file);
          if (life.signal.aborted || !area.contains(row)) return;
          if (!mediaURL.test(result?.url || "")) throw new Error();
          const contents = el("div");
          const link = el("a");
          link.href = result.url;
          link.dataset.file = result.id || "";
          link.textContent = result.name || file.name;
          if ((result.type || file.type).startsWith("image/")) {
            const img = el("img");
            img.src = result.url;
            img.alt = link.textContent;
            contents.append(img);
          }
          contents.append(link);
          status.remove();
          row = insert(row, "p", contents.innerHTML);
        } catch {
          status.setAttribute("role", "alert");
          status.textContent = tr("Échec de l’envoi de {0}", file.name);
          setTimeout(() => status.remove(), 6000);
        }
      }
    }
    function emojis(row, anchor, command) {
      const range =
        command ||
        (saved && row.body.contains(saved.startContainer) ? saved : null);
      show("emoji", row, anchor, tr("Insérer un emoji"));
      for (const value of [
        "😀",
        "😊",
        "❤️",
        "👍",
        "🎉",
        "✅",
        "⭐",
        "💡",
        "📌",
        "🚀",
        "🙏",
        "🔥",
        "👋",
        "✨",
        "💬",
        "📅",
        "🎯",
        "📝",
      ]) {
        const b = button(value, value, () => {
          close();
          if (
            ["hr", "table"].includes(row.dataset.type) ||
            row.body.classList.contains("ne-columns")
          )
            return insert(row, "p", value);
          setRange(row.body, range || edge(row.body, true));
          document.execCommand("insertText", false, value);
          emit(row);
        });
        b.setAttribute("role", "menuitem");
        pop.append(b);
      }
      place();
      highlight(0, true);
    }
    const marks = "span,b,strong,i,em,s,strike,u,mark,code";
    // Split only the inline ancestors of the selected run. Leave adjacent words,
    // links, block structure and the other marks in the selection intact.
    function stripMark(text, selector, name) {
      let parent = text.parentElement,
        child = text;
      while (
        parent &&
        parent.matches(marks + ",a") &&
        parent.closest(selector)
      ) {
        const up = parent.parentElement;
        if (child.previousSibling) {
          const left = parent.cloneNode(false);
          while (child.previousSibling) left.append(parent.firstChild);
          parent.before(left);
        }
        if (child.nextSibling) {
          const right = parent.cloneNode(false);
          while (child.nextSibling) right.append(child.nextSibling);
          parent.after(right);
        }
        if (parent.matches(selector)) {
          if (name) parent.removeAttribute(name);
          if (!name || parent.tagName !== "SPAN" || !parent.attributes.length)
            parent.replaceWith(child);
          else child = parent;
        } else child = parent;
        parent = up;
      }
    }
    function styleSelection(body, range, command, tone) {
      const row = body.closest(".ne-row");
      const attr =
        command === "ink" || command === "bg" ? "data-" + command : null;
      const selector = attr
        ? (command === "bg" ? "mark," : "") + "span[" + attr + "]"
        : command === "code"
          ? "code"
          : marks;
      const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
      const selected = [];
      while (walker.nextNode()) {
        const node = walker.currentNode;
        if (!range.intersectsNode(node)) continue;
        const from = node === range.startContainer ? range.startOffset : 0;
        const to = node === range.endContainer ? range.endOffset : node.length;
        if (to > from) selected.push({ node, from, to });
      }
      if (!selected.length) return close();
      const addCode =
        command === "code" &&
        !selected.every((item) => item.node.parentElement.closest("code"));
      const parts = selected.map(({ node, from, to }) => {
        if (to < node.length) node.splitText(to);
        const part = from ? node.splitText(from) : node;
        stripMark(part, selector, attr);
        if (addCode || tone) {
          const wrap = el(addCode ? "code" : "span");
          if (attr) wrap.setAttribute(attr, tone);
          part.replaceWith(wrap);
          wrap.append(part);
        }
        return part;
      });
      const newRange = document.createRange();
      newRange.setStart(parts[0], 0);
      newRange.setEnd(parts.at(-1), parts.at(-1).length);
      setRange(body, newRange);
      emit(row);
      format(body, newRange);
    }
    function blockTints(row, anchor, cells = null) {
      const title = cells ? tr("Couleur et fond") : tr("Couleur du bloc");
      show("colors", row, anchor, title);
      backRow(title, () => (cells ? gridBar() : actions(row)));
      for (const [key, label] of [
        ["ink", tr("Texte")],
        ["bg", tr("Arrière-plan")],
      ]) {
        const heading = el("div", "ne-label");
        heading.textContent = label;
        pop.append(heading);
        const group = el("div", "ne-chips");
        for (const [value, name] of [
          ["", tr("Par défaut")],
          ...Object.entries(tones),
        ]) {
          const sample = el("span");
          sample.textContent = "A";
          if (value) sample.dataset[key] = value;
          const control = button(label + " · " + name, "", () => {
            if (cells) formatGrid(key, value);
            else if (value) row.dataset[key] = value;
            else delete row.dataset[key];
            for (const b of group.children)
              b.setAttribute("aria-pressed", String(b === control));
            if (!cells) emit();
            place();
          });
          control.setAttribute(
            "aria-pressed",
            String(
              (cells || [row]).every((n) => (n.dataset[key] || "") === value),
            ),
          );
          control.append(sample);
          group.append(control);
        }
        pop.append(group);
      }
      place();
      highlight(1, true);
    }
    function colors(body, range) {
      show(
        "colors",
        body.closest(".ne-row"),
        range,
        tr("Couleur et surlignage"),
      );
      backRow(tr("Mise en forme"), () => {
        setRange(body, range);
        format(body, range);
      });
      for (const [command, label] of [
        ["ink", tr("Texte")],
        ["bg", tr("Surlignage")],
      ]) {
        const title = el("div", "ne-label");
        title.textContent = label;
        pop.append(title);
        const group = el("div", "ne-chips");
        for (const [tone, name] of [
          ["", tr("Par défaut")],
          ...Object.entries(tones),
        ]) {
          const b = button(label + " · " + name, "", () =>
            styleSelection(body, range, command, tone),
          );
          const sample = el("span");
          sample.textContent = "A";
          if (tone) sample.dataset[command] = tone;
          b.setAttribute("role", "menuitem");
          b.append(sample);
          group.append(b);
        }
        pop.append(group);
      }
      place();
      highlight(0, true);
    }
    function format(body, range) {
      const row = body.closest(".ne-row");
      show("format", row, range, tr("Mise en forme"));
      if (body === row.body && row.dataset.type !== "figure") {
        pop.append(
          button(tr("Transformer en…"), "transform", () =>
            choices(row, "convert", range, null, () => {
              setRange(body, range);
              format(body, range);
            }),
          ),
        );
      }
      if (row.parentNode === area && body === row.body)
        pop.append(
          button(tr("Colonnes"), "columns", () =>
            columnMenu(row, range, () => format(body, range), true),
          ),
        );
      if (options.comment)
        pop.append(
          button(
            tr("Commenter"),
            "comment",
            () => commentSelection(body, range),
            "ne-selection-comment",
          ),
        );
      if (window.AtlasClipboard)
        pop.append(
          button(tr("Copier la sélection"), "copy", () => {
            const html = markupOf(range.cloneContents()),
              text = range.toString();
            close();
            copyMarkup(html, text);
          }),
        );
      for (const [cmd, label, symbol] of [
        ["bold", tr("Gras"), "<b>B</b>"],
        ["italic", tr("Italique"), "<i>I</i>"],
        ["underline", tr("Souligné"), "<u>U</u>"],
        ["strikeThrough", tr("Barré"), "<s>S</s>"],
        ["code", tr("Code en ligne"), "pre"],
        ["link", tr("Lien"), "link"],
        ["colors", tr("Couleur et surlignage"), "palette"],
        ["removeFormat", tr("Effacer la mise en forme"), "clear"],
      ]) {
        const b = button(label, symbol, () => {
          if (cmd === "link") return linkForm(body, range);
          if (cmd === "colors") return colors(body, range);
          if (cmd === "code" || cmd === "removeFormat")
            return styleSelection(body, range, cmd);
          setRange(body, range);
          document.execCommand(cmd);
          emit(row);
          const r = currentRange(body);
          if (r && !r.collapsed) format(body, r);
          else close();
        });
        b.dataset.command = cmd;
        if (cmd === "code")
          b.setAttribute(
            "aria-pressed",
            String(!!range.startContainer.parentElement?.closest("code")),
          );
        else if (!["link", "colors", "removeFormat"].includes(cmd))
          b.setAttribute(
            "aria-pressed",
            String(!!document.queryCommandState?.(cmd)),
          );
        pop.append(b);
      }
      place();
    }
    function linkMenu(a) {
      const body = a.closest('[contenteditable="true"]');
      if (!body) return;
      const url = a.getAttribute("href");
      const range = document.createRange();
      range.selectNodeContents(a);
      const row = body.closest(".ne-row");
      menu(row, a, tr("Lien"), [
        [
          tr("Ouvrir"),
          "open",
          () => window.open(url, "_blank", "noopener,noreferrer"),
        ],
        [tr("Modifier le lien"), "link", () => linkForm(body, range)],
        [
          tr("Retirer le lien"),
          "unlink",
          () => {
            a.replaceWith(...a.childNodes);
            emit(row);
            focus(row);
          },
        ],
      ]);
    }
    function linkForm(body, range) {
      const row = body.closest(".ne-row");
      const node = range.startContainer;
      const link = (node.nodeType === 1 ? node : node.parentElement)?.closest(
        "a[href]",
      );
      show("link", row, range, tr("Modifier le lien"));
      const form = el("form");
      const input = el("input", "", tr("Adresse du lien"));
      input.type = "text";
      input.inputMode = "url";
      input.placeholder = "https://…";
      input.value = link?.getAttribute("href") || "";
      input.oninput = () => input.setCustomValidity("");
      const apply = button(tr("Appliquer"), "ok");
      apply.type = "submit";
      form.append(input, apply);
      function commit(url) {
        close();
        setRange(body, range);
        if (!url && link) link.replaceWith(...link.childNodes);
        else if (link) link.setAttribute("href", url);
        else if (range.collapsed) {
          const a = el("a");
          a.href = url;
          a.textContent = url;
          a.rel = "noopener noreferrer";
          range.insertNode(a);
          range.setStartAfter(a);
          range.collapse(true);
          setRange(body, range);
        } else document.execCommand("createLink", false, url);
        emit(row);
      }
      if (link)
        form.append(
          button(tr("Retirer le lien"), "trash", () => commit(""), "ne-danger"),
        );
      form.onsubmit = (e) => {
        e.preventDefault();
        let url = input.value.trim();
        if (/^[\p{L}\d.-]+\.[\p{L}]{2,}(\/|$)/u.test(url))
          url = "https://" + url;
        if (!validLink(url)) {
          input.setCustomValidity(tr("Saisissez une adresse valide."));
          return input.reportValidity();
        }
        commit(url);
      };
      pop.append(form);
      place();
      input.focus({ preventScroll: true });
      input.select();
    }

    // Blink otherwise snaps the caret into the previous strong/em on the
    // next keystroke. Keep a transient text position outside the mark.
    let caret = null;
    function releaseCaret() {
      if (!caret) return;
      const span = caret;
      caret = null;
      if (!span.parentElement) return;
      const sel = getSelection(),
        node = sel.focusNode,
        offset = sel.focusOffset;
      const first = span.firstChild,
        fix = sel.isCollapsed && span.contains(node) && node?.nodeType === 3;
      const remove = first?.nodeType === 3 && first.data.startsWith("\u200b");
      if (remove) first.deleteData(0, 1);
      span.replaceWith(...span.childNodes);
      if (fix && node.isConnected)
        sel.collapse(
          node,
          Math.max(0, offset - (node === first && remove ? 1 : 0)),
        );
    }
    function finishMark(body) {
      const changed = window.AtlasInlineMarks?.type(body);
      if (!changed) return false;
      const sel = getSelection(),
        n = sel.focusNode;
      if (n?.nodeType === 3 && !n.length && body.contains(n)) {
        caret = el("span");
        caret.dataset.atlasCaret = "true";
        n.before(caret);
        caret.append(n);
        n.appendData("\u200b");
        sel.collapse(n, 1);
      }
      return true;
    }
    let composing = false;
    listen(area, "focusout", () => {
      // Some mobile keyboards dismiss suggestions without a compositionend.
      composing = false;
      releaseCaret();
    });
    listen(area, "pointerdown", releaseCaret);
    function onInput(e) {
      const inComposition = composing || e.isComposing;
      if (!inComposition) releaseCaret();
      const body = e.target.closest('[contenteditable="true"]');
      const row = body?.closest(".ne-row");
      if (!row) return;
      if (
        !inComposition &&
        row.dataset.type !== "pre" &&
        (!e.inputType ||
          [
            "insertText",
            "insertCompositionText",
            "insertReplacementText",
          ].includes(e.inputType))
      )
        finishMark(body);
      emit(row);
      if (inComposition || row.dataset.type === "pre" || body !== row.body)
        return;
      const range = currentRange(body);
      if (!range?.collapsed || range.startContainer.nodeType !== 3)
        return close();
      const line = range.startContainer.data.slice(0, range.startOffset);
      const slash = line.match(
        /(?:^|\s)(\/(?:[\p{L}\p{N}._-][\p{L}\p{N}._\- \u00a0]{0,34})?)$/u,
      );
      if (slash) {
        const cmd = range.cloneRange();
        cmd.setStart(range.startContainer, range.startOffset - slash[1].length);
        choices(row, "slash", range, cmd);
      } else close();
    }
    function split(row) {
      const body = row.body;
      const type = row.dataset.type;
      close();
      if (empty(row) && (listType(type) || type === "blockquote"))
        return convert(row, "p");
      const range = currentRange(body);
      let tail = "";
      if (range) {
        range.deleteContents();
        const rest = edge(body, true);
        rest.setStart(range.startContainer, range.startOffset);
        tail = markupOf(rest.extractContents());
      }
      focus(
        make(
          listType(type) ? type : "p",
          tail,
          row.nextSibling,
          false,
          null,
          ...(listType(type) ? tints(row) : ["", ""]),
          row.parentNode,
        ),
        false,
      );
      emit(row);
    }
    function atEdge(body, range, end) {
      if (!range?.collapsed) return false;
      const part = edge(body, end);
      if (end) part.setStart(range.startContainer, range.startOffset);
      else part.setEnd(range.startContainer, range.startOffset);
      return !part.toString() && !part.cloneContents().querySelector("img,br");
    }
    function join(row, onRight) {
      if (!onRight && row.dataset.type !== "p") {
        convert(row, "p");
        return;
      }
      const adjacent = onRight ? row.nextSibling : row.previousSibling;
      if (!adjacent) return;
      if (adjacent.dataset.type === "hr") {
        adjacent.remove();
        emit();
        return;
      }
      if (
        adjacent.dataset.type === "table" ||
        adjacent.body.classList.contains("ne-columns")
      ) {
        focus(adjacent, !onRight);
        return;
      }
      const first = onRight ? row : adjacent,
        last = onRight ? adjacent : row;
      if (empty(first)) {
        first.remove();
        focus(last, false);
      } else {
        const range = edge(first.body, true);
        if (!empty(last)) first.body.append(...last.body.childNodes);
        last.remove();
        first.clean = null;
        first.body.toggleAttribute("data-empty", empty(first));
        setRange(first.body, range);
      }
      emit();
    }
    const shortcuts = new Map([
      ["#", "h1"],
      ["##", "h2"],
      ["###", "h3"],
      ["-", "ul"],
      ["*", "ul"],
      ["1.", "ol"],
      ["[]", "task"],
      ["[ ]", "task"],
      [">", "blockquote"],
      ["\x60\x60\x60", "pre"],
      ["---", "hr"],
    ]);
    function shortcut(row, range) {
      if (row.dataset.type !== "p" || !range?.collapsed) return false;
      const body = row.body;
      const match = shortcuts.get(body.textContent.replace(/\u00a0/g, " "));
      if (
        !match ||
        !atEdge(body, range, true) ||
        body.querySelector("img, input")
      )
        return false;
      body.replaceChildren();
      if (match === "hr") insert(row, match);
      else convert(row, match);
      return true;
    }
    function blockKey(e) {
      const { key: k } = e;
      const mod = e.metaKey || e.ctrlKey;
      const vertical = k === "ArrowUp" || k === "ArrowDown";
      const forward = k === "ArrowDown" || k === "ArrowRight";
      if (!blockSelection) {
        const selectAll = mod && !e.shiftKey && k.toLowerCase() === "a";
        if (e.altKey || grid || !(selectAll || (vertical && e.shiftKey && !mod && !panel))) return false;
        const body = e.target.closest('[contenteditable="true"]');
        const row = body?.closest(".ne-row");
        if (!row || row.body !== body) return false;
        const range = currentRange(body);
        if (selectAll) {
          if (!range || range.collapsed ||
            contentAtEdge(row, range.startContainer, range.startOffset, true) ||
            contentAtEdge(row, range.endContainer, range.endOffset, false)
          ) return false;
          selectBlocks(row);
        } else {
          const next = forward ? row.nextElementSibling : row.previousElementSibling;
          if (!next || !atEdge(body, range, forward)) return false;
          selectBlocks(row, next);
          next.scrollIntoView({ block: "nearest", inline: "nearest" });
        }
      } else {
        if (e.target.closest('input, textarea, [contenteditable="true"]')) return false;
        const { anchor, end, rows } = blockSelection;
        if (e.shiftKey && vertical && !mod && !e.altKey) {
          const next = forward ? end.nextElementSibling : end.previousElementSibling;
          if (next) {
            selectBlocks(anchor, next);
            next.scrollIntoView({ block: "nearest", inline: "nearest" });
          }
        } else if (mod && !e.altKey && ["c", "x", "v"].includes(k.toLowerCase())) {
          return true;
        } else if (mod && !e.altKey && k.toLowerCase() === "a") {
          const parent = end.parentElement;
          selectBlocks(parent.firstElementChild, parent.lastElementChild);
        } else if (mod && k === "/") selectionActions(end);
        else if (k === "Backspace" || k === "Delete") replaceSelectedBlocks();
        else if (k === "Escape" || (!panel && !mod && !e.shiftKey && !e.altKey && (vertical || ["Enter", "ArrowLeft", "ArrowRight"].includes(k)))) {
          close();
          if (k === "Escape" || k === "Enter") focus(end);
          else focus(forward ? rows.at(-1) : rows[0], forward);
        } else return false;
      }
      e.preventDefault();
      e.stopPropagation();
      return true;
    }
    function key(e) {
      if (composing || e.isComposing || e.keyCode === 229) return;
      const k = e.key,
        mod = e.metaKey || e.ctrlKey;
      if (
        panel?.back &&
        (k === "Escape" || (k === "ArrowLeft" && panel.kind === "menu"))
      ) {
        e.stopPropagation();
        e.preventDefault();
        panel.back();
        return;
      }
      if (blockKey(e)) return;
      if (panel?.kind === "menu" && k === "ArrowRight") {
        const b = pop.querySelector(".ne-selected.ne-submenu");
        if (b) {
          e.preventDefault();
          b.click();
          return;
        }
      }
      if (panel?.grid && k === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const active = grid?.end;
        clearGrid();
        close();
        if (active) focusCell(active);
        return;
      }
      if (panel && k === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        const row = panel.row;
        close();
        if (lastBody && saved && row.contains(lastBody)) {
          dismissed = saved.cloneRange();
          setRange(lastBody, saved);
        } else focus(row);
        return;
      }
      if (panel && ["menu", "emoji", "colors"].includes(panel.kind)) {
        const offsets = { ArrowUp: -1, ArrowDown: 1 };
        if (panel.kind !== "menu") {
          const step = panel.kind === "emoji" ? 6 : innerWidth < 560 ? 5 : 10;
          Object.assign(offsets, {
            ArrowUp: -step,
            ArrowDown: step,
            ArrowLeft: -1,
            ArrowRight: 1,
          });
        }
        if (offsets[k]) {
          e.preventDefault();
          highlight(panel.index + offsets[k], !panel.slash);
          return;
        }
        if (k === "Enter") {
          e.preventDefault();
          pop.querySelector(".ne-selected")?.click();
          return;
        }
        if (["ArrowLeft", "ArrowRight", "Tab"].includes(k)) close();
      }
      if (gridKey(e)) return;
      const body = e.target.closest('[contenteditable="true"]');
      if (!body) return;
      const row = body.closest(".ne-row"),
        type = row.dataset.type,
        range = currentRange(body);
      if (
        mod &&
        !e.shiftKey &&
        k.toLowerCase() === "c" &&
        range?.collapsed &&
        body === row.body &&
        window.AtlasClipboard
      ) {
        e.preventDefault();
        return copyMarkup(serialize({ children: [row] }));
      }
      if (
        options.comment &&
        mod &&
        e.shiftKey &&
        k.toLowerCase() === "m" &&
        range &&
        !range.collapsed
      ) {
        e.stopPropagation();
        e.preventDefault();
        return commentSelection(body, range);
      }
      if (
        mod &&
        k.toLowerCase() === "k" &&
        range &&
        (!range.collapsed ||
          range.startContainer.parentElement?.closest("a[href]"))
      ) {
        e.preventDefault();
        e.stopPropagation();
        linkForm(body, range);
        return;
      }
      if (mod && !e.shiftKey && k.toLowerCase() === "d") {
        e.preventDefault();
        close();
        return duplicate(row);
      }
      if (
        mod &&
        range &&
        !range.collapsed &&
        type !== "pre" &&
        (e.code === "KeyE" || k === "\\")
      ) {
        e.preventDefault();
        return styleSelection(
          body,
          range,
          k === "\\" ? "removeFormat" : "code",
        );
      }
      if (mod && e.shiftKey && k.toLowerCase() === "s" && type !== "pre") {
        e.preventDefault();
        document.execCommand("strikeThrough");
        emit(row);
        return;
      }
      if (mod && k === "/") {
        e.preventDefault();
        return actions(row);
      }
      if (mod && e.shiftKey && ["ArrowUp", "ArrowDown"].includes(k)) {
        e.preventDefault();
        return move(row, k === "ArrowUp");
      }
      if (k === "Enter" && mod) {
        e.preventDefault();
        if (type === "task") row.querySelector(".ne-check").click();
        else {
          focus(
            make("p", "", row.nextSibling, false, null, "", "", row.parentNode),
            false,
          );
          emit();
        }
        return;
      }
      if (body !== row.body) {
        if (
          type === "table" &&
          body.matches("td,th") &&
          row.querySelector(".ne-table-action")
        ) {
          if (k === "ContextMenu" || (e.shiftKey && k === "F10")) {
            e.preventDefault();
            return cellMenu(body);
          }
          if (
            mod &&
            !e.altKey &&
            ["z", "y"].includes(k.toLowerCase()) &&
            restoreTable(row, body, e.shiftKey || k.toLowerCase() === "y")
          ) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          const dir = ["ArrowLeft", "ArrowUp"].includes(k) ? -1 : 1;
          if (
            !mod &&
            !e.shiftKey &&
            !e.altKey &&
            ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k) &&
            atEdge(body, range, dir === 1)
          ) {
            const r = body.parentElement;
            const next =
              k === "ArrowLeft" || k === "ArrowRight"
                ? r.cells[body.cellIndex + dir]
                : r.closest("table").rows[r.rowIndex + dir]?.cells[
                    body.cellIndex
                  ];
            if (next) {
              e.preventDefault();
              return focusCell(next, dir < 0);
            }
          }
        }
        if (type === "table" && k === "Tab" && !mod) {
          const cells = [...row.querySelectorAll('[contenteditable="true"]')];
          const next = cells[cells.indexOf(body) + (e.shiftKey ? -1 : 1)];
          if (next) {
            e.preventDefault();
            setRange(next, edge(next, false));
            next.scrollIntoView({ block: "nearest", inline: "nearest" });
          } else if (!e.shiftKey && row.querySelector(".ne-table-action")) {
            e.preventDefault();
            extendTable(row, false);
          }
        }
        return;
      }
      if (k === "Enter" && !e.shiftKey && type !== "pre") {
        e.preventDefault();
        return split(row);
      }
      if (type === "pre" && k === "Tab" && !e.shiftKey) {
        e.preventDefault();
        document.execCommand("insertText", false, "  ");
        return;
      }
      if (k === " " && !mod && !e.shiftKey && shortcut(row, range)) {
        e.preventDefault();
        return;
      }
      if (!range?.collapsed || mod || e.altKey || e.shiftKey) return;
      if (k === "Backspace" || k === "Delete") {
        const forward = k === "Delete";
        if (empty(row) || atEdge(body, range, forward)) {
          e.preventDefault();
          return join(row, forward);
        }
      }
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"].includes(k)) {
        const forward = k === "ArrowDown" || k === "ArrowRight";
        let target = forward ? row.nextSibling : row.previousSibling;
        if (target?.dataset.type === "hr")
          target = forward ? target.nextSibling : target.previousSibling;
        if (!target) return;
        if (k === "ArrowUp" || k === "ArrowDown") {
          const rect = range.getBoundingClientRect(),
            box = body.getBoundingClientRect();
          const slack = parseFloat(getComputedStyle(body).lineHeight);
          if (
            rect.height &&
            (forward ? box.bottom - rect.bottom : rect.top - box.top) >= slack
          )
            return;
        } else if (!empty(row) && !atEdge(body, range, forward)) return;
        e.preventDefault();
        focus(target, !forward);
      }
    }
    function copyCells(e) {
      if (!grid || !e.clipboardData || !grid.row.contains(e.target)) return;
      const { top, bottom, left, right, table } = grid;
      const copy = el("table"),
        text = [];
      for (let y = top; y <= bottom; y++) {
        const row = copy.insertRow(),
          values = [];
        for (let x = left; x <= right; x++) {
          const clone = table.rows[y].cells[x].cloneNode(true);
          stripCellIds(clone);
          values.push(clone.textContent.replace(/[\t\n\r]+/g, " "));
          row.append(clone);
        }
        text.push(values.join("\t"));
      }
      e.preventDefault();
      e.clipboardData.setData("text/plain", text.join("\n"));
      e.clipboardData.setData("text/html", window.safeHTML(copy.outerHTML));
      if (e.type === "cut")
        gridEdit(({ cells }) => cells.forEach((c) => c.replaceChildren()));
    }
    function warnPaste(row, anchor) {
      show("menu", row, anchor, tr("Collage trop volumineux"));
      const warning = el("div", "ne-label");
      warning.textContent = tr("Collage trop volumineux");
      pop.append(warning);
      place();
      return true;
    }
    function pasteCells(body, clip, text) {
      if (
        !body.matches("td,th") ||
        !body.closest(".ne-row").querySelector(".ne-table-action")
      )
        return false;
      const rich = clip.getData("text/html");
      let matrix;
      if (rich && /<table\b/i.test(rich)) {
        const template = el("template");
        template.innerHTML = window.safeHTML(rich);
        const source = template.content.querySelector("table");
        if (source && !source.querySelector("table,[colspan],[rowspan]")) {
          matrix = [...source.rows].map((r) => [...r.cells]);
          if (
            !matrix[0]?.length ||
            matrix.some((r) => r.length !== matrix[0].length)
          )
            matrix = null;
        }
      }
      if (!matrix && !grid && !text.includes("\t")) return false;
      if (!matrix) {
        if (!text) return false;
        if (text.split(/[\r\n\t]/, 10002).length > 10001) {
          return warnPaste(body.closest(".ne-row"), body);
        }
        const lines = text
          .replace(/\r\n?/g, "\n")
          .replace(/\n$/, "")
          .split("\n");
        matrix = lines.map((line) =>
          line.split("\t").map((value) => {
            const c = el("td");
            c.textContent = value;
            return c;
          }),
        );
      }
      const h = matrix.length,
        w = matrix.reduce((n, r) => Math.max(n, r.length), 0);
      if (!grid || !sameTable(grid.start, body)) selectGrid(body);
      const { table, top, left, start, end, axis } = grid;
      const targets = h === 1 && w === 1 ? grid.cells.length : w * h;
      if (
        targets > 10000 ||
        Math.max(h + top, table.rows.length) *
          Math.max(w + left, table.rows[0].cells.length) >
          50000
      ) {
        return warnPaste(grid.row, body);
      }
      const apply = (target, source) => {
        target.replaceChildren(...source.cloneNode(true).childNodes);
        window.AtlasInlineMarks?.render(target);
        if (rich && source.closest("table")) {
          for (const k of cellAttrs) {
            if (k === "cellId") continue;
            if (source.dataset[k]) target.dataset[k] = source.dataset[k];
            else delete target.dataset[k];
          }
        }
      };
      gridEdit(({ row, cells }) => {
        if (w === 1 && h === 1) {
          for (const c of cells) apply(c, matrix[0][0]);
          return;
        }
        const { headRow, headCol } = tableState(row);
        const width = Math.max(table.rows[0].cells.length, left + w);
        while (table.rows.length < top + h)
          (
            table.tBodies[table.tBodies.length - 1] || table.createTBody()
          ).insertRow();
        for (const r of table.rows) {
          while (r.cells.length < width) {
            const top = headRow && !r.rowIndex,
              side = headCol && !r.cells.length;
            const c = el(top || side ? "th" : "td");
            if (top || side) c.scope = top ? "col" : "row";
            editCell(c);
            r.append(c);
          }
        }
        matrix.forEach((line, i) =>
          line.forEach((source, j) =>
            apply(table.rows[top + i].cells[left + j], source),
          ),
        );
      });
      if (w === 1 && h === 1) selectGrid(start, end, axis);
      else
        selectGrid(
          table.rows[top].cells[left],
          table.rows[top + h - 1].cells[left + w - 1],
        );
      gridBar();
      return true;
    }

    function paste(e) {
      if (blockSelection && e.clipboardData) {
        const clip = e.clipboardData;
        e.preventDefault();
        if (clip.files?.length && options.upload) {
          const row = blockSelection.rows.at(-1);
          clearBlocks();
          close();
          return upload(row, clip.files);
        }
        const text = clip.getData("text/plain");
        const html = clip.getData("text/html");
        return pasteIntoSelection(window.AtlasClipboard?.normalize(html, text) || { html, text });
      }
      const body = e.target.closest('[contenteditable="true"]');
      if (!body) return;
      e.preventDefault();
      const clip = e.clipboardData,
        row = body.closest(".ne-row");
      if (clip.files?.length && options.upload) return upload(row, clip.files);
      const text = clip.getData("text/plain");
      if (pasteCells(body, clip, text)) return;
      if (row.dataset.type === "pre") {
        document.execCommand("insertText", false, text);
        return;
      }
      if (body !== row.body) {
        const tmp = el("span");
        tmp.textContent = text;
        if (window.AtlasInlineMarks?.render(tmp))
          document.execCommand("insertHTML", false, tmp.innerHTML);
        else document.execCommand("insertText", false, text);
        return;
      }
      const picked = currentRange(body);
      if (
        picked &&
        !picked.collapsed &&
        /^https?:\/\/[^\s]+$/i.test(text) &&
        validLink(text)
      ) {
        document.execCommand("createLink", false, text);
        emit(row);
        return;
      }
      const incoming = clip.getData("text/html");
      const rich =
        window.AtlasClipboard?.normalize(incoming, text).html ?? incoming;
      const data = rich
        ? blocks(rich, row.parentNode === area)
        : plainBlocks(text);
      if (!data.length) {
        if (text) document.execCommand("insertText", false, text);
        return;
      }
      if (data.length === 1 && data[0][0] === "p") {
        document.execCommand("insertHTML", false, data[0][1]);
        return;
      }
      const range = currentRange(body);
      let tail = "";
      if (range) {
        range.deleteContents();
        const rest = edge(body, true);
        rest.setStart(range.startContainer, range.startOffset);
        tail = markupOf(rest.extractContents());
      }
      const next = row.nextSibling,
        parent = row.parentNode;
      let last = row;
      if (!empty(row) && data[0][0] === "p")
        body.insertAdjacentHTML("beforeend", data.shift()[1]);
      else if (empty(row)) row.remove();
      for (const [type, value, checked, start, ink, bg] of data)
        last = make(type, value, next, checked, start, ink, bg, parent);
      if (tail) last = make("p", tail, next, false, null, "", "", parent);
      focus(last, !tail);
      emit(row);
    }

    function dropTarget(target, y, x) {
      let row = target?.closest(".ne-row");
      if (row && drag?.row.body.classList.contains("ne-columns"))
        row =
          row.closest(".ne-column")?.parentElement.closest(".ne-row") || row;
      drag?.over?.classList.remove(
        "ne-before",
        "ne-after",
        "ne-left",
        "ne-right",
      );
      if (!drag) return;
      drag.over = null;
      if (
        !row ||
        row === drag.row ||
        drag.row.contains(row) ||
        row.contains(drag.row) ||
        !area.contains(row)
      )
        return;
      const rect = row.getBoundingClientRect();
      drag.after = y > rect.top + rect.height / 2;
      drag.over = row;
      const side =
        row.parentNode === area &&
        !row.body.classList.contains("ne-columns") &&
        !drag.row.body.classList.contains("ne-columns") &&
        rect.width > 240;
      drag.side =
        side &&
        x > rect.left &&
        x < rect.right &&
        (x - rect.left < 40 || rect.right - x < 40);
      if (drag.side) drag.after = x > rect.left + rect.width / 2;
      row.classList.add(
        drag.side
          ? drag.after
            ? "ne-right"
            : "ne-left"
          : drag.after
            ? "ne-after"
            : "ne-before",
      );
    }
    function finishDrag(commit) {
      if (!drag) return;
      const { row, over, after, side } = drag;
      drag = null;
      row.classList.remove("ne-dragging");
      over?.classList.remove("ne-before", "ne-after", "ne-left", "ne-right");
      if (commit && over) {
        if (side) {
          const layout = make("columns2", "", over);
          moveToColumn(over, layout.body.children[after ? 0 : 1]);
          moveToColumn(row, layout.body.children[after ? 1 : 0]);
        } else if (over.parentNode !== area)
          moveToColumn(row, over.parentNode, after ? over.nextSibling : over);
        else {
          const origin = row.parentNode;
          area.insertBefore(row, after ? over.nextSibling : over);
          fillColumn(origin);
        }
        emit();
      }
    }
    listen(area, "dragstart", (e) => {
      const handle = e.target.closest(".ne-grip");
      if (!handle) return;
      if (e.shiftKey || extendBlocks) return e.preventDefault();
      clearBlocks();
      close();
      drag = { row: handle.closest(".ne-row") };
      e.dataTransfer.setData("text/plain", "bloc");
      e.dataTransfer.effectAllowed = "move";
      drag.row.classList.add("ne-dragging");
    });
    listen(area, "dragover", (e) => {
      e.preventDefault();
      if (drag) dropTarget(e.target, e.clientY, e.clientX);
    });
    listen(area, "drop", (e) => {
      e.preventDefault();
      if (drag) finishDrag(true);
      else if (e.dataTransfer.files.length)
        upload(
          e.target.closest(".ne-row") || area.lastElementChild,
          e.dataTransfer.files,
        );
    });
    listen(area, "dragend", () => finishDrag(false));
    let ignoreClick = false;
    listen(area, "pointerdown", (e) => {
      ignoreClick = false;
      const handle = e.target.closest(".ne-grip");
      if (!handle || e.pointerType === "mouse" || e.shiftKey || extendBlocks) return;
      handle.setPointerCapture(e.pointerId);
      drag = {
        row: handle.closest(".ne-row"),
        pointer: e.pointerId,
        y: e.clientY,
      };
    });
    listen(area, "pointermove", (e) => {
      if (
        !drag ||
        drag.pointer !== e.pointerId ||
        (!ignoreClick && Math.abs(e.clientY - drag.y) < 7)
      )
        return;
      ignoreClick = true;
      clearBlocks();
      close();
      drag.row.classList.add("ne-dragging");
      const x = Math.max(area.getBoundingClientRect().left + 8, e.clientX);
      dropTarget(document.elementFromPoint(x, e.clientY), e.clientY, e.clientX);
      const box = scroller?.getBoundingClientRect(),
        view = window.visualViewport;
      const top = view?.offsetTop || 0,
        bottom = top + (view?.height || innerHeight);
      if (e.clientY < Math.max(top, box?.top || 0) + 64)
        scroller?.scrollBy(0, -16);
      if (e.clientY > Math.min(bottom, box?.bottom || bottom) - 60)
        scroller?.scrollBy(0, 16);
    });
    listen(area, "pointerup", (e) => {
      if (drag?.pointer === e.pointerId) finishDrag(ignoreClick);
    });
    listen(area, "pointercancel", () => finishDrag(false));

    listen(host, "keydown", key);
    listen(area, "input", onInput);
    listen(area, "compositionstart", () => {
      composing = true;
    });
    listen(area, "compositionend", (e) => {
      composing = false;
      const body = e.target.closest('[contenteditable="true"]');
      const row = body?.closest(".ne-row");
      if (row && row.dataset.type !== "pre" && finishMark(body)) emit(row);
    });
    listen(area, "change", (e) => {
      if (e.target.matches(".ne-check")) emit();
      else if (e.target.matches('input[type="checkbox"]')) {
        e.target.toggleAttribute("checked", e.target.checked);
        emit(e.target.closest(".ne-row"));
      }
    });
    for (const event of ["copy", "cut"])
      listen(host, event, (e) => {
        if (!copySelectedBlocks(e)) copyCells(e);
      });
    listen(host, "paste", paste);
    listen(area, "beforeinput", (e) => {
      if (!e.cancelable || composing || e.isComposing) return;
      const row = e.target.closest(".ne-row");
      if (
        row &&
        e.target.matches("td,th") &&
        ["historyUndo", "historyRedo"].includes(e.inputType) &&
        restoreTable(row, e.target, e.inputType === "historyRedo")
      ) {
        e.preventDefault();
        return;
      }
      if (!row || row.body !== e.target) return;
      // Soft keyboards may send beforeinput without a usable keydown event.
      if (
        e.inputType === "insertText" &&
        e.data === " " &&
        shortcut(row, currentRange(row.body))
      ) {
        e.preventDefault();
      } else if (
        e.inputType === "insertParagraph" &&
        row.dataset.type !== "pre"
      ) {
        e.preventDefault();
        if (panel?.slash) pop.querySelector(".ne-selected")?.click();
        else split(row);
      } else if (
        e.inputType === "deleteContentBackward" ||
        e.inputType === "deleteContentForward"
      ) {
        const range = currentRange(row.body),
          forward = e.inputType === "deleteContentForward";
        if (
          range?.collapsed &&
          (empty(row) || atEdge(row.body, range, forward))
        ) {
          e.preventDefault();
          join(row, forward);
        }
      }
    });
    // The trigger is outside the editable markup and follows the focused
    // cell even when a wide table is horizontally scrolled on mobile.
    function positionCellAction() {
      const cell = area.contains(hoverCell) ? hoverCell : lastBody;
      if (!cell?.matches("td,th") || !area.contains(cell)) return;
      const row = cell.closest(".ne-row"),
        trigger = row.querySelector(".ne-table-action");
      if (!trigger) return;
      const box = cell.getBoundingClientRect(),
        outer = row.getBoundingClientRect();
      const wrap = row.body.getBoundingClientRect();
      const clipped = box.right <= wrap.left || box.left >= wrap.right;
      const left = Math.max(box.left, wrap.left) - outer.left,
        right = Math.min(box.right, wrap.right) - outer.left;
      const top = box.top - outer.top,
        mid = top + box.height / 2;
      trigger.hidden = clipped;
      trigger.style.top = top + "px";
      trigger.style.left = right + "px";
      row.actionCell = cell;
      const table = cell.closest("table");
      const colY =
        table.rows[0].cells[cell.cellIndex].getBoundingClientRect().top -
        outer.top;
      for (const b of row.querySelectorAll(".ne-cell-handle")) {
        const kind = b.dataset.handle;
        b.hidden = clipped;
        const x =
          kind === "row"
            ? wrap.left - outer.left - 9
            : kind === "column"
              ? (left + right) / 2
              : kind === "comment"
                ? right - 46
                : right - 12;
        const y =
          kind === "row"
            ? mid
            : kind === "column"
              ? colY - 9
              : kind === "comment"
                ? top
                : top + box.height;
        b.style.left = x + "px";
        b.style.top = y + "px";
      }
    }
    listen(area, "pointerover", (e) => {
      const c = cellAt(e);
      if (
        gesture ||
        !c ||
        c === hoverCell ||
        !c.closest(".ne-row")?.querySelector(".ne-table-action")
      )
        return;
      hoverCell = c;
      positionCellAction();
    });
    listen(area, "pointerdown", startBlockPointer);
    listen(area, "pointerdown", startGrid);
    listen(document, "pointermove", trackBlockPointer);
    listen(document, "pointerup", releaseBlockPointer);
    listen(document, "pointercancel", releaseBlockPointer);
    listen(document, "pointermove", trackGrid);
    listen(document, "pointerup", releaseGrid);
    listen(document, "pointercancel", releaseGrid);
    listen(area, "selectstart", (e) => {
      if (gesture?.moved || gesture?.grip || blockPointer?.selecting) e.preventDefault();
    });
    listen(window, "resize", positionCellAction);
    listen(area, "scroll", positionCellAction, true);
    listen(area, "contextmenu", (e) => {
      const cell = e.target.closest("td,th");
      if (
        !cell?.closest(".ne-row")?.querySelector(".ne-table-action") ||
        e.target.closest("a,img") ||
        getSelection()?.toString()
      )
        return;
      e.preventDefault();
      cellMenu(cell);
    });
    listen(area, "focusin", (e) => {
      if (panel && !panel.row.contains(e.target)) close();
      if (e.target.matches('[contenteditable="true"]')) {
        if (!extendBlocks) clearBlocks();
        lastBody = e.target;
        hoverCell = e.target.matches("td,th") ? e.target : null;
        positionCellAction();
      }
    });
    listen(host, "click", (e) => {
      if (pop.contains(e.target) || ignoreClick || (skipBlockClick && e.detail)) return;
      const row = e.target.closest(".ne-row");
      const handle = e.target.closest(".ne-grip");
      if (row && (extendBlocks || (e.shiftKey && (handle || blockSelection)))) {
        e.preventDefault();
        const from = blockSelection?.anchor || (area.contains(lastBody) && lastBody.closest(".ne-row")) || row;
        const opening = extendBlocks;
        selectBlocks(from, row);
        if (opening) selectionActions(blockSelection.end);
        return;
      }
      const a = e.target.closest("a[href]");
      if (a) {
        const url = a.getAttribute("href");
        if (url.startsWith("#")) return;
        e.preventDefault();
        if (!validLink(url) || getSelection()?.toString()) return;
        if (a.hasAttribute("data-file") || e.ctrlKey || e.metaKey || e.shiftKey)
          window.open(url, "_blank", "noopener,noreferrer");
        else linkMenu(a);
        return;
      }
      if (e.target.closest(".ne-table-action") && row.contains(row.actionCell))
        return cellMenu(row.actionCell);
      if (handle) {
        if (blockSelection?.rows.length > 1 && blockSelection.rows.includes(row))
          return selectionActions(row);
        selectBlocks(row);
        return actions(row);
      }
      const add = e.target.closest(".ne-plus");
      if (add) return choices(row, "add", add);
      if (row?.dataset.type === "hr") return actions(row);
      if (e.target === host || e.target === area) {
        let last = area.lastElementChild;
        if (!empty(last)) {
          last = make("p");
          emit();
        }
        focus(last);
      }
    });
    listen(host, "mousedown", (e) => {
      if (
        (pop.contains(e.target) && !e.target.matches("input")) ||
        e.target.closest(".ne-plus, .ne-table-action")
      )
        e.preventDefault();
    });
    listen(document, "pointerdown", (e) => {
      dismissed = null;
      if (panel && !pop.contains(e.target)) close();
      if (
        blockSelection &&
        !pop.contains(e.target) &&
        !(area.contains(e.target) && (e.target.closest?.(".ne-grip") || ((e.shiftKey || extendBlocks) && e.target.closest?.(".ne-row"))))
      )
        clearBlocks();
      if (
        grid &&
        !pop.contains(e.target) &&
        !e.target.closest?.(".ne-cell-handle,.ne-table-action,td,th")
      )
        clearGrid();
    });
    function updateEditorSelection() {
      if (blockSelection || blockPointer?.moved) return;
      if (grid || (panel && panel.kind !== "format" && !panel.slash)) return;
      if (!blockPointer && selectCompleteNativeBlocks()) return;
      const body = document.activeElement;
      const range =
        area.contains(body) && body.matches('[contenteditable="true"]')
          ? currentRange(body)
          : null;
      if (range) {
        saved = range;
        lastBody = body;
      }
      // Restoring focus after Escape triggers selectionchange again.
      if (
        range &&
        dismissed &&
        range.startContainer === dismissed.startContainer &&
        range.endContainer === dismissed.endContainer &&
        range.startOffset === dismissed.startOffset &&
        range.endOffset === dismissed.endOffset
      )
        return;
      dismissed = null;
      if (!range || range.collapsed || !range.toString()) {
        if (panel?.kind === "format") close();
        return;
      }
      if (body.closest(".ne-row").dataset.type !== "pre") format(body, range);
    }
    listen(document, "selectionchange", updateEditorSelection);
    listen(document, "focusin", (e) => {
      if (panel && !host.contains(e.target)) close();
      if (grid && !host.contains(e.target)) clearGrid();
      if (blockSelection && !host.contains(e.target)) clearBlocks();
    });
    listen(document, "scroll", queuePlace, true);
    listen(window, "resize", queuePlace);
    listen(window.visualViewport, "scroll", queuePlace);
    listen(window.visualViewport, "resize", queuePlace);
    host._editorCleanup = () => {
      life.abort();
      cancelAnimationFrame(frame);
      close();
      clearBlocks();
    };
    return {
      getHTML: serialize,
      columns: (anchor) => columnMenu(activeRow(), anchor, null, false),
      copyPage: () => copyMarkup(serialize()),
      pasteBlocks: () => pasteBlocks(activeRow()),
      destroy: host._editorCleanup,
      focusEnd,
      insertFiles: (files) =>
        upload(
          area.contains(lastBody)
            ? lastBody.closest(".ne-row")
            : area.lastElementChild,
          files,
        ),
    };
  };
})();
