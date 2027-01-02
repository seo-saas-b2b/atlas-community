import { colors, types, fail } from "./agent_fields.mjs";

export const databaseAgentRole = "database-editor";
const databaseWrites = new Set(["add_row", "update_row"]);
export function canWriteAgent(ctx, name) {
  if (ctx.role !== "editor") return false;
  if (ctx.scope !== "database") return ctx.readFields == null;
  if (!databaseWrites.has(name)) return false;
  if (ctx.writeFields == null) return ctx.readFields == null;
  if (!Array.isArray(ctx.writeFields) || !ctx.writeFields.length) return false;
  if (ctx.readFields != null) {
    if (!Array.isArray(ctx.readFields)) return false;
    const allowed = new Set(ctx.readFields);
    if (!ctx.writeFields.every((id) => allowed.has(id))) return false;
  }
  return name !== "add_row" || ctx.writeFields.includes("title");
}

const id = {
  type: "string",
  minLength: 1,
  description:
    "Atlas ID from list_pages. For get_page and fetch this may also be a row ID.",
};
const offset = { type: "integer", minimum: 0 };
const limit = { type: "integer", minimum: 1, maximum: 100, default: 100 };
const compact = {
  type: "boolean",
  default: false,
  description:
    "Return only IDs and field values. Comments are never included. Compact mode also skips card bodies and attachment metadata.",
};
const string = { type: "string" };
const title = { type: "string", maxLength: 300 };
const bodyText = { type: "string", maxLength: 20000 };
const label = { type: "string", minLength: 1, maxLength: 120 };
const ifVersion = {
  type: "integer",
  minimum: 1,
  description:
    "Optional workspace version returned by get_schema, get_page or a prior write. Stale versions return 409.",
};
const color = { type: "string", enum: colors };
const options = {
  type: "array",
  minItems: 1,
  maxItems: 200,
  items: {
    type: "object",
    properties: { name: label, color },
    required: ["name"],
    additionalProperties: false,
  },
  description:
    "Choices for select, multi_select or status. Existing names are recolored in place. New names are appended.",
};
const row = {
  type: "object",
  minProperties: 1,
  description:
    "Keys are field IDs from get_schema. Send select/status labels, multi_select as an array of labels, number as number, checkbox as boolean, person as a name, date/datetime as YYYY-MM-DD or YYYY-MM-DDTHH:mm. An optional end follows a slash, e.g. 2026-03-16T08:30/2026-03-17T09:00. Clear text, dates, custom selects or people with an empty string, numbers with null and multi_select with [].",
  properties: {
    title: string,
    assignee: string,
    status: string,
    priority: string,
    due: string,
    emoji: { type: "string", maxLength: 64 },
    background: color,
    notes: {
      type: "string",
      maxLength: 80000,
      description:
        "Replace the complete card body with text or Markdown. Omit to keep existing rich blocks.",
    },
  },
  additionalProperties: {
    anyOf: [
      { type: "string" },
      { type: "number" },
      { type: "boolean" },
      { type: "null" },
      { type: "array", maxItems: 100, uniqueItems: true, items: string },
    ],
  },
};
function tool(name, description, properties, required) {
  return {
    name,
    description,
    inputSchema: {
      type: "object",
      properties,
      required,
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: !properties.ifVersion,
      destructiveHint: name === "update_page" || name === "update_row",
      openWorldHint: false,
    },
  };
}

