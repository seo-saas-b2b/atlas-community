// Process the text of one inline run at a time. Never feed Markdown into an
// HTML parser or reinterpret a link target, generated label or code block.
((root) => {
  "use strict";
  const ignored =
    "pre,code,kbd,samp,script,style,textarea,button,option,a,svg,math,[data-atlas-label]";
  const tags = new Map([
    ["*", "em"],
    ["_", "em"],
    ["**", "strong"],
    ["__", "strong"],
    ["***", "strong em"],
    ["___", "strong em"],
    ["~~", "s"],
    ["`", "code"],
  ]);
  const word = /[\p{L}\p{N}]/u;
  const hasMark = /[*_~`]/;
  const tokens =
    /(?:\b(?:https?|ftp):\/\/|\bwww\.|\bmailto:)[^\s<>"`]+|\\[\\*_~`]|\*+|_+|~+|`+|[\r\n]/gi;

  // A bounded stack allows nested marks without backtracking on malformed
  // input. A closing marker is only paired with the current opening marker.
  function scan(text, typing = false) {
    const stack = [],
      matches = [];
    let code = null;
    function append(match) {
      (stack.at(-1)?.children || matches).push(match);
    }
    function flush() {
      if (!typing) {
        for (const pending of stack)
          for (const child of pending.children) matches.push(child);
      }
      stack.length = 0;
      code = null;
    }
    for (const { index: start, 0: run } of text.matchAll(tokens)) {
      if (run === "\n" || run === "\r") {
        flush();
        continue;
      }
      if (run[0] === "`") {
        if (!code) code = { start, marker: run, children: [] };
        else if (code.marker === run) {
          if (run.length === 1 && start > code.start + 1)
            append({ ...code, end: start + 1 });
          code = null;
        }
        continue;
      }
      if (code || !hasMark.test(run[0]) || run.length > 6) continue;
      const before = text[start - 1] || "",
        after = text[start + run.length] || "";
      let used = 0;
      if (before && !/\s/.test(before) && !word.test(after)) {
        while (stack.length && run.startsWith(stack.at(-1).marker, used)) {
          const frame = stack.pop();
          used += frame.marker.length;
          append({ ...frame, end: start + used });
        }
      }
      if (
        used ||
        !tags.has(run) ||
        !after ||
        /\s/.test(after) ||
        word.test(before) ||
        before === "/"
      )
        continue;
      if (stack.length >= 16) return [];
      stack.push({ start, marker: run, children: [] });
    }
    flush();
    return matches;
  }
  function mark(doc, text, part) {
    const [tag, nested] = tags.get(part.marker).split(" ");
    const node = doc.createElement(tag);
    const parent = nested ? node.appendChild(doc.createElement(nested)) : node;
    let pos = part.start + part.marker.length;
    for (const child of part.children) {
      if (child.start > pos) parent.append(text.slice(pos, child.start));
      parent.append(mark(doc, text, child));
      pos = child.end;
    }
    const end = part.end - part.marker.length;
    if (pos < end) parent.append(text.slice(pos, end));
    return node;
  }
  function render(container) {
    if (!container || !hasMark.test(container.textContent)) return false;
    const doc = container.ownerDocument || container;
    const walker = doc.createTreeWalker(container, 4);
    const pending = [];
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (!hasMark.test(n.data) || n.parentElement?.closest(ignored)) continue;
      const parts = scan(n.data);
      if (parts.length) pending.push([n, parts]);
    }
    for (const [n, parts] of pending) {
      const fragment = doc.createDocumentFragment();
      let pos = 0;
      for (const part of parts) {
        if (pos < part.start) fragment.append(n.data.slice(pos, part.start));
        fragment.append(mark(doc, n.data, part));
        pos = part.end;
      }
      if (pos < n.length) fragment.append(n.data.slice(pos));
      n.replaceWith(fragment);
    }
    return pending.length > 0;
  }
  function type(body) {
    if (!body) return false;
    const doc = body.ownerDocument;
    const selection = doc.getSelection();
    if (!selection?.rangeCount || !selection.isCollapsed) return false;
    const n = selection.focusNode,
      end = selection.focusOffset;
    if (
      n?.nodeType !== 3 ||
      !body.contains(n) ||
      !hasMark.test(n.data[end - 1]) ||
      n.parentElement?.closest(ignored) ||
      word.test(n.data[end] || "")
    )
      return false;
    const lineStart = n.data.lastIndexOf("\n", end - 1) + 1;
    const text = n.data.slice(lineStart, end);
    const part = scan(text, true).at(-1);
    if (!part || part.end !== text.length) return false;
    const node = mark(doc, text, part);
    const suffix = n.splitText(end);
    n.deleteData(lineStart + part.start, part.end - part.start);
    suffix.before(node);
    if (!n.length) n.remove();
    // Keep an unformatted text insertion point, including at the end of a
    // block. No whitespace or invisible placeholder is added to saved content.
    selection.collapse(suffix, 0);
    return true;
  }
  root.AtlasInlineMarks = { render, type };
})(globalThis);
