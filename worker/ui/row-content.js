// Read both older Notion exports and native Atlas row documents.
// Only an intentional change in the editor replaces the original notes.
(function (root) {
  "use strict";
  const entities = {
    amp: "&",
    lt: "<",
    gt: ">",
    quot: '"',
    apos: "'",
    nbsp: "\u00a0",
  };
  const decode = (s) =>
    String(s).replace(
      /&(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-f]{1,6});/gi,
      (whole, key) => {
        if (Object.hasOwn(entities, key)) return entities[key];
        const n = Number(key.slice(1).replace(/^x/i, "0x"));
        return n && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff)
          ? String.fromCodePoint(n)
          : whole;
      },
    );
  const escape = (s) =>
    String(s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  const localMedia = /^\/media\/[\w.-]+$/;
  function attr(tag, name) {
    const m = new RegExp(
      "\\s" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')",
      "i",
    ).exec(tag);
    return decode(m?.[1] ?? m?.[2] ?? "");
  }
  const link = (url, label, fallback) =>
    '<a href="' +
    escape(url) +
    '">' +
    (!label && fallback ? root.atlasGeneratedLabel(fallback) : escape(label)) +
    "</a>";
  function fileMarkup(url, label, isImage, row) {
    // Internal Notion file references are not directly fetchable. Link to the
    // originating block rather than sending its private URI to an image proxy.
    const media = row.notionMedia;
    const mapped = media && Object.hasOwn(media, url) ? media[url] : undefined;
    const localPath = typeof mapped === "string" ? mapped : mapped?.url;
    if (typeof localPath === "string" && localMedia.test(localPath))
      url = localPath;
    const ref = /^notion-file-block:\/\/([\da-f-]{32,36})\//i.exec(url);
    if (ref) {
      const block = ref[1].replace(/-/g, "");
      const page = String(row.id || "").replace(/-/g, "");
      const path = /^[a-f\d]{32}$/i.test(page) ? page + "#" + block : block;
      return link(
        "#notion-block-" + path,
        label,
        isImage ? "notionImage" : "notionFile",
      );
    }
    if (isImage && localMedia.test(url))
      return '<img src="' + url + '" alt="' + escape(label) + '">';
    return link(url, label, isImage ? "image" : "file");
  }
  function formatted(s) {
    return escape(decode(s))
      .replace(
        /(?<![\\*])\*\*\*(?=\S)([^*\n]+)(?<![\\\s])\*\*\*(?!\*)/g,
        "<strong><em>$1</em></strong>",
      )
      .replace(
        /(?<![\\*])\*\*(?=\S)([^*\n]+)(?<![\\\s])\*\*(?!\*)/g,
        "<strong>$1</strong>",
      )
      .replace(
        /(?<![\\\w])__(?=\S)([^_\n]+)(?<![\\\s])__(?!\w)/g,
        "<strong>$1</strong>",
      )
      .replace(/(?<!\\)~~(?=\S)([^~\n]+)(?<![\\\s])~~/g, "<s>$1</s>")
      .replace(
        /(?<![\w*\\])\*(?=\S)([^*\n]+)(?<![\\\s])\*(?![\w*])/g,
        "<em>$1</em>",
      )
      .replace(/(?<![\w\\])_(?=\S)([^_\n]+)(?<![\\\s])_(?!\w)/g, "<em>$1</em>")
      .replace(/\\([\\:$#\[\]()|-])/g, "$1");
  }
  function inline(s, row, asLabel = false) {
    // Keep each link, code literal and tag opaque while matching emphasis
    // across inline runs, e.g. **[text](url)** or **<span ...>text</span>**.
    s = s.replaceAll("\0", "\ufffd");
    const tokens =
      /<code\b[^>]*>[\s\S]*?<\/code>|`[^`\n]+`|<(?:page|mention|a)\b[^>]*>[^<>]*<\/(?:page|mention|a)>|<\/?[a-z][\w-]*(?:\s[^<>]*)?\/?>|!?\[(?:\\.|[^\[\]\\\n])*\]\((?:<[^<>\n]+>|(?:[^\s()<>]|\([^\s()<>]*\))+)\)|https?:\/\/[^\s<>"`]+/gi;
    const opaque = [];
    let start = 0,
      text = "";
    for (const match of s.matchAll(tokens)) {
      const token = match[0];
      text += s.slice(start, match.index) + "\0" + opaque.length + "\0";
      start = match.index + token.length;
      let out = "";
      if (token[0] === "`" || /^<code\b/i.test(token)) {
        const code =
          token[0] === "`"
            ? token.slice(1, -1)
            : decode(token.replace(/^<code\b[^>]*>|<\/code>$/gi, ""));
        out += "<code>" + escape(code) + "</code>";
      } else if (asLabel) {
        // Labels may contain emphasis and code, but no nested interactive
        // elements. Preserve readable URL text without auto-linking it.
        if (token[0] !== "<") out = escape(token);
        else if (
          /^<\/?(?:b|i|u|s|strong|em|del|strike|mark|span)\b/i.test(token)
        )
          out = token;
      } else if (/^<(?:image|img|file|video|audio|pdf)\b/i.test(token)) {
        out += fileMarkup(
          attr(token, "source") || attr(token, "src") || attr(token, "url"),
          attr(token, "alt") || attr(token, "name"),
          /^<(?:image|img)\b/i.test(token),
          row,
        );
      } else if (/^<unknown\b/i.test(token)) {
        // Preserve the original block destination for unsupported embeds.
        const url = attr(token, "url").replace(
          /^https:\/\/(?:app\.)?notion\.com\/p\/([\da-f]{32}#[\da-f]{32})$/i,
          "#notion-block-$1",
        );
        out += link(url, attr(token, "alt"), "notionOpen");
      } else if (token[0] === "<") {
        out += token;
      } else if (token[0] === "[" || token[0] === "!") {
        const pos = token.indexOf("](");
        const label = decode(token.slice(token.indexOf("[") + 1, pos));
        const url = decode(
          token.slice(pos + 2, -1).replace(/^<([^<>]+)>$/, "$1"),
        ).replace(/ /g, "%20");
        out +=
          token[0] === "!"
            ? fileMarkup(
                url,
                label.replace(/\\([~:$*_\[\]|-])/g, "$1"),
                true,
                row,
              )
            : label
              ? '<a href="' +
                escape(url) +
                '">' +
                inline(label, row, true) +
                "</a>"
              : link(url, url);
      } else {
        const url = decode(token.replace(/[.,!?:;)\]]+$/, ""));
        out += link(url, url) + escape(token.match(/[.,!?:;)\]]+$/)?.[0] || "");
      }
      opaque.push(out);
    }
    return formatted(text + s.slice(start)).replace(
      /\0(\d+)\0/g,
      (_, index) => opaque[index],
    );
  }

  // Notion uses one pair of tags per checklist block. Normalize adjacent
  // and nested blocks into the same indented stream as Markdown checklists.
  // Keeping the parent's slot lets us close nested items in a single pass.
  function todoLines(lines) {
    const result = [],
      stack = [];
    let fence = false;
    const finish = () => {
      const { attrs, indent, index, parts } = stack.pop();
      const body = parts
        .join("<br>")
        .replace(/<br>(?=<\/?(?:ol|ul|li)\b)/gi, "")
        .replace(/(<(?:ol|ul|li)\b[^>]*>)<br>/gi, "$1");
      result[index] = indent + "<todo" + attrs + ">" + body + "</todo>";
    };
    for (const line of lines) {
      const text = line.trim();
      if (/^```/.test(text)) {
        fence = !fence;
        result.push(line);
        continue;
      }
      if (fence) {
        result.push(line);
        continue;
      }
      const parent = stack.at(-1);
      const open = /^([ \t]*)<todo\b([^<>]*)>\s*$/i.exec(line);
      if (open && !text.endsWith("/>")) {
        const indent = parent ? parent.indent + "  " : open[1];
        stack.push({ attrs: open[2], indent, index: result.length, parts: [] });
        result.push("");
      } else if (parent && /^<\/todo>$/i.test(text)) {
        finish();
      } else if (!parent) {
        result.push(line);
      } else if (/^(?:(?:[-*+•]|\d+[.)])\s+|<todo\b)/i.test(text)) {
        result.push(parent.indent + "  " + text);
      } else if (text) {
        parent.parts.push(text);
      }
    }
    while (stack.length) finish();
    return result;
  }
  function rowContentHTML(row, pages = []) {
    if (typeof row?.notesHTML === "string") return row.notesHTML;
    const notes = String(row?.notes ?? "");
    if (!notes.trim()) return "";
    const lines = todoLines(
      notes
        .replace(/\r\n?/g, "\n")
        .replace(
          /<(page|mention)\b([^<>]*)>\s*([^<>]*?)\s*<\/\1>/gi,
          (_, kind, args, label) =>
            "<" +
            kind +
            args +
            ">" +
            label.replace(/\n+/g, " ") +
            "</" +
            kind +
            ">",
        )
        .replace(/<br\s*\/?>[ \t]*(?=•\s)/gi, "\n")
        .replace(
          /^[ \t]*<toggle\b([^<>]*)>[ \t]*\n[ \t]*([^\n]+)/gim,
          (_, attrs, title) => {
            // Keep the summary visible even when the editor does not support folds.
            const level = Number(
              /^h([123])$/i.exec(attr(" " + attrs, "heading"))?.[1] || 3,
            );
            return "#".repeat(level) + " " + title.trim();
          },
        )
        .split("\n"),
    );
    const html = [],
      lists = [];
    const cells = (line) =>
      line
        .trim()
        .slice(1, -1)
        .split(/(?<!\\)\|/)
        .map((x) => x.trim().replace(/\\\|/g, "|"));
    const isTableLine = (line) => /^\s*\|.*\|\s*$/.test(line || "");
    function close(indent = -1) {
      while (lists.length && lists.at(-1).indent > indent)
        html.push("</li></" + lists.pop().kind + ">");
    }
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i],
        text = line.trim();
      if (
        !text ||
        /^<\/?(?:toggle|columns?|synced_block|empty-block)\b[^<>]*>$/i.test(
          text,
        )
      )
        continue;
      const todo = /^([ \t]*)<todo\b([^<>]*)>(.*)<\/todo>\s*$/i.exec(line);
      const item = todo
        ? [
            line,
            todo[1],
            "-",
            "",
            "[" +
              (attr(" " + todo[2], "checked") === "true" ? "x" : " ") +
              "] " +
              todo[3],
          ]
        : /^([ \t]*)(?:([-+*•])\s+|(\d{1,6})[.)]\s+|(?=\[[ xX]\]\s+))(.+)$/.exec(
            line,
          );
      if (item) {
        const indent = item[1].replace(/\t/g, "    ").length;
        const kind = item[3] ? "ol" : "ul";
        close(indent);
        if (lists.at(-1)?.indent === indent && lists.at(-1).kind !== kind)
          close(indent - 1);
        if (lists.at(-1)?.indent !== indent) {
          lists.push({ indent, kind });
          html.push(
            "<" +
              kind +
              (kind === "ol" && item[3] !== "1"
                ? ' start="' + item[3] + '"'
                : "") +
              ">",
          );
        } else html.push("</li>");
        html.push(
          "<li" +
            (todo ? root.atlasNotionTints(todo[2]) : "") +
            ">" +
            inline(item[4], row),
        );
        continue;
      }
      close();
      const heading = /^(#{1,6})\s+(.+)$/.exec(text);
      if (/^```/.test(text)) {
        const code = [];
        while (++i < lines.length && !/^```\s*$/.test(lines[i].trim()))
          code.push(lines[i]);
        html.push("<pre><code>" + escape(code.join("\n")) + "</code></pre>");
      } else if (
        isTableLine(text) &&
        isTableLine(lines[i + 1]) &&
        cells(lines[i + 1]).every((s) => /^:?-{2,}:?$/.test(s))
      ) {
        const tr = (line, cell) =>
          "<tr>" +
          cells(line)
            .map((x) => "<" + cell + ">" + inline(x, row) + "</" + cell + ">")
            .join("") +
          "</tr>";
        html.push("<table><tbody>" + tr(text, "th"));
        i++;
        while (isTableLine(lines[i + 1])) html.push(tr(lines[++i], "td"));
        html.push("</tbody></table>");
      } else if (
        /^<(h[1-6]|todo|quote|callout|p)\b[^<>]*>$/i.test(text) &&
        !text.endsWith("/>")
      ) {
        const tag = /^<(\w+)/.exec(text)[1].toLowerCase();
        const end = "</" + tag + ">",
          parts = [];
        while (
          i + 1 < lines.length &&
          lines[i + 1].trim().toLowerCase() !== end
        )
          parts.push(lines[++i]);
        if (i + 1 < lines.length) i++;
        const body = parts.map((s) => inline(s.trim(), row)).join("<br>");
        if (tag === "todo") html.push("<p>" + text + body + "</todo></p>");
        else {
          const type =
            tag === "p"
              ? "p"
              : tag.startsWith("h")
                ? "h" + Math.min(Number(tag[1]), 3)
                : "blockquote";
          html.push(
            "<" +
              type +
              root.atlasNotionTints(text) +
              ">" +
              body +
              "</" +
              type +
              ">",
          );
        }
      } else if (heading) {
        const h = "h" + Math.min(3, heading[1].length);
        html.push("<" + h + ">" + inline(heading[2], row) + "</" + h + ">");
      } else if (/^(?:-{3,}|_{3,}|\*{3,})$/.test(text)) {
        html.push("<hr>");
      } else if (/^>\s?/.test(text)) {
        html.push(
          "<blockquote>" +
            inline(text.slice(1).trimStart(), row) +
            "</blockquote>",
        );
      } else if (/^<p\s*\/>$/i.test(text)) {
        html.push("<p></p>");
      } else if (/^<(li|ul|ol|table|blockquote|pre)\b/i.test(text)) {
        // A child list can close many lines before the next sibling.
        // Stop at the closing tag of the original parent, not the child.
        const name = /^<(\w+)/.exec(text)[1].toLowerCase();
        const boundary = new RegExp("<(/?)" + name + "\\b[^>]*>", "gi");
        const parts = [];
        let depth = 0,
          current = text;
        for (;;) {
          parts.push(current);
          for (const m of current.matchAll(boundary)) depth += m[1] ? -1 : 1;
          if (i + 1 >= lines.length) break;
          if (depth <= 0 && !(name === "li" && /^\s*<li\b/i.test(lines[i + 1])))
            break;
          current = lines[++i];
        }
        let block = parts.join("\n");
        if (name === "li") block = "<ul>" + block + "</ul>";
        if (/^<table\b/i.test(block)) {
          block = block.replace(
            /(<t[dh]\b[^>]*>)\s*([\s\S]*?)\s*(<\/t[dh]>)/gi,
            (_, start, body, end) => start + inline(body, row) + end,
          );
          if (/^<table\b[^>]*header-row="true"/i.test(block))
            block = block.replace(/<tr\b[^>]*>[\s\S]*?<\/tr>/i, (firstRow) =>
              firstRow.replace(/<(\/?)td\b/gi, "<$1th"),
            );
        }
        if (/^<(?:ol|ul)\b/i.test(block)) {
          block = block
            .replace(
              /(<\/?(?:ol|ul|li)\b[^>]*>)\s*(?=<\/?(?:li|ul|ol)\b)/gi,
              "$1",
            )
            .replace(/(<li\b[^>]*>)\s+/gi, "$1")
            .replace(/[ \t]*\n\s*(?=<(?:ul|ol)\b)/gi, "")
            .replace(/\s+<\/li>/gi, "</li>");
        }
        html.push(block);
      } else if (/^<(callout|quote)\b[^<>]*>.*<\/\1>$/i.test(text)) {
        const start = text.indexOf(">");
        html.push(
          "<blockquote" +
            root.atlasNotionTints(text.slice(0, start)) +
            ">" +
            inline(text.slice(start + 1, text.lastIndexOf("</")), row) +
            "</blockquote>",
        );
      } else if (/^<(?:p|div|h[123]|hr)\b/i.test(text)) {
        html.push(inline(text, row));
      } else {
        const markup = inline(text, row);
        html.push(
          /^<img [^<>]+>$/.test(markup)
            ? "<figure>" + markup + "</figure>"
            : "<p>" + markup + "</p>",
        );
      }
    }
    close();
    // Source-only attachments must open Notion, never a link back to this same
    // Atlas record. Resolve this restricted block pattern after local page routing.
    return root
      .cleanAtlasHTML(html.join(""), pages)
      .replace(
        /<a href="#notion-block-([\da-f]{32}(?:#[\da-f]{32})?)">/gi,
        '<a href="https://www.notion.so/$1">',
      );
  }

  // Search and agents read the plain projection of the editor document. Keep
  // checked state, numbering, line boundaries and cell separators without markup.
  function rowContentText(html, display = false) {
    let source = String(html ?? "").replace(
      /<(script|style|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi,
      "",
    );
    if (display && root.AtlasI18n && source.includes("data-atlas-label")) {
      source = source.replace(
        /<span data-atlas-label="([A-Za-z0-9-]+)">([^<>]*)<\/span>/g,
        (markup, key, label) => {
          const phrase = root.atlasLabelText(key);
          return phrase && phrase === label
            ? escape(root.atlasLabelText(key, true))
            : markup;
        },
      );
    }
    const stack = [];
    let out = "";
    function newline() {
      if (out && !out.endsWith("\n")) out += "\n";
    }
    for (const match of source.matchAll(/<[^<>]*>|[^<]+|</g)) {
      const token = match[0],
        tag = /^<(\/?)([\w-]+)/.exec(token);
      if (!tag) {
        out += decode(token);
        continue;
      }
      const closing = !!tag[1],
        type = tag[2].toLowerCase();
      if (type === "ul" || type === "ol") {
        newline();
        if (closing) stack.pop();
        else
          stack.push({ kind: type, count: Number(attr(token, "start") || 1) });
      } else if (type === "li") {
        newline();
        if (!closing) {
          const list = stack.at(-1);
          out += "  ".repeat(Math.max(0, Math.min(64, stack.length - 1)));
          if (!/\sdata-task\b/i.test(token))
            out += list?.kind === "ol" ? list.count++ + ". " : "- ";
        }
      } else if (type === "input" && attr(token, "type") === "checkbox") {
        out += /\schecked\b/i.test(token) ? "[x] " : "[ ] ";
      } else if (type === "img") {
        out += attr(token, "alt") || root.atlasLabelText("image", display);
      } else if (type === "br") out += "\n";
      else if (type === "hr") {
        newline();
        out += "---\n";
      } else if (closing && (type === "td" || type === "th")) out += "\t";
      else if (
        closing &&
        /^(?:p|div|h[1-6]|pre|blockquote|figure|tr|table)$/.test(type)
      )
        newline();
    }
    return out
      .replace(/\t\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
  }
  root.rowContentHTML = rowContentHTML;
  root.rowContentText = rowContentText;
})(typeof window === "undefined" ? globalThis : window);
