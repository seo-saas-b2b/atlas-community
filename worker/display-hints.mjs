// A layout hint is bound to the exact page and original serialization.
// Only the result of the ACL-filtered view may be passed here. Keep both
// imported and edited page objects untouched, including the save baseline.
const hue = "(?:gray|brown|orange|gold|green|blue|violet|pink|red)";
const attr = ' data-(?:ink|bg)="' + hue + '"';
const markup = new RegExp(
  "^(?: ?|</?(?:strong|h2)>|</span>|<span" + attr + ">|(?:" + attr + "){1,2})$",
);
function applyStages(html, stages) {
  for (const stage of stages) {
    const parts = [];
    let pos = 0;
    for (const [at, removed, insert] of stage) {
      if (
        !Number.isSafeInteger(at) ||
        !Number.isSafeInteger(removed) ||
        at < pos ||
        removed < 0 ||
        at + removed > html.length ||
        typeof insert !== "string" ||
        !markup.test(insert)
      )
        return null;
      parts.push(html.slice(pos, at), insert);
      pos = at + removed;
    }
    parts.push(html.slice(pos));
    html = parts.join("");
  }
  return html;
}

async function formattingHints(pages, plans) {
  const hints = {};
  for (const page of pages) {
    const { id, html } = page;
    if (
      page.deleted ||
      page.db ||
      page.sourceText != null ||
      typeof html !== "string" ||
      !/^[a-f0-9]{32}$/.test(id) ||
      page.source !== "https://app.notion.com/p/" + id
    )
      continue;
    const matches = plans.filter(
      ([length, , blocks]) =>
        length === html.length && blocks === Boolean(page.atlasBlocks),
    );
    if (!matches.length) continue;
    const bytes = new TextEncoder().encode(id + "\n" + html);
    const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    const key = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join(
      "",
    );
    const plan = matches.find(([, hash]) => hash === key);
    if (!plan) continue;
    const result = applyStages(html, plan[3]);
    if (result) hints[id] = result;
  }
  return hints;
}
const sourcePrefix = "https://app.notion.com/p/";
const placeholders = new Set(["page", "home", "table"]);
const encoder = new TextEncoder();

async function originalIcon(page, icons) {
  const { id, icon } = page;
  if (
    page.deleted ||
    page.iconOverride === true ||
    !placeholders.has(icon) ||
    typeof id !== "string" ||
    !/^[0-9a-f]{32}$/.test(id) ||
    page.source !== sourcePrefix + id
  )
    return null;

  const bytes = encoder.encode(id + "\n" + icon);
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const key = Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join("");
  const value = icons.get(key);
  return value ? [id, value] : null;
}

// Call only after projecting pages to the requester's permissions.
// Keep these display values separate from the page data used for save and sync.
async function iconHints(pages, icons) {
  const pairs = await Promise.all(
    pages.map((page) => originalIcon(page, icons)),
  );
  return Object.fromEntries(pairs.filter(Boolean));
}

// Optional operator-owned metadata, kept out of the Worker, Git and saved pages.
// Read only after membership/ACL projection. No client can supply the bundle.
export async function addDisplayHints(result, bundle) {
  if (typeof bundle !== "string" || bundle.length > 8192)
    throw Error("Invalid presentation binding");
  const packed = Uint8Array.from(atob(bundle), (c) => c.charCodeAt(0));
  const decoded = await new Response(
    new Response(packed).body.pipeThrough(new DecompressionStream("gzip")),
  ).text();
  if (decoded.length > 131072)
    throw Error("Presentation binding exceeds its limit");
  const { styles, icons } = JSON.parse(decoded);
  if (!Array.isArray(styles) || !Array.isArray(icons))
    throw Error("Invalid presentation data");
  const pages = result.data.pages;
  const formatting = await formattingHints(pages, styles);
  if (Object.keys(formatting).length) result.formatting = formatting;
  result.iconHints = await iconHints(pages, new Map(icons));
}
