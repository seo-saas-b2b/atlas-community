import { agents } from "./agents.mjs";
import assert from "node:assert/strict";
let state = {
  name: "Private",
  version: 1,
  data: {
    settings: { secret: true },
    pages: [
      { id: "p", title: "Visible", html: "hello" },
      { id: "d", title: "Deleted", deleted: true },
    ],
  },
};
const ctx = {
  role: "viewer",
  load: async () => structuredClone(state),
  save: async (v, d) => {
    assert.equal(v, state.version);
    state.data = d;
    return ++state.version;
  },
};
async function call(name, args = {}) {
  return agents(
    new Request("https://example.com/v1/" + name, {
      method: "POST",
      body: JSON.stringify(args),
    }),
    ctx,
  );
}
assert.deepEqual(await (await call("list_pages")).json(), [
  { id: "p", title: "Visible", icon: "", type: "" },
]);
assert.equal((await call("get_page", { id: "d" })).status, 404);
assert.equal(
  (await call("update_page", { id: "p", text: "change" })).status,
  403,
);
ctx.role = "editor";
assert.equal(
  (await call("update_page", { id: "p", text: "<script>bad</script>" })).status,
  200,
);
assert.equal(state.data.pages[0].html, "bad");
assert.equal(state.version, 2);
const response = await agents(
  new Request("https://example.com/mcp", {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  }),
  ctx,
);
const advertised = (await response.json()).result.tools;
assert.deepEqual(
  advertised.map((t) => t.name).sort(),
  [
    "search",
    "fetch",
    "list_pages",
    "get_page",
    "get_schema",
    "list_rows",
    "create_page",
    "update_page",
    "add_row",
    "update_row",
    "create_property",
    "update_property",
  ].sort(),
);

// Model a new, untouched Notion import separately from a page that an agent
// just edited. Explicit Atlas edits must not be reinterpreted as legacy markup.
assert.equal(state.data.pages[0].atlasBlocks, true);
state.data.pages.push({
  id: "legacy",
  title: "Accueil",
  source: "notion",
  html: "<p>&lt;ul&gt;&lt;li&gt;A&lt;/li&gt;&lt;li&gt;B&lt;/li&gt;&lt;/ul&gt;</p><table><tr><th>Catégorie</th><td>12</td></tr></table>",
});
const home = await (await call("get_page", { id: "legacy" })).json();
assert.equal(home.text.replace(/\n+/g, "\n"), "A\nB\nCatégorie\t12");
assert.equal(
  (await (await call("search", { query: "&lt;li&gt;" })).json()).length,
  0,
);

const discussion = [
  { id: "note", name: "Exemple", text: "D'accord", author: "author", at: 123 },
];
const rich =
  '<h2>Préparation</h2><p><strong>Rendez-vous</strong> à 14 h</p><ul><li data-task="true"><input type="checkbox" checked disabled>Réserver</li></ul>';
const media = { "attachment:1": "/media/image-1" };
state.data.pages.push(
  {
    id: "db",
    title: "Planning",
    type: "db",
    db: {
      rows: [
        {
          id: "rich",
          title: "Tâche",
          status: "À faire",
          notes: "Ancien aperçu",
          notesHTML: rich,
          comments: structuredClone(discussion),
          notionMedia: media,
        },
        {
          id: "imported",
          title: "Import",
          notes: "## Section\n\n- [ ] À faire\n- [x] Fait",
        },
        {
          id: "archived",
          title: "Retirée",
          notes: "Texte supprimé",
          deleted: true,
        },
      ],
    },
  },
  {
    id: "child",
    title: "Détail",
    sourceText: "## Sous-page\n\n**Important**",
    html: "",
  },
);
const get = async (id, offset = 0) => {
  const response = await call("get_page", { id, offset });
  assert.equal(response.status, 200);
  return response.json();
};
const current = () => state.data.pages.find((p) => p.id === "db").db.rows[0];
const patch = (row) => call("update_row", { id: "db", rowId: "rich", row });
const projected = "Préparation\nRendez-vous à 14 h\n[x] Réserver";
const record = await get("rich");
assert.equal(record.text, projected);
assert.equal(record.type, "row");
assert.equal(record.parent, "db");
assert.equal(record.nextOffset, null);
assert.equal((await get("rich", 4)).text, projected.slice(4));
assert.equal((await get("imported")).text, "Section\n[ ] À faire\n[x] Fait");
assert.equal((await get("child")).text, "Sous-page\nImportant");
assert.equal((await call("get_page", { id: "archived" })).status, 404);
const previews = await (await call("list_rows", { id: "db" })).json();
assert.equal(previews.length, 2);
assert.equal((await get("db")).rows, 2);
const [preview] = previews;
const search = async (query) =>
  (await (await call("search", { query })).json()).map((p) => p.id);
