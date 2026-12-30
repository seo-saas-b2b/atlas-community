// The MCP host reads Notion and passes explicit content here. This adapter has
// no outbound transport, service credentials, workspace lookup or write path.
import "./ui/clean.js";
import "./ui/row-content.js";
import { colors, fail, types, validateRow } from "./agent_fields.mjs";

const sourceId = {
  type: "string",
  pattern:
    "^(?:[a-fA-F0-9]{32}|[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12})$",
  description: "Notion UUID, with or without dashes. Reuse it for retries.",
};
const fieldTypes = [
  ...types,
  "title",
  "rich_text",
  "phone_number",
  "people",
  "rollup",
  "relation",
  "files",
  "created_time",
  "last_edited_time",
  "created_by",
  "last_edited_by",
  "unique_id",
];
const choices = new Set(["select", "status", "multi_select"]);
const snapshots = new Set([
  "formula",
  "rollup",
  "files",
  "relation",
  "unique_id",
]);
const object = (properties, required = []) => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});
const label = { type: "string", minLength: 1, maxLength: 120 };
const option = object(
  {
    name: label,
    color: { type: "string", enum: colors },
    done: { type: "boolean" },
  },
  ["name"],
);
const property = object(
  {
    id: {
      ...label,
      description: "Stable Notion property ID used as a key in row values.",
    },
    name: label,
    type: { type: "string", enum: fieldTypes },
    options: { type: "array", maxItems: 200, items: option },
  },
  ["id", "name", "type"],
);
const cell = {
  anyOf: [
    { type: "string", maxLength: 20000 },
    { type: "boolean" },
    { type: "number" },
    { type: "array", maxItems: 100, items: label },
    { type: "null" },
  ],
};
const item = object(
  {
    id: sourceId,
    title: { type: "string", maxLength: 300 },
    type: {
      type: "string",
      enum: ["page", "database", "row"],
      default: "page",
    },
    parent: {
      ...sourceId,
      description:
        "Source parent page ID. Required for rows, where it must be their database ID.",
    },
    teamspace: {
      ...label,
      maxLength: 80,
      description:
        "Optional label on a top-level page or database only. Never grants access.",
    },
    content: {
      type: "string",
      maxLength: 200000,
      description:
        "Enhanced Markdown or the Notion <content> body. Omit credentials, expiring links and private metadata.",
    },
    icon: {
      type: "string",
      maxLength: 64,
      description: "Emoji or Atlas icon name. No image URLs.",
    },
    properties: {
      type: "array",
      maxItems: 100,
      items: property,
      description:
        "Database schema only. Send the definition once. Formulas, relations, rollups and files are display text snapshots.",
    },
    values: {
      type: "object",
      maxProperties: 100,
      additionalProperties: cell,
      description:
        "Row only. Key by the database's declared property IDs. Send numbers and booleans natively, date ranges as YYYY-MM-DD/YYYY-MM-DD, choices as names, multi-select as names[], people as display names. Supply row titles in title.",
    },
  },
  ["id", "title"],
);
function tool(name, description, inputSchema, readOnlyHint) {
  return {
    name,
    description,
    inputSchema,
    annotations: {
      readOnlyHint,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
  };
}
export const notionTools = [
  tool(
    "notion_stage",
    "Stage up to ten source items read by the host from Notion. Use a separate row item per database record and repeat calls for more items. Retry identical items only. No workspace change until commit.",
    object(
      { items: { type: "array", minItems: 1, maxItems: 10, items: item } },
      ["items"],
    ),
    false,
  ),
  tool(
    "notion_preview",
    "Check the staged tree, source coverage and conversion warnings. Read the resulting receipt before committing.",
    object({}),
    true,
  ),
  tool(
    "notion_commit",
    "Create the separate workspace only after the owner has approved the preview in Atlas. Check notion_preview.ownerApproved and submit its exact receipt.",
    object({ receipt: { type: "string", pattern: "^[a-f0-9]{64}$" } }, [
      "receipt",
    ]),
    false,
  ),
  tool(
    "notion_status",
    "Read the migration checkpoint and verification status before continuing or retrying.",
    object({}),
    true,
  ),
];

function check(condition, message) {
  if (!condition) fail(message);
}
function keys(obj, schema) {
  check(
    obj &&
      typeof obj === "object" &&
      !Array.isArray(obj) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(obj)),
    "Expected a plain object.",
  );
  check(
    Object.keys(obj).every((k) => Object.hasOwn(schema.properties, k)) &&
      schema.required.every((k) => Object.hasOwn(obj, k)),
    "Missing or unexpected Notion import fields.",
  );
}
const uuid = new RegExp(sourceId.pattern);
function id(value) {
  check(
    typeof value === "string" && uuid.test(value),
    "Expected a Notion UUID.",
  );
  return value.replaceAll("-", "").toLowerCase();
}
function text(value, max = 120, required = true) {
  check(
    typeof value === "string" &&
      value.length <= max &&
      (!required || !!value.trim()) &&
      !/[\u0000-\u001f\u007f<>]/.test(value),
    "Invalid Notion label.",
  );
  return value.trim();
}
function fieldKey(key) {
  const clean = text(key);
  check(
    key === clean && !["__proto__", "constructor", "prototype"].includes(clean),
    "Invalid source property ID.",
  );
  return clean;
}
function unique(values) {
  check(
    new Set(values).size === values.length,
    "Duplicate Notion item, property or option.",
  );
}
function field(def) {
  keys(def, property);
  check(
    fieldTypes.includes(def.type),
    "Unsupported property type. Convert it to display text first.",
  );
  const out = { id: fieldKey(def.id), name: text(def.name), type: def.type };
  if (def.options !== undefined) {
    check(
      choices.has(def.type) &&
        Array.isArray(def.options) &&
        def.options.length <= 200,
      "Invalid property options.",
    );
    out.options = def.options.map((o) => {
      keys(o, option);
      const color = o.color === undefined ? "default" : o.color;
      check(colors.includes(color), "Unknown option color.");
      const result = { name: text(o.name), color };
      if (o.done !== undefined) {
        check(
          def.type === "status" && typeof o.done === "boolean",
          "Only statuses can mark completion.",
        );
        result.done = o.done;
      }
      return result;
    });
    unique(out.options.map((o) => o.name));
  }
  return out;
}
function rowValues(values) {
  check(
    values &&
      typeof values === "object" &&
      !Array.isArray(values) &&
      [Object.prototype, null].includes(Object.getPrototypeOf(values)) &&
      Object.keys(values).length <= 100,
    "Invalid row values.",
  );
  return Object.fromEntries(
    Object.keys(values)
      .sort()
      .map((key) => {
        const v = values[key];
        check(
          v === null ||
            typeof v === "boolean" ||
            Number.isFinite(v) ||
            (typeof v === "string" && v.length <= 20000 && !v.includes("\0")) ||
            (Array.isArray(v) && v.length <= 100),
          "Invalid Notion cell value.",
        );
        for (const x of Array.isArray(v) ? v : [v]) {
          check(
            typeof x !== "string" || stripSignatures(x) === x,
            "Remove temporary URLs from cell values before staging.",
          );
        }
        return [fieldKey(key), Array.isArray(v) ? v.map((s) => text(s)) : v];
      }),
  );
}
function sourceItem(input) {
  keys(input, item);
  const type = input.type === undefined ? "page" : input.type;
  check(item.properties.type.enum.includes(type), "Unknown Notion item type.");
  const out = { id: id(input.id), type, title: text(input.title, 300, false) };
  if (input.parent !== undefined) {
    out.parent = id(input.parent);
    check(out.parent !== out.id, "An item cannot be its own parent.");
  }
  if (input.teamspace !== undefined) {
    check(
      !out.parent && type !== "row",
      "Teamspaces are top-level labels only.",
    );
    out.teamspace = text(input.teamspace, 80);
  }
  if (input.icon !== undefined) {
    const icon = text(input.icon, 64, false);
    check(
      !icon ||
        /^[\w-]+$/.test(icon) ||
        /^[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f\u20e3#*0-9]+$/u.test(
          icon,
        ),
      "Use an emoji or icon name.",
    );
    if (icon) out.icon = icon;
  }
  if (input.content !== undefined) {
    check(
      typeof input.content === "string" &&
        input.content.length <= 200000 &&
        !input.content.includes("\0"),
      "Invalid Notion content.",
    );
    const body = input.content.replaceAll("\r\n", "\n");
    const start = body.indexOf("<content>"),
      end = body.lastIndexOf("</content>");
    check(
      (start < 0 && end < 0) || (start >= 0 && end >= start + 9),
      "Incomplete Notion content. Read the complete source before staging.",
    );
    out.content = stripSignatures(
      start < 0 ? body : body.slice(start + 9, end).trim(),
    );
  }
  if (type === "database") {
    const defs = input.properties === undefined ? [] : input.properties;
    check(
      Array.isArray(defs) && defs.length <= 100,
      "Invalid database schema.",
    );
    out.properties = defs.map(field);
    unique(out.properties.map((p) => p.id));
    unique(out.properties.map((p) => p.name.toLowerCase()));
    check(
      out.properties.filter((f) => f.type === "title").length <= 1,
      "Only one title property is allowed.",
    );
  } else
    check(
      input.properties === undefined,
      "Only databases can define properties.",
    );
  if (type === "row") {
    check(out.parent, "A row requires its database's source ID.");
    out.values = rowValues(input.values === undefined ? {} : input.values);
  } else check(input.values === undefined, "Only rows can contain values.");
  return out;
}

