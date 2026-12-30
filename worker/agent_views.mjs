// Expose identifiers and layout names, never the serialized UI, predicates,
// template bodies or per-user tab selection. Saved views do not grant rights.
import "./ui/query-rules.js";
import { cellValue, customValues, fail } from "./agent_fields.mjs";

const layouts = new Set([
  "board",
  "table",
  "list",
  "chart",
  "calendar",
  "gallery",
]);
const list = (x) => (Array.isArray(x) ? x : []);
const named = (x) =>
  typeof x?.id === "string" &&
  x.id.length &&
  x.id.length <= 128 &&
  typeof x.name === "string";
function views(db) {
  const saved = list(db.savedViews).filter(
    (x) => named(x) && layouts.has(x.config?.view),
  );
  return saved.length
    ? saved
    : [
        {
          id: "main",
          name: "",
          config: {
            view: layouts.has(db.view) ? db.view : "board",
            query: db.query,
          },
        },
      ];
}
export function catalog(db) {
  return {
    views: views(db).map(({ id, name, config }, index) => ({
      id,
      name: name.slice(0, 80) || config.view,
      layout: config.view,
      primary: index === 0,
    })),
    templates: list(db.templates)
      .filter(named)
      .map(({ id, name }) => ({
        id,
        name: name.slice(0, 100),
        isDefault: id === db.defaultTemplate,
      })),
  };
}
// Apply the same query module as the UI before pagination. Never accept a raw
// predicate, an arbitrary field name or a replacement set of records from a caller.
export function applyView(page, info, rows, viewId, pages) {
  const view = views(page.db).find((x) => x.id === viewId);
  if (!view) fail("Vue introuvable. Consultez get_schema.", 404);
  const fields = new Map(
    [...info.builtins, ...info.fields.filter((f) => !f.aliasOf)].map((f) => [
      f.id,
      f,
    ]),
  );
  const computed = new WeakMap();
  function value(row, key) {
    const field = fields.get(key);
    if (field?.type === "formula") {
      if (!computed.has(row))
        computed.set(row, customValues(page.db, row, pages));
      return computed.get(row)[key];
    }
    const v = cellValue(row[key], pages, field?.type === "person");
    if (key === "status") return v || "À faire";
    if (key === "priority") return v || "Moyenne";
    return v ?? "";
  }
  const operations = globalThis.AtlasQueryRules.create({
    db: { query: view.config.query },
    schemaLocked: true,
    columns: () => [...fields.keys()].filter((k) => k !== "title"),
    field: (k) => fields.get(k),
    fieldType: (k) => fields.get(k)?.type,
    value,
    display: (v) =>
      page.source && typeof v === "string"
        ? globalThis.cleanAtlasText(v, pages)
        : v,
    locale: "en-GB",
    yes: (v) =>
      v === true ||
      v === 1 ||
      /^(?:oui|yes|true|1|checked|__yes__)$/i.test(String(v)),
    filled: (v) =>
      v !== undefined &&
      v !== null &&
      v !== "" &&
      (!Array.isArray(v) || v.length > 0),
    splitValues: (v) => (Array.isArray(v) ? v : [String(v)]),
  });
  return operations.apply(rows);
}