assert.deepEqual(await search("Rendez-vous à 14 h"), ["db"]);
assert.deepEqual(await search("Ancien aperçu"), []);
assert.deepEqual(await search("<strong>"), []);
assert.deepEqual(await search("Texte supprimé"), []);
assert.equal(
  (
    await call("update_row", {
      id: "db",
      rowId: "archived",
      row: { title: "Invalide" },
    })
  ).status,
  404,
);
assert.equal(preview.notes, projected);
assert.ok(!("notesHTML" in preview || "notionMedia" in preview));
ctx.role = "viewer";
assert.equal((await patch({ notes: "Contenu interdit" })).status, 403);
ctx.role = "editor";
const priorVersion = state.version;
for (const row of [
  { notesHTML: "<h1>Test</h1>" },
  { comments: [] },
  { notionMedia: {} },
  { recordSupplement: false },
]) {
  assert.equal((await patch(row)).status, 400);
}
assert.equal(state.version, priorVersion);
assert.equal(
  (await patch({ status: "Terminé", title: "Renommée" })).status,
  200,
);
assert.equal(current().notesHTML, rich);
assert.equal(current().notes, "Ancien aperçu");
assert.deepEqual(current().comments, discussion);
assert.deepEqual(current().notionMedia, media);
assert.equal((await get("rich")).text, projected);
const markdown = "## Mise à jour\n\n- [x] Relire";
assert.equal((await patch({ notes: markdown })).status, 200);
assert.equal((await get("rich")).text, "Mise à jour\n[x] Relire");
assert.equal(current().notes, markdown);
assert.ok(!Object.hasOwn(current(), "notesHTML"));
assert.equal(current().recordSupplement, true);
assert.equal(current().status, "Terminé");
assert.deepEqual(current().comments, discussion);
assert.deepEqual(current().notionMedia, media);
const longBody = "Détail\n" + "a".repeat(20250);
assert.equal((await patch({ notes: longBody })).status, 200);
const part1 = await get("rich");
assert.equal(part1.nextOffset, 20000);
const part2 = await get("rich", part1.nextOffset);
assert.equal(part2.nextOffset, null);
assert.equal(part1.text + part2.text, longBody);
assert.equal((await patch({ notes: "" })).status, 200);
assert.equal((await get("rich")).text, "");
assert.deepEqual(current().comments, discussion);
assert.equal(
  (await call("update_page", { id: "child", text: "Contenu modifié" })).status,
  200,
);
assert.equal((await get("child")).text, "Contenu modifié");
console.log("Agent tests passed");

