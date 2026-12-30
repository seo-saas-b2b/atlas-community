// Display adapters for the Notion export. Shared by the browser and the worker.
(function (root) {
  "use strict";
  const tr = globalThis.AtlasI18n?.t || ((s, ...v) => s.replace(/\{(\d+)\}/g, (_, n) => v[n]));
  // Only generated labels carry a marker. A user-authored title or caption with
  // the same wording is never a translation key. The server sees canonical text.
  const labelKeys = {
    image: "Image",
    file: "Pièce jointe",
    embed: "Contenu intégré",
    database: "Base de données",
    page: "Page Notion",
    notionImage: "Voir l’image dans Notion",
    notionFile: "Voir le fichier dans Notion",
    notionOpen: "Ouvrir dans Notion",
  };
  function labelText(key, localized = false) {
    if (Object.hasOwn(labelKeys, key)) {
      const phrase = labelKeys[key];
      return localized ? tr(phrase) : phrase;
    }
    const uid = /^user-([0-9a-f]{8})$/.exec(key)?.[1];
    if (uid) return localized ? tr("Utilisateur {0}", uid) : "Utilisateur " + uid;
    return "";
  }
  function generatedLabel(key) {
    const phrase = labelText(key);
    if (!phrase || !root.AtlasI18n) return phrase;
    return '<span data-atlas-label="' + key + '">' + escape(phrase) + '</span>';
  }
  root.atlasGeneratedLabel = generatedLabel;
  root.atlasLabelText = labelText;
  const cache = new WeakMap();
  const empty = [];
  const entities = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: "\u00a0" };
  function decode(s) {
    return s.replace(/&(?:amp;)*(amp|lt|gt|quot|apos|nbsp|#\d{1,7}|#x[\da-fA-F]{1,6});/g, (all, key) => {
      if (key in entities) return entities[key];
      const n = Number(key.slice(1).replace(/^x/, "0x"));
      return n && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : all;
    });
  }
  function escape(s) {
    return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }
  const compact = id => String(id).replace(/-/g, "").toLowerCase();
  const reference = /^(?:https?:\/\/(?:[\w-]+\.)?notion\.(?:so|com))?\/(?:p\/)?(?:[\w-]+-)?([a-f\d]{32}|[a-f\d-]{36})(?:[?#].*)?$/i;
  const person = /^user:\/\/([\da-f-]+)(?:\/.*)?$/i;
  function index(pages) {
    if (cache.has(pages)) return cache.get(pages);
    const links = new Map(), names = new Map();
    for (const p of pages) {
      if (p.deleted) continue;
      const href = "#page=" + encodeURIComponent(p.id);
      links.set(compact(p.id), { href, title: p.title });
      for (const row of p.db?.rows || []) {
        links.set(compact(row.id), { href: href + "&row=" + encodeURIComponent(row.id), title: row.title });
      }
      if (p.html?.includes("user://")) {
        const mentions = /<mention url="user:\/\/([\da-f-]+)[^"]*">([^<>]+)<\/mention>/gi;
        for (const [, id, label] of decode(p.html).matchAll(mentions)) names.set(compact(id), label);
      }
    }
    for (const [id, label] of Object.entries(pages.notionNames || {})) names.set(compact(id), label);
    const data = { links, names };
    cache.set(pages, data);
    return data;
  }
  function userLabel(id, pages) {
    return index(pages).names.get(compact(id)) || tr("Utilisateur {0}", compact(id).slice(0, 8));
  }
  function resolve(url, pages) {
    const id = reference.exec(url)?.[1];
    if (id) {
      const match = index(pages).links.get(compact(id));
      if (match) return match;
      if (url.startsWith("/")) url = "https://www.notion.so" + url;
    }
    // Never turn untrusted schemes or protocol-relative URLs into links.
    const href = /^(?:https?:\/\/|mailto:|tel:|\/(?!\/)|#)/i.test(url) && !/[\s"<>\\\x00-\x1f]/.test(url) ? url : "";
    return { href, title: id ? tr("Page Notion") : "", fallback: id ? "page" : "" };
  }
  function attr(s, key) {
    const m = new RegExp('(?:^|\\s)' + key + '\\s*=\\s*(?:"([^"]*)"|\'([^\']*)\')', "i").exec(s);
    return m ? m[1] ?? m[2] : "";
  }
  // Map Notion XML, exported HTML highlights and existing Atlas annotations
  // to the editor palette. Never copy raw CSS or unrecognized attribute values.
  const tone = (raw) => {
    const name = raw.toLowerCase();
    if (name === "purple") return "violet";
    if (name === "yellow") return "gold";
    if (name === "grey") return "gray";
    return /^(?:gray|brown|orange|gold|green|blue|violet|pink|red)$/.test(name) ? name : "";
  };
  function tints(args) {
    if (!args || !/color|highlight-|data-(?:ink|bg)/i.test(args)) return "";
    let ink = "", bg = "";
    const highlights = attr(args, "class").split(/\s+/)
      .filter(c => c.startsWith("highlight-")).map(c => c.slice(10));
    for (const name of [attr(args, "color"), ...highlights]) {
      const shade = /^([a-z]+)(?:[_-](bg|background))?$/i.exec(name);
      if (!shade) continue;
      if (shade[2]) bg = tone(shade[1]) || bg;
      else ink = tone(shade[1]) || ink;
    }
    ink = tone(attr(args, "data-ink")) || ink;
    bg = tone(attr(args, "data-bg")) || tone(attr(args, "background-color")) || bg;
    return (ink ? ' data-ink="' + ink + '"' : "") + (bg ? ' data-bg="' + bg + '"' : "");
  }
  root.atlasNotionTints = tints;
  function dateLabel(attrs) {
    return [attr(attrs, "start"), attr(attrs, "start-time")].filter(Boolean).join(" ");
  }
  function attachment(name) {
    return name === "image" ? tr("Image") : tr("Contenu intégré");
  }
  // Apply links to sanitized runs as a whole. A Notion link can have
  // several differently styled words in its label, including nested tags.
  function linkRuns(s, pages) {
    if (!s.includes("](")) return s;
    return s.replace(/<a\b[^>]*>[\s\S]*?<\/a>|<[^<>]+>|\[((?:[^\[\]<>\n]|<\/?(?:span|b|strong|i|em|s|u)(?:\s[^<>]*)?>)+)\]\(((?:https?:\/\/|mailto:|\/)(?:[^\s()<>]|\([^\s()<>]*\))+)\)/gi, (whole, text, url) => {
      if (!url) return whole;
      const { href } = resolve(decode(url), pages);
      return href ? '<a href="' + escape(href) + '">' + text + "</a>" : text;
    });
  }

  // Plain text only. Consumers must always use textContent or escape at the HTML boundary.
  function cleanText(value, pages = empty) {
    if (Array.isArray(value)) return value.map(v => cleanText(v, pages)).join(", ");
    if (value && typeof value === "object") value = value.plain_text ?? value.name ?? value.title ?? value.url ?? "";
    let s = String(value ?? "");
    if (!/[&<\[]|user:\/\//.test(s)) return s;
    if (s.includes("&")) s = decode(s);
    if (/^\s*\[\s*["{\]]/.test(s)) {
      try {
        const a = JSON.parse(s);
        if (Array.isArray(a) && a.every(x => typeof x === "string" || (x && typeof x === "object" && ("plain_text" in x || "name" in x || "title" in x || "url" in x)))) return cleanText(a, pages);
      } catch { /* Markdown links and ordinary bracketed prose are not JSON. */ }
    }
    const uid = person.exec(s)?.[1];
    if (uid) return userLabel(uid, pages);
    return s.split(/(`[^`\n]*`|<code>[\s\S]*?<\/code>)/gi).map((part, i) => {
      if (i % 2) return part.startsWith("`") ? part : "`" + part.slice(6, -7) + "`";
      return part
        .replace(/\[([^\[\]\n]+)\]\((?:https?:\/\/|mailto:|\/)[^\s()<>]+\)/gi, "$1")
        .replace(/<p(?:\s[^<>]*)?>([\s\S]*?)<\/p>/gi, "$1")
        .replace(/<(?:mention|page|database)\b([^<>]*?)\/>/gi, (_, attrs) => {
          const url = attr(attrs, "url"), id = person.exec(url)?.[1];
          return id ? userLabel(id, pages) : resolve(url, pages).title || url;
        })
        .replace(/<date\b([^<>]*)\/>/gi, (_, attrs) => dateLabel(attrs))
        .replace(/<(image|embed)\b[^<>]*\/>/gi, (_, type) => attachment(type))
        .replace(/<br\s*\/?>|<p\s*\/>/gi, "\n")
        .replace(/<\/?(?:mention|page|database|todo|quote|b|i|u|s|strong|em|a|span|mark|del|strike)(?:\s[^<>]*)?>/gi, "");
    }).join("");
  }

  const tags = new Set("p div br h1 h2 h3 ul ol li blockquote pre code hr strong b em i u s a span input img figure figcaption table thead tbody tr th td".split(" "));
  function tag(token, pages) {
    const [, end, name, args] = /^<(\/?)([\w-]+)([^<>]*)>$/.exec(token) || [];
    if (!name) return "";
    let type = name.toLowerCase();
    if (type === "mark") type = "span";
    if (type === "del" || type === "strike") type = "s";
    if (type === "todo" || type === "quote") {
      if (end) return "";
      const tagName = type === "quote" ? type : attr(args, "checked") === "true" ? "done" : "todo";
      return "<" + tagName + tints(args) + ">";
    }
    if (type === "date") return escape(dateLabel(args));
    if (["mention", "page", "database", "image", "embed"].includes(type)) {
      if (end) return "</a>";
      const url = attr(args, "url") || attr(args, "source");
      const id = person.exec(url)?.[1];
      const { href, title, fallback } = resolve(url, pages);
      const open = href ? '<a href="' + escape(href) + '">' : "<a>";
      if (!/\/\s*$/.test(args) && type !== "database") return open;
      const personName = id && index(pages).names.get(compact(id));
      const key = id ? "user-" + compact(id).slice(0,8) : fallback || (type === "database" ? "database" : type === "image" ? "image" : "embed");
      const label = personName || (!id && !fallback && title);
      const html = label ? escape(cleanText(label, pages)) : generatedLabel(key);
      if (!href && /\/\s*$/.test(args)) return html;
      return open + html + (type === "database" && !/\/\s*$/.test(args) ? "" : "</a>");
    }
    if (!tags.has(type)) return "";
    if (end) return "</" + type + ">";
    let props = "";
    if (type === "div") {
      const n = attr(args, "data-columns");
      if (/^[2-5]$/.test(n)) props = ' data-columns="' + n + '"';
      else if (attr(args, "data-column") === "true") props = ' data-column="true"';
    }
    if (type === "span") {
      const key = attr(args, "data-atlas-label");
      if (key && labelText(key)) props += ' data-atlas-label="' + key + '"';
    }
    if (type === "a") {
      const { href } = resolve(attr(args, "href"), pages);
      if (href) props += ' href="' + escape(href) + '"';
      if (attr(args, "title")) props += ' title="' + escape(attr(args, "title")) + '"';
    }
    if ((type === "a" || type === "figure") && attr(args, "data-file")) props += ' data-file="' + escape(attr(args, "data-file")) + '"';
    if (type === "img") {
      const src = attr(args, "src");
      if (!/^\/media\/[\w.-]+$/.test(src)) return "";
      props = ' src="' + src + '" alt="' + escape(attr(args, "alt")) + '"';
    }
    if (type === "li" && attr(args, "data-task")) props = ' data-task="true"';
    if (type === "input") return attr(args, "type") === "checkbox" ? checkbox(/\schecked\b/i.test(args)) : "";
    if (type === "ol" && /^\d+$/.test(attr(args, "start"))) props = ' start="' + attr(args, "start") + '"';
    if (/^(?:th|td)$/.test(type)) {
      const cell = attr(args, "data-cell-id"), scope = attr(args, "scope");
      if (/^[a-f0-9-]{36}$/.test(cell)) props += ' data-cell-id="' + cell + '"';
      if (type === "th" && /^(?:row|col)$/.test(scope)) props += ' scope="' + scope + '"';
      for (const key of ["rowspan", "colspan"]) {
        const n = attr(args, key);
        if (/^[1-9]\d?$/.test(n)) props += " " + key + '="' + n + '"';
      }
      for (const key of ["bold", "italic", "underline", "strike"])
        if (attr(args, "data-" + key) === "true") props += ' data-' + key + '="true"';
    }
    if (/^(?:span|p|div|li|h[123]|blockquote|pre|table|figure|hr|td|th)$/.test(type)) props += tints(args);
    return "<" + type + props + ">";
  }
  const checkbox = done => '<input type="checkbox"' + (done ? " checked" : "") + " disabled>";
  const task = (done, tint = "") => '<li data-task="true"' + tint + '>' + checkbox(done);

  // The importer sometimes wrapped half of a list item in a paragraph.
  // Split only these wrappers, leaving unrelated paragraphs and sublists alone.
  function listParagraph(full, body) {
    if (!/&lt;\/?(?:ol|ul|li)\b/.test(body)) return full;
    return body.split(/(&lt;\/?(?:ol|ul|li)(?: start=&quot;\d+&quot;)?&gt;)/gi).map((chunk, i) => {
      if (i % 2 || !chunk.trim()) return chunk;
      return "<p>" + chunk.trim() + "</p>";
    }).join("");
  }

  function cleanHTML(value, pages = empty) {
    const html = String(value ?? "");
    // Keep code literals inert, and only promote known escaped export tags.
    const parts = html.split(/(<pre\b[^>]*>[\s\S]*?<\/pre>|<code\b[^>]*>[\s\S]*?<\/code>|&lt;code&gt;[\s\S]*?&lt;\/code&gt;)/gi);
    const result = parts.map((part, i) => {
      if (i % 2) {
        const pre = /^<pre\b/i.test(part);
        const body = part.replace(/^<pre\b[^>]*>(?:<code\b[^>]*>)?|^<code\b[^>]*>|^&lt;code&gt;/i, "")
          .replace(/(?:<\/code>)?<\/pre>$|<\/code>$|&lt;\/code&gt;$/i, "");
        const text = body.replace(/</g, "&lt;").replace(/>/g, "&gt;");
        return pre ? "<pre" + tints(part.slice(0, part.indexOf(">"))) + "><code>" + text + "</code></pre>" : "<code>" + text + "</code>";
      }
      const safe = part
        .replace(/<p>\s*&lt;colgroup&gt;[\s\S]*?&lt;\/colgroup&gt;\s*<\/p>/gi, "")
        .replace(/<p>([\s\S]*?)<\/p>/gi, listParagraph)
        .replace(/&lt;b&gt;\s*(<\/h[123]>\s*<p>)/gi, "$1&lt;b&gt;")
        .replace(/<(script|style|iframe|object|svg|math)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
        .replace(/<[^<>]*>|[^<]+|</g, token => {
          if (token[0] === "<") return token === "<" ? "&lt;" : tag(decode(token), pages);
          return token
            .replace(/&lt;\/?(?:b|i|u|s|del|strike|strong|em|span|mark|ul|ol|li|mention|page|date|todo|quote|database|embed|image|colgroup|col|br)(?:\s(?:(?!&gt;)[^<])*)?&gt;/gi, raw => tag(decode(raw), pages))
            .replace(/&lt;a href&gt;/g, "<code>&lt;a href&gt;</code>");
        });
      return linkRuns(safe, pages);
    }).join("");
    return result
      .replace(/<p\b([^<>]*)>\s*<(todo|done)\b([^<>]*)>\s*([\s\S]*?)<\/p>/g,
        (_, attrs, state, tint, body) => "<ul>" + task(state === "done", tints(tint + attrs)) + body.trim() + "</li></ul>")
      .replace(/<li>\s*<p>\s*\[([ xX])\]([^<>]*)<(todo|done)>\s*([\s\S]*?)<\/p>/g,
        (_, mark, body, state, sub) => task(mark !== " ") + body.trim() + "<ul>" + task(state === "done") + sub.trim() + "</li></ul>")
      .replace(/<li((?: data-(?:ink|bg)="[a-z]+")*)>\s*(<p\b[^<>]*>\s*)?\[([ xX])\]\s*/g,
        (_, tint, p, mark) => task(mark !== " ", tint) + (p ? p.trimEnd() : ""))
      .replace(/<p>\s*<quote\b([^<>]*)>\s*([\s\S]*?)<\/p>/g, "<blockquote$1>$2</blockquote>")
      .replace(/<(todo|done)\b[^<>]*>\s*/g, (_, state) => "<br>" + checkbox(state === "done"))
      .replace(/<quote\b[^<>]*>/g, "")
      .replace(/<a>([^<>]*)<\/a>/g, "$1");
  }

  root.cleanAtlasHTML = cleanHTML;
  root.cleanAtlasText = cleanText;
})(typeof window === "undefined" ? globalThis : window);