export function validateNotionArgs(name, args = {}) {
  const match = notionTools.find((t) => t.name === name);
  if (!match) fail("Unknown Notion migration tool.", 404);
  keys(args, match.inputSchema);
  if (name === "notion_commit") {
    check(
      typeof args.receipt === "string" && /^[a-f0-9]{64}$/.test(args.receipt),
      "Expected a preview receipt.",
    );
    return { receipt: args.receipt };
  }
  if (name !== "notion_stage") return {};
  check(
    Array.isArray(args.items) &&
      args.items.length >= 1 &&
      args.items.length <= 10,
    "Stage between one and ten items per call.",
  );
  const items = args.items.map(sourceItem);
  unique(items.map((x) => x.id));
  if (new TextEncoder().encode(JSON.stringify({ items })).length > 800000)
    fail("Notion stage exceeds 800,000 bytes. Send fewer items.", 413);
  return { items };
}

const localId = (key) => "notion-" + key;
const aliases = {
  rich_text: "text",
  phone_number: "phone",
  people: "person",
  created_by: "person",
  last_edited_by: "person",
  created_time: "datetime",
  last_edited_time: "datetime",
};
const nativeFields = ["status", "priority", "due", "assignee"];
function builtin(def) {
  const name = def.name.toLowerCase();
  if (def.type === "status") return "status";
  if (def.type === "select" && /^(priority|priorité|prioridad)$/.test(name))
    return "priority";
  if (
    ["date", "datetime"].includes(def.type) &&
    /^(due|due date|deadline|échéance|date limite|fecha límite|vencimiento)$/.test(
      name,
    )
  )
    return "due";
  if (
    ["person", "people"].includes(def.type) &&
    /^(assign to|assignee|owner|responsable|asignado a)$/.test(name)
  )
    return "assignee";
}
function database(defs, warnings) {
  const db = {
    view: "table",
    properties: [],
    fieldAliases: {},
    fieldOptions: {},
    rows: [],
  };
  const fields = new Map();
  for (const [index, def] of defs.entries()) {
    if (def.type === "title") {
      fields.set(def.id, { def });
      continue;
    }
    const snapshot = snapshots.has(def.type);
    if (snapshot)
      warnings.add(
        "Formula, relation, rollup, file and unique ID properties are display snapshots. No formulas are executed or files copied.",
      );
    const type = snapshot ? "text" : aliases[def.type] || def.type;
    const field = { id: "notion-field-" + (index + 1), name: def.name, type };
    if (choices.has(type))
      field.options = (def.options || []).map((o) => ({ ...o }));
    const alias = builtin(def);
    if (alias && !db.fieldAliases[alias]) {
      db.fieldAliases[alias] = field.id;
      if (field.options) db.fieldOptions[alias] = field.options;
    }
    fields.set(def.id, {
      def,
      field,
      names: new Set(field.options?.map((o) => o.name)),
    });
    db.properties.push(field);
  }
  db.hiddenColumns = nativeFields.filter((k) => !db.fieldAliases[k]);
  return { db, fields };
}
function dateCell(value, warnings) {
  check(typeof value === "string", "Expected a date or datetime string.");
  return value
    .split("/")
    .map((part) => {
      const timed =
        /^(\d{4}-\d\d-\d\dT\d\d:\d\d)(?::([0-5]\d)(\.\d{1,9})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)?$/.exec(
          part,
        );
      if (!timed) return part;
      if (timed[4] || Number(timed[2] || 0) || Number(timed[3] || 0))
        warnings.add(
          "Atlas dates use local minute precision. Source time zones and seconds are omitted.",
        );
      return timed[1];
    })
    .join("/");
}
function typedValue(value, info, warnings) {
  const { def, field, names } = info;
  if (snapshots.has(def.type))
    return Array.isArray(value) ? value.join(", ") : String(value);
  if (field.type === "person" && Array.isArray(value)) {
    if (value.length > 1)
      warnings.add(
        "Multiple people are stored together as display names. No invitations are sent.",
      );
    return value.join(", ");
  }
  if (field.type === "date" || field.type === "datetime")
    return dateCell(value, warnings);
  if (choices.has(field.type)) {
    if (value === "" && field.type !== "multi_select") return "";
    const labels = field.type === "multi_select" ? value : [value];
    check(Array.isArray(labels), "Expected an array of multi-select labels.");
    const normalized = labels.map((v) => text(v));
    unique(normalized);
    for (const name of normalized) {
      if (names.has(name)) continue;
      check(names.size < 200, "Too many distinct choices.");
      names.add(name);
      field.options.push({ name, color: "default" });
    }
    return field.type === "multi_select" ? normalized : normalized[0];
  }
  if (field.type === "url" && value) {
    let u;
    try {
      u = new URL(value);
    } catch {}
    check(
      u && !u.username && !u.password && !sensitiveURL(value),
      "Provide an ordinary public URL without credentials or temporary signatures.",
    );
  }
  return value;
}
function record(item, meta, notesHTML, warnings) {
  const { db, fields } = meta;
  const cells = { title: item.title };
  const row = { id: localId(item.id) };
  if (item.icon) row.emoji = item.icon;
  for (const [key, value] of Object.entries(item.values)) {
    const info = fields.get(key);
    check(
      info,
      "Unknown row property. Stage the complete database schema before preview.",
    );
    if (value === null) continue;
    if (info.def.type === "title") {
      check(value === item.title, "Conflicting row title.");
      continue;
    }
    cells[info.field.id] = typedValue(value, info, warnings);
  }
  // Check generated IDs against the same typed rules as normal API writes.
  // Never pass a source property name through as a key on a live Atlas row.
  Object.assign(
    row,
    validateRow({ properties: db.properties, rows: [] }, cells),
  );
  for (const [native, key] of Object.entries(db.fieldAliases)) {
    if (Object.hasOwn(row, key)) row[native] = row[key];
  }
  if (notesHTML) {
    row.notesHTML = notesHTML;
    row.notes = globalThis.rowContentText(notesHTML);
  }
  return row;
}
const sensitiveURL = (source) =>
  /(?:[?&]|&amp;)(?:x-amz-[\w-]+|x-goog-[\w-]+|access_token|token|key|signature|sig|credential|api_key)=/i.test(
    source,
  ) || /^https?:\/\/[^/?#]*@/i.test(source);
// Do this before serializing staging items so temporary media secrets do
// not persist in the intermediate database or in the final workspace.
const omitted = "[temporary link omitted]";
function stripSignatures(value) {
  return value.replace(/https?:\/\/[^\s"'<>]+/gi, (s) =>
    sensitiveURL(s) ? omitted : s,
  );
}
function body(item, refs, targets, warnings) {
  if (!item.content) return "";
  const source = item.content;
  if (
    /<(?:image|img|file|video|audio|pdf|embed|unknown)\b|!\[|notion-file-block:\/\//i.test(
      source,
    )
  )
    warnings.add(
      "Attachments and embeds are represented by links or labels only. No binary content was fetched.",
    );
  if (
    /<(?:columns?|toggle|synced_block|unsupported|omitted|unknown)\b/i.test(
      source,
    )
  )
    warnings.add(
      "Columns, toggles, synced or unsupported blocks may be flattened or omitted. Compare the preview with the source.",
    );
  if (source.includes(omitted))
    warnings.add("Credential-bearing or temporary media links were removed.");
  const result = globalThis.rowContentHTML(
    { id: item.id, notes: source },
    refs,
  );
  return result
    .replace(/<img\b[^>]*>/gi, "")
    .replace(/<a href="([^"]*)"/gi, (all, href) => {
      const internal =
        /^#page=([a-f0-9]{32})(?:&amp;row=([a-f0-9]{32}))?$/.exec(href);
      if (internal) {
        const [, page, row] = internal;
        if (
          !targets.has(page) ||
          targets.get(page).type === "row" ||
          (row &&
            (targets.get(row)?.parent !== page ||
              targets.get(row)?.type !== "row"))
        )
          return "<a";
        return (
          '<a href="#page=' +
          localId(page) +
          (row ? "&amp;row=" + localId(row) : "") +
          '"'
        );
      }
      return /^(https?:\/\/|mailto:|tel:)/i.test(href) && !sensitiveURL(href)
        ? all
        : "<a";
    });
}