// Typed data and API discovery use the exact same contracts as MCP.
const spec = await (
  await agents(new Request("https://example.com/openapi.json"), ctx)
).json();
assert.equal(spec.openapi, "3.1.0");
assert.equal(spec.servers[0].url, "https://example.com");
assert.deepEqual(spec.security, [{ BearerAuth: [] }]);
for (const tool of advertised) {
  const operation = spec.paths["/v1/" + tool.name]?.post;
  assert.equal(operation.operationId, tool.name);
  assert.deepEqual(
    operation.requestBody.content["application/json"].schema,
    tool.inputSchema,
  );
  assert.equal(typeof tool.annotations.readOnlyHint, "boolean");
}
const rpc = async (method, params = {}, path = "/v1/mcp", context = ctx) => {
  const response = await agents(
    new Request("https://example.com" + path, {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 12, method, params }),
    }),
    context,
  );
  assert.equal(response.status, 200);
  const x = await response.json();
  assert.equal(x.id, 12);
  return x;
};
const mcp = async (name, args, path = "/v1/mcp") => {
  const { result } = await rpc("tools/call", { name, arguments: args }, path);
  assert.ok(!result.isError, result.content[0]?.text);
  return JSON.parse(result.content[0].text);
};
const discovery = await rpc("server/discover");
for (const protocolVersion of discovery.result.supportedVersions) {
  assert.equal(
    (await rpc("initialize", { protocolVersion })).result.protocolVersion,
    protocolVersion,
  );
}
assert.equal((await rpc("unknown")).error.code, -32601);
assert.deepEqual((await rpc("tools/list")).result.tools, advertised);
assert.equal(
  (
    await agents(
      new Request("https://example.com/mcp", {
        method: "POST",
        body: JSON.stringify({
          jsonrpc: "2.0",
          method: "notifications/initialized",
        }),
      }),
      ctx,
    )
  ).status,
  202,
);
assert.equal(
  (await agents(new Request("https://example.com/v1/get_schema"), ctx)).status,
  405,
);
assert.equal((await call("get_schema", { id: "p" })).status, 400);
assert.equal((await call("get_schema", {})).status, 400);
assert.equal(
  (await call("get_schema", { id: "db", unknown: true })).status,
  400,
);
assert.equal((await call("list_pages", { offset: -1 })).status, 400);
assert.equal((await call("invalid_tool", {})).status, 404);
const options = [
  { name: "Client", color: "purple" },
  { name: "Urgent", color: "red" },
];
const create = (name, type, extra = {}) =>
  call("create_property", { id: "db", name, type, ...extra });
const getSchema = async () => mcp("get_schema", { id: "db" }, "/mcp");
let fields = await getSchema();
assert.equal(fields.version, state.version);
assert.deepEqual(
  fields.builtins.map((x) => x.id),
  ["title", "status", "priority", "due", "assignee"],
);
assert.equal(
  fields.builtins[1].options.find((o) => o.name === "Terminé").color,
  "green",
);
ctx.role = "viewer";
assert.equal((await create("Tags", "multi_select", { options })).status, 403);
assert.equal(
  (
    await call("update_property", {
      id: "db",
      propertyId: "priority",
      color: "gray",
    })
  ).status,
  403,
);
assert.equal(
  (
    await rpc("tools/call", {
      name: "update_row",
      arguments: { id: "db", rowId: "rich", row: { title: "test" } },
    })
  ).result.isError,
  true,
);
ctx.role = "editor";
const stable = state.version;
for (const [name, type, more] of [
  ["", "text"],
  ["Tags", "not-a-type"],
  ["Tag", "select", { color: "cyan" }],
  ["T", "number", { options }],
  ["T", "date", { options }],
  ["T", "select", { options: [{ name: "A" }, { name: "A" }] }],
  ["T", "multi_select", { options: [{ name: "A", color: "black" }] }],
])
  assert.equal((await create(name, type, more)).status, 400);