export const tools = [
  tool(
    "search",
    "Search visible pages and cards by keyword, returning their parent pages.",
    { query: { type: "string", minLength: 1, maxLength: 200 } },
    ["query"],
  ),
  tool("fetch", "Read a page or card by ID.", { id }, ["id"]),
  tool(
    "list_pages",
    "List up to 100 visible pages per offset.",
    { offset, limit },
    [],
  ),
  tool(
    "get_page",
    "Read a page or card, its workspace version, typed properties and up to 20,000 characters per call. Continue at nextOffset.",
    { id, offset },
    ["id"],
  ),
  tool(
    "get_schema",
    "Read the available columns and version. Respect readFields and writeFields when present. Only full reads include aliases, saved views and template names.",
    { id },
    ["id"],
  ),
  tool(
    "list_rows",
    "List up to 100 visible rows with field IDs as keys. Optional viewId applies saved filters and sorts before paging. Attachments expose name, type and size only. Comments are excluded. Column-limited tokens return only IDs and approved cells, without viewId, body or attachments.",
    {
      id,
      offset,
      limit,
      compact,
      viewId: {
        type: "string",
        minLength: 1,
        maxLength: 128,
        description:
          "Optional ID from get_schema.views. Applies the saved query, not collapsed groups or temporary settings. Uses UTC for relative dates and en-GB sorting. Column visibility is presentation only.",
      },
    },
    ["id"],
  ),
  tool(
    "create_page",
    "Create a plain text page.",
    { title, text: bodyText, ifVersion },
    ["title"],
  ),
  tool(
    "update_page",
    "Rename a page or replace its full body with plain text. Omit text to preserve the existing content.",
    { id, title, text: bodyText, ifVersion },
    ["id"],
  ),
  tool(
    "create_property",
    "Create an empty custom database property. Return its ID, options and new workspace version.",
    {
      id,
      name: label,
      type: { type: "string", enum: types },
      color,
      options,
      formula: {
        type: "string",
        minLength: 1,
        maxLength: 2000,
        description:
          'Expression for a formula property. Reference a field by prop("Name") or [Name]. Formula results are read-only.',
      },
      ifVersion,
    },
    ["id", "name", "type"],
  ),
  tool(
    "update_property",
    "Rename a custom property, set its background color, or merge choice labels and colors without removing old values.",
    {
      id,
      propertyId: { type: "string", minLength: 1 },
      name: label,
      color,
      options,
      formula: {
        type: "string",
        minLength: 1,
        maxLength: 2000,
        description:
          'Expression for a formula property. Reference a field by prop("Name") or [Name]. Formula results are read-only.',
      },
      ifVersion,
    },
    ["id", "propertyId"],
  ),
  tool(
    "add_row",
    "Add a database card. Use get_schema for supported property IDs and values.",
    { id, row, ifVersion },
    ["id", "row"],
  ),
  tool(
    "update_row",
    "Update only the supplied fields of a card. Omit notes to preserve rich blocks and attachments.",
    { id, rowId: { type: "string", minLength: 1 }, row, ifVersion },
    ["id", "rowId", "row"],
  ),
];

export function validateArgs(name, args) {
  const tool = tools.find((t) => t.name === name);
  if (!tool) fail("Outil inconnu.", 404);
  if (!args || typeof args !== "object" || Array.isArray(args))
    fail("Arguments invalides.");
  const { properties, required } = tool.inputSchema;
  for (const key of required)
    if (!Object.hasOwn(args, key)) fail("Argument requis : " + key + ".");
  for (const [key, value] of Object.entries(args)) {
    if (!Object.hasOwn(properties, key)) fail("Argument non pris en charge.");
    const spec = properties[key];
    if (spec.type === "boolean" && typeof value !== "boolean")
      fail("Booléen attendu pour " + key + ".");
    if (
      spec.type === "integer" &&
      (!Number.isSafeInteger(value) ||
        value < spec.minimum ||
        value > (spec.maximum ?? Infinity))
    )
      fail("Entier invalide pour " + key + ".");
    if (
      spec.type === "string" &&
      (typeof value !== "string" ||
        value.length < (spec.minLength || 0) ||
        value.length > (spec.maxLength ?? Infinity))
    )
      fail("Texte invalide pour " + key + ".");
  }
  return !tool.annotations.readOnlyHint;
}

