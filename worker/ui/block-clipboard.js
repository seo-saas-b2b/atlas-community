(() => {
  "use strict";

  // The fallback belongs to the current tab. Clear on workspace/account changes.
  // Never poll the browser clipboard: read it only in response to a Paste action.
  let saved = null;
  let revision = 0;
  const clear = () => {
    saved = null;
    revision++;
  };
  const blank = () => ({ html: "", text: "" });
  const cleanLines = (value) => value.replace(/\r\n?/g, "\n");
  function plain(node) {
    if (node.nodeType === 3) return node.data;
    const tag = node.tagName;
    if (tag === "BR") return "\n";
    if (tag === "HR") return "---";
    if (tag === "IMG")
      return node.getAttribute("alt") || node.getAttribute("src") || "";
    if (tag === "INPUT") return node.hasAttribute("checked") ? "[x] " : "[ ] ";
    if (tag === "TR")
      return [...node.cells]
        .map((cell) => plain(cell).replace(/[\r\n\t]+/g, " "))
        .join("\t");
    if (tag === "TABLE")
      return [...(node.caption ? [node.caption] : []), ...node.rows]
        .map(plain)
        .join("\n");
    if (
      node.dataset?.columns &&
      node.children.length === Number(node.dataset.columns)
    ) {
      const cols = [...node.children].map((child) => plain(child).split("\n"));
      const n = Math.max(0, ...cols.map((col) => col.length));
      return Array.from({ length: n }, (_, i) =>
        cols.map((col) => col[i] || "").join("\t"),
      ).join("\n");
    }
    if (tag === "OL") {
      const start = node.start || 1;
      return [...node.children]
        .map((child, i) => String(start + i) + ". " + plain(child))
        .join("\n");
    }
    if (tag === "UL")
      return [...node.children].map((child) => "- " + plain(child)).join("\n");
    const parts = [...node.childNodes].map(plain);
    if (node.nodeType === 11 || node.dataset?.column === "true")
      return parts
        .map((value, i) => {
          if (
            !i ||
            !node.childNodes[i].matches?.(
              "p,div,h1,h2,h3,blockquote,table,ul,ol,pre,figure,hr",
            )
          )
            return value;
          return "\n" + value;
        })
        .join("");
    return parts.join("");
  }

  function normalize(html, text) {
    const tpl = document.createElement("template");
    // Parse in an inert template. Never insert an external clipboard subtree into
    // the live document. Atlas markup keeps formatting but never a discussion ID.
    tpl.innerHTML = html && window.safeHTML ? window.safeHTML(html) : "";
    for (const cell of tpl.content.querySelectorAll("[data-cell-id]"))
      cell.removeAttribute("data-cell-id");
    for (const layout of tpl.content.querySelectorAll("[data-columns]")) {
      for (const child of [...layout.childNodes])
        if (
          child.nodeType === 8 ||
          (child.nodeType === 3 && !child.data.trim())
        )
          child.remove();
    }
    const walker = document.createTreeWalker(
      tpl.content,
      NodeFilter.SHOW_COMMENT,
    );
    const comments = [];
    while (walker.nextNode()) comments.push(walker.currentNode);
    for (const node of comments) node.remove();
    return {
      html: tpl.innerHTML,
      text: typeof text === "string" && text !== "" ? text : plain(tpl.content),
    };
  }
  // External editors do not know Atlas's data attributes. Only add styles
  // generated from the fixed palette, never style declarations from the input.
  const inks = {
    gray: "#62656b",
    brown: "#8a583e",
    orange: "#a34503",
    gold: "#865800",
    green: "#126d47",
    blue: "#1c59bc",
    violet: "#7d40b5",
    pink: "#ae316b",
    red: "#b22f33",
  };
  function portableHTML(html) {
    if (!/data-(?:ink|bg|columns|bold|italic|underline|strike)=/.test(html))
      return html;
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const node of template.content.querySelectorAll(
      "[data-ink],[data-bg],[data-columns],[data-bold],[data-italic],[data-underline],[data-strike]",
    )) {
      const { dataset: d, style } = node;
      if (Object.hasOwn(inks, d.ink)) style.color = inks[d.ink];
      if (Object.hasOwn(inks, d.bg)) style.backgroundColor = inks[d.bg] + "26";
      if (d.bold) style.fontWeight = "bold";
      if (d.italic) style.fontStyle = "italic";
      if (d.underline || d.strike)
        style.textDecoration = [
          d.underline && "underline",
          d.strike && "line-through",
        ]
          .filter(Boolean)
          .join(" ");
      if (d.columns) {
        style.display = "grid";
        style.gridTemplateColumns = "repeat(" + d.columns + ", minmax(0, 1fr))";
        style.gap = "16px";
      }
    }
    return template.innerHTML;
  }
  function writeEvent(clipboard, html) {
    const data = normalize(html);
    if (!data.html && !data.text) return false;
    clipboard.setData("text/plain", data.text);
    clipboard.setData("text/html", portableHTML(data.html));
    saved = { ...data, mode: "rich" };
    revision++;
    return true;
  }
  async function copy(html, textAlternative) {
    const data = normalize(html, textAlternative);
    if (!data.html && !data.text) return false;
    const item = { ...data, mode: "memory" };
    saved = item;
    revision++;
    try {
      if (
        navigator.clipboard?.write &&
        typeof ClipboardItem !== "undefined" &&
        data.html
      ) {
        const rich = new ClipboardItem({
          "text/plain": new Blob([data.text], { type: "text/plain" }),
          "text/html": new Blob([portableHTML(data.html)], {
            type: "text/html",
          }),
        });
        await navigator.clipboard.write([rich]);
        item.mode = "rich";
        return item.mode;
      }
    } catch {
      /* Safari or a managed browser may only allow plain text. */
    }
    if (saved !== item) return false;
    try {
      if (navigator.clipboard?.writeText && data.text) {
        await navigator.clipboard.writeText(data.text);
        item.mode = "text";
        return item.mode;
      }
    } catch {
      /* The in-memory copy is still available via the block menu. */
    }
    return item.mode;
  }
  function recover(html, text) {
    // When the platform offers only plain text, restore formatting only if the
    // actual Clipboard content still matches the block that Atlas just wrote.
    if (!html && text && saved && cleanLines(text) === cleanLines(saved.text))
      return { html: saved.html, text: saved.text };
    return normalize(html, text);
  }
  async function readType(item, type) {
    if (!item.types.includes(type)) return "";
    const blob = await item.getType(type);
    if (blob.text) return blob.text();
    return new Response(blob).text();
  }
  async function paste() {
    const rev = revision;
    const local = () =>
      saved && revision === rev
        ? { html: saved.html, text: saved.text }
        : blank();
    // A denied write left unrelated data on the system clipboard.
    if (saved?.mode === "memory") return local();
    try {
      if (navigator.clipboard?.read) {
        const items = await navigator.clipboard.read();
        if (rev !== revision) return blank();
        const item =
          items.find((it) => it.types.includes("text/html")) ||
          items.find((it) => it.types.includes("text/plain"));
        if (!item) return blank();
        const [html, text] = await Promise.all([
          readType(item, "text/html"),
          readType(item, "text/plain"),
        ]);
        return rev === revision ? recover(html, text) : blank();
      }
    } catch {
      /* readText may be supported even if rich reads aren't. */
    }
    if (rev !== revision) return blank();
    try {
      if (navigator.clipboard?.readText) {
        const text = await navigator.clipboard.readText();
        return rev === revision ? recover("", text) : blank();
      }
    } catch {
      /* Denied read: retain only the last explicit Atlas copy. */
    }
    return local();
  }
  // An ordinary text selection or cut supersedes the block in memory. Do not
  // inspect its contents or interfere with the system keyboard shortcuts.
  document.addEventListener("copy", clear, true);
  document.addEventListener("cut", clear, true);
  window.addEventListener("pagehide", clear);
  globalThis.AtlasClipboard = {
    copy,
    writeEvent,
    paste,
    clear,
    hasCopy: () => !!saved,
    normalize,
  };
})();