assert.equal(
  (await create("Tags", "select", { options, ifVersion: stable - 1 })).status,
  409,
);
assert.equal(state.version, stable);
const sample = {
  multi_select: ["Client", "Urgent"],
  select: "Urgent",
  status: "Client",
  checkbox: true,
  number: 2.5,
  date: "2028-02-29",
  datetime: "2026-03-16T08:30/2026-03-17T09:00",
  person: "Camille",
  url: "https://example.com/abc",
  email: "sample@example.org",
  phone: "+33 000 000",
  text: "A & B < 50",
};
const ids = {};
for (const type of Object.keys(sample)) {
  const result = await create("Champ " + type, type, {
    color: "brown",
    ...(["select", "multi_select", "status"].includes(type) ? { options } : {}),
    ifVersion: state.version,
  });
  assert.equal(result.status, 200);
  const value = await result.json();
  assert.equal(value.version, state.version);
  assert.equal(value.field.type, type);
  assert.equal(value.field.color, "brown");
  ids[type] = value.field.id;
}
assert.equal((await create("Champ text", "text")).status, 409);
const typed = Object.fromEntries(
  Object.entries(sample).map(([k, v]) => [ids[k], v]),
);
const inserted = await mcp("add_row", {
  id: "db",
  ifVersion: state.version,
  row: {
    ...typed,
    title: "Plan",
    background: "yellow",
    due: "2026-03-10T09:45",
  },
});
assert.deepEqual((await get(inserted.rowId)).properties, typed);
const added = (await (await call("list_rows", { id: "db" })).json()).find(
  (r) => r.id === inserted.rowId,
);
for (const [k, v] of Object.entries(typed)) assert.deepEqual(added[k], v);
assert.equal(added.background, "yellow");
const invalidBefore = structuredClone(state);
for (const row of [
  { [ids.checkbox]: "true" },
  { [ids.number]: "1" },
  { [ids.multi_select]: "Client" },
  { [ids.multi_select]: ["Client", "Client"] },
  { [ids.select]: "Unknown" },
  { [ids.person]: {} },
  { [ids.datetime]: "2026-02-29" },
  { [ids.url]: "javascript:void(0)" },
  { [ids.email]: "address" },
  { due: "2026-03-10T24:00" },
  { due: "2026-03-10/2026-03-01" },
  { due: "2026-01-01T10:00/2026-01-01T09:00" },
  { due: "2026-04-31" },
  { status: "undocumented" },
  { background: "not-a-color" },
  { id: "xyz" },
  { deleted: true },
  { attachments: [] },
  { foo: 1 },
  JSON.parse('{"__proto__":true}'),
  { constructor: true },
  { notes: ["oops"] },
  { [ids.date]: false },
])
  assert.equal((await patch(row)).status, 400);
assert.equal(
  (
    await call("update_row", {
      id: "db",
      rowId: "rich",
      row: { title: "test" },
      ifVersion: 1,
    })
  ).status,
  409,
);
assert.deepEqual(state, invalidBefore);
const fast = await mcp("list_rows", {
  id: "db",
  offset: 2,
  limit: 1,
  compact: true,
});
assert.equal(fast.length, 1);
assert.equal(fast[0].id, inserted.rowId);
assert.deepEqual(fast[0][ids.multi_select], sample.multi_select);
for (const key of ["notes", "comments", "attachments"])
  assert.equal(Object.hasOwn(fast[0], key), false);