// Call after staging is complete, not once per HTTP chunk. References can point
// to pages received later, and large databases use separate row items.
export function mapNotionItems(items) {
  check(Array.isArray(items), "Expected a list of staged items.");
  const normalized = items.map(sourceItem);
  unique(normalized.map((i) => i.id));
  const targets = new Map(normalized.map((i) => [i.id, i]));
  const refs = new Map();
  const warnings = new Set();
  for (const i of normalized) {
    if (i.type === "row") continue;
    refs.set(i.id, {
      id: i.id,
      title: i.title,
      ...(i.type === "database" ? { db: { rows: [] } } : {}),
    });
  }
  for (const i of normalized) {
    if (i.type !== "row") continue;
    const db = refs.get(i.parent)?.db;
    check(db, "Missing parent database for a row. Stage it before preview.");
    db.rows.push({ id: i.id, title: i.title });
  }
  const linkIndex = [...refs.values()];
  const pages = [];
  const schemas = new Map();
  for (const i of normalized) {
    if (i.type === "row") continue;
    const page = {
      id: localId(i.id),
      title: i.title,
      html: body(i, linkIndex, targets, warnings) || "<p></p>",
      atlasBlocks: true,
    };
    if (i.parent) {
      const parent = targets.get(i.parent);
      if (parent?.type === "row") {
        page.parent = localId(parent.parent);
        warnings.add(
          "Subpages of database rows are attached to the containing database.",
        );
      } else page.parent = localId(i.parent);
    }
    if (i.teamspace) page.teamspace = i.teamspace;
    if (i.icon) page.icon = i.icon;
    if (i.type === "database") {
      const meta = database(i.properties, warnings);
      schemas.set(i.id, meta);
      page.type = "db";
      page.db = meta.db;
      if (i.content)
        warnings.add(
          "Database descriptions are retained in the page body. The primary view shows the table.",
        );
    }
    pages.push(page);
  }
  for (const i of normalized) {
    if (i.type !== "row") continue;
    const meta = schemas.get(i.parent);
    meta.db.rows.push(
      record(i, meta, body(i, linkIndex, targets, warnings), warnings),
    );
  }
  return { pages, warnings: [...warnings] };
}
