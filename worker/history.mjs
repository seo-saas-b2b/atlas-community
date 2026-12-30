import "./ui/clean.js";
import "./ui/row-content.js";

// The index is internal to the current D1 snapshot. Committing the workspace
// pointer also commits its history, using the same version and ACL checks.
const pageFields = ["title", "html", "atlasBlocks", "sourceText"];
const rowFields = ["title", "notes", "notesHTML"];
const keyFor = (pid, rid) => JSON.stringify([pid, rid]);
const pick = (item, fields) =>
  Object.fromEntries(
    fields.filter((k) => Object.hasOwn(item, k)).map((k) => [k, item[k]]),
  );
function* targets(data) {
  for (const p of data.pages) {
    if (p.deleted) continue;
    yield [keyFor(p.id, null), p, pageFields];
    for (const row of p.db?.rows || [])
      if (typeof row?.id === "string" && row.id && !row.deleted)
        yield [keyFor(p.id, row.id), row, rowFields];
  }
}
export function capture(data) {
  const values = new Map();
  for (const [key, item, fields] of targets(data))
    values.set(key, pick(item, fields));
  return values;
}
export function indexOfSnapshot(data, spaceId) {
  const index = data.__atlasRevisions;
  delete data.__atlasRevisions;
  return Array.isArray(index)
    ? index
        .filter(
          (r) =>
            typeof r?.key === "string" &&
            r.key.startsWith("revisions/" + spaceId + "/") &&
            Array.isArray(r.items),
        )
        .slice(0, 30)
    : [];
}
export async function stageRevision({
  before,
  data,
  index,
  bucket,
  s,
  author,
  id,
}) {
  if (!before) return { index };
  const contents = Object.create(null),
    items = [];
  const surviving = new Set();
  for (const [key, item, fields] of targets(data)) {
    surviving.add(key);
    const old = before.get(key);
    if (!old) continue;
    const changes = [];
    if (item.title !== old.title) changes.push("title");
    if (fields.slice(1).some((f) => item[f] !== old[f])) changes.push("body");
    if (!changes.length) continue;
    contents[key] = old;
    items.push([key, String(old.title || "").slice(0, 160), changes]);
  }
  // A removed record must not hand its history to a new record with a reused ID.
  const expired = [];
  index = index
    .map((r) => ({
      ...r,
      items: r.items.filter(([key]) => surviving.has(key)),
    }))
    .filter((r) => {
      if (r.items.length) return true;
      expired.push(r.key);
      return false;
    });
  if (!items.length) return { index, expired };
  const key = "revisions/" + s.id + "/" + id();
  const entry = {
    key,
    version: s.version,
    at: Date.now(),
    author: String(author || "").slice(0, 150),
    items,
  };
  const next = [entry, ...index];
  // Limit metadata overhead, including bulk edits. Always keep the newest.
  let budget = 600000,
    count = 0;
  for (const rev of next) {
    budget -= JSON.stringify(rev).length;
    if (count === 30 || (budget < 0 && count)) break;
    count++;
  }
  await bucket.put(key, JSON.stringify(contents));
  return {
    key,
    index: next.slice(0, count),
    expired: expired.concat(next.slice(count).map((r) => r.key)),
  };
}

function preview(item, record, pages) {
  let html;
  if (record) html = globalThis.rowContentHTML(item, pages);
  else if (item.sourceText != null && !item.atlasBlocks)
    html = globalThis.rowContentHTML({ notes: item.sourceText }, pages);
  else html = globalThis.cleanAtlasHTML(String(item.html || ""), pages);
  return {
    title: String(item.title || ""),
    text: globalThis.rowContentText(html),
  };
}
export async function versions({ b, data, index, bucket, error, restore, s }) {
  const record = Object.hasOwn(b, "rowId");
  const page = data.pages.find((p) => p.id === b.pageId && !p.deleted);
  const rows = record
    ? page?.db?.rows?.filter((r) => r?.id === b.rowId && !r.deleted)
    : null;
  const item = record
    ? typeof b.rowId === "string" && b.rowId && rows?.length === 1 && rows[0]
    : page;
  if (!item) error("Page introuvable", 404);
  const key = keyFor(page.id, b.rowId);
  const current = () => preview(item, record, data.pages);
  if (!restore && !Object.hasOwn(b, "version")) {
    const entries = [];
    for (const rev of index) {
      const match = rev.items.find((it) => it[0] === key);
      if (match)
        entries.push({
          version: rev.version,
          at: rev.at,
          author: rev.author,
          title: match[1],
          fields: match[2],
        });
    }
    return {
      entries,
      current: current(),
      version: s.version,
      accessVersion: s.accessVersion,
    };
  }
  const entry =
    Number.isSafeInteger(b.version) &&
    index.find(
      (r) => r.version === b.version && r.items.some((it) => it[0] === key),
    );
  if (!entry) error("Version introuvable", 404);
  const obj = await bucket.get(entry.key);
  if (!obj) error("Instantané indisponible", 503);
  const old = (await obj.json())[key];
  if (!old) error("Version introuvable", 404);
  if (!restore)
    return {
      current: current(),
      previous: preview(old, record, data.pages),
      version: s.version,
      accessVersion: s.accessVersion,
    };
  for (const f of record ? rowFields : pageFields) {
    if (Object.hasOwn(old, f)) item[f] = old[f];
    else delete item[f];
  }
  return { version: await restore() };
}