assert.equal((await mcp("list_pages", { limit: 1 })).length, 1);
assert.equal(
  (await call("list_rows", { id: "db", compact: "true" })).status,
  400,
);
assert.equal((await call("list_pages", { limit: 101 })).status, 400);
const amended = await mcp("update_property", {
  id: "db",
  propertyId: ids.multi_select,
  name: "Catégories",
  color: "blue",
  options: [
    { name: "Client", color: "pink" },
    { name: "Publié", color: "green" },
  ],
});
assert.equal(amended.field.id, ids.multi_select);
assert.equal(amended.field.name, "Catégories");
assert.equal(amended.field.color, "blue");
assert.deepEqual(amended.field.options, [
  { name: "Client", color: "pink" },
  options[1],
  { name: "Publié", color: "green" },
]);
assert.deepEqual((await get(inserted.rowId)).properties[ids.multi_select], [
  "Client",
  "Urgent",
]);
assert.equal(
  (
    await patch({
      [ids.multi_select]: ["Publié"],
      [ids.checkbox]: false,
      [ids.number]: null,
    })
  ).status,
  200,
);
assert.equal(current()[ids.checkbox], false);
assert.equal(current()[ids.number], null);
assert.equal(
  (
    await call("update_property", {
      id: "db",
      propertyId: ids.multi_select,
      type: "number",
    })
  ).status,
  400,
);
assert.equal(
  (await call("update_property", { id: "db", propertyId: "none", name: "N" }))
    .status,
  404,
);
assert.equal(
  (await call("update_property", { id: "db", propertyId: "status", name: "N" }))
    .status,
  400,
);

const db = state.data.pages.find((p) => p.id === "db").db;
db.fieldOptions = {
  status: [
    { name: "Waiting", color: "blue" },
    { name: "Backlog", color: "gray" },
  ],
  priority: [
    { name: "Urgent", color: "red" },
    { name: "Normal", color: "green" },
  ],
};
db.properties.push({ id: "prop_4", name: "Status", type: "status" });
db.fieldAliases = { status: "prop_4" };
assert.equal((await patch({ prop_4: "Waiting" })).status, 200);
assert.equal(current().status, "Waiting");
assert.equal(current().prop_4, "Waiting");
assert.equal((await patch({ status: "Terminé" })).status, 200);
assert.equal(current().prop_4, "Terminé");
assert.equal(
  (await patch({ status: "Waiting", prop_4: "Backlog" })).status,
  400,
);
fields = await getSchema();
assert.equal(fields.fields.find((f) => f.id === "prop_4").aliasOf, "status");
assert.deepEqual(fields.fields, (await get("db")).fields);
await mcp("update_property", {
  id: "db",
  propertyId: "prop_4",
  options: [{ name: "Waiting", color: "yellow" }],
});
const liveDB = state.data.pages.find((p) => p.id === "db").db;
assert.equal(liveDB.fieldOptions.status.length, 2);
assert.equal(liveDB.fieldOptions.status[0].color, "yellow");
const imported = await mcp("add_row", {
  id: "db",
  row: { title: "Nouvelle fiche" },
});
const parsed = await get(imported.rowId);
assert.equal(parsed.status, "Backlog");
assert.equal(parsed.priority, "Normal");
assert.equal(parsed.properties.prop_4, "Backlog");
const failContext = {
  ...ctx,
  load: async () => {
    throw new Error("unpublished internal details");
  },
};
assert.equal(
  (
    await rpc(
      "tools/call",
      { name: "list_pages", arguments: {} },
      "/mcp",
      failContext,
    )
  ).result.content[0].text,
  "Internal error.",
);
console.log("Atlas typed fields, MCP and REST contracts passed");
const locked = state.data.pages.find((p) => p.id === "db").db;
locked.structureLocked = true;
assert.equal(
  (await call("create_property", { id: "db", name: "Budget", type: "number" }))
    .status,
  403,
);
locked.rows.push({
  id: "old",
  title: "Archived record 16",
  atlasArchived: true,
});
const active = await (
  await call("list_rows", { id: "db", compact: true })
).json();
assert(!active.some((row) => row.id === "old"));
for (const name of ["fetch", "get_page"]) {
  assert.equal((await call(name, { id: "old" })).status, 404);
  const result = await rpc("tools/call", { name, arguments: { id: "old" } });
  assert.equal(result.result.isError, true);
}
assert.equal(locked.rows.at(-1).id, "old");
assert.equal(
  (await getSchema()).rows,
  locked.rows.filter((row) => !row.deleted && !row.atlasArchived).length,
);
assert.deepEqual(
  await (await call("search", { query: "Archived record 16" })).json(),
  [],
);