export const release = "0.11.0";
export const protocols = [
  "2026-07-28",
  "2025-11-25",
  "2025-06-18",
  "2025-03-26",
];
export function openAPI(origin) {
  const ref = (name) => ({ $ref: "#/components/schemas/" + name });
  const obj = (properties, required = Object.keys(properties)) => ({
    type: "object",
    properties,
    required,
  });
  const array = (items) => ({ type: "array", items });
  const version = { type: "integer", minimum: 1 };
  const page = { id: string, title: string, type: string, icon: string };
  const fields = {
    views: array(
      obj({
        id: string,
        name: string,
        layout: string,
        primary: { type: "boolean" },
      }),
    ),
    templates: array(
      obj({ id: string, name: string, isDefault: { type: "boolean" } }),
    ),
    fields: array(ref("Property")),
    builtins: array(ref("Property")),
    aliases: { type: "object", additionalProperties: string },
    readFields: {
      ...array(string),
      description: "Only these columns are visible. Saved views, templates, formulas and record bodies are unavailable.",
    },
    writeFields: array(string),
    rows: { type: "integer", minimum: 0 },
  };
  const schemas = {
    Property: obj(
      {
        id: string,
        name: string,
        type: { type: "string", enum: types },
        color,
        options: array(obj({ name: string, color })),
        formula: string,
        readOnly: { type: "boolean" },
        aliasOf: string,
      },
      ["id", "name", "type", "color"],
    ),
    Summary: obj(page, ["id", "title", "type"]),
    Database: obj({ id: string, title: string, version, ...fields }, [
      "id",
      "title",
      "version",
      "fields",
      "builtins",
      "rows",
    ]),
    Page: obj(
      {
        ...page,
        ...fields,
        version,
        text: string,
        nextOffset: { type: ["integer", "null"] },
        database: { type: "boolean" },
        parent: string,
        status: string,
        priority: string,
        assignee: string,
        due: string,
        background: color,
        properties: { type: "object", additionalProperties: true },
      },
      ["id", "type", "version"],
    ),
    Row: obj(
      {
        id: string,
        title: string,
        status: string,
        assignee: string,
        priority: string,
        due: string,
        emoji: string,
        background: color,
        notes: string,
        nextOffset: offset,
        attachments: array({
          ...obj(
            {
              name: string,
              type: string,
              size: { type: "integer", minimum: 0 },
            },
            ["name"],
          ),
          additionalProperties: false,
        }),
      },
      ["id"],
    ),
    PropertyWrite: obj({ id: string, version, field: ref("Property") }),
    Write: obj({ id: string, version }),
  };
  const responses = {
    list_pages: array(ref("Summary")),
    search: array(ref("Summary")),
    get_page: ref("Page"),
    fetch: ref("Page"),
    get_schema: ref("Database"),
    list_rows: array(ref("Row")),
    add_row: obj({ id: string, rowId: string, version }),
    update_row: ref("Write"),
    create_page: obj({ page: ref("Summary"), version }),
    update_page: ref("Write"),
    create_property: ref("PropertyWrite"),
    update_property: ref("PropertyWrite"),
  };
  const err = {
    description: "Request rejected",
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["error"],
          properties: { error: string },
        },
      },
    },
  };
  return {
    openapi: "3.1.0",
    info: {
      title: "Atlas Workspace API",
      version: release,
      description:
        "Send JSON by POST to /v1/{operationId} or connect an MCP client to /v1/mcp with an Atlas bearer token. Read get_schema before sending typed rows. Page tokens have read-only access.",
    },
    servers: [{ url: origin }],
    components: {
      schemas,
      securitySchemes: {
        BearerAuth: {
          type: "http",
          scheme: "bearer",
          description: "Atlas token with viewer or editor role.",
        },
      },
    },
    security: [{ BearerAuth: [] }],
    paths: Object.fromEntries(
      tools.map((t) => [
        "/v1/" + t.name,
        {
          post: {
            operationId: t.name,
            summary: t.description,
            tags: [t.annotations.readOnlyHint ? "Read" : "Write"],
            requestBody: {
              required: true,
              content: { "application/json": { schema: t.inputSchema } },
            },
            responses: {
              200: {
                description: "Success",
                content: { "application/json": { schema: responses[t.name] } },
              },
              400: err,
              401: err,
              403: err,
              404: err,
              409: err,
              413: err,
            },
          },
        },
      ]),
    ),
  };
}
