import { test } from "node:test";
import assert from "node:assert/strict";
import { agents } from "./agents.mjs";
import { validateReadFields } from "./agent_fields.mjs";

const database = () => ({
  properties: [
    { id: "public", name: "Public", type: "text" },
    { id: "secret", name: "Secret field", type: "text" },
    { id: "calc", name: "Calculated", type: "formula", formula: "secret" },
    { id: "alias", name: "Alias", type: "status" },
    { id: "odd", name: "Unsupported", type: "relation" },
  ],
  fieldAliases: { status: "alias" },
  views: [{ id: "v", name: "Secret view" }],
  rows: [
    {
      id: "r",
      title: "Hidden title",
      public: "Visible",
      secret: "Hidden value",
      notes: "Hidden notes",
      emoji: "X",
      background: "red",
      attachments: [{ name: "Hidden file" }],
    },
    {
      id: "archived",
      title: "Archived title",
      public: "Archived value",
      atlasArchived: true,
    },
  ],
});

test("read field grants accept only current canonical cell IDs", () => {
  const db = database();
  assert.deepEqual(validateReadFields(db, ["title", "status", "public"]), [
    "title",
    "status",
    "public",
  ]);
  assert.equal(validateReadFields(db, null), null);
  for (const bad of [
    [],
    false,
    ["notes"],
    ["emoji"],
    ["background"],
    ["alias"],
    ["calc"],
    ["odd"],
    ["public", "public"],
  ])
    assert.throws(() => validateReadFields(db, bad), { status: 400 });
  db.properties.push({ id: "public", type: "text" });
  assert.throws(() => validateReadFields(db, ["public"]), { status: 400 });
});

test("restricted REST and MCP reads expose only selected cells and schema", async () => {
  let state = {
    version: 1,
    data: {
      notionNames: { abc: "Hidden person" },
      pages: [
        {
          id: "db",
          title: "Database",
          type: "database",
          html: "Hidden body",
          db: database(),
        },
      ],
    },
  };
  const ctx = {
    scope: "database",
    role: "editor",
    readFields: ["public"],
    writeFields: ["public"],
    load: async () => structuredClone(state),
    save: async (version, data) => {
      state = { version: version + 1, data };
      return state.version;
    },
  };
  const call = async (path, body) =>
    agents(
      new Request(`https://example.test/${path}`, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      ctx,
    );
  const rest = async (name, args = {}) =>
    (await call(`v1/${name}`, args)).json();
  const outputs = [];
  for (const [name, args] of [
    ["list_pages", {}],
    ["get_schema", { id: "db" }],
    ["get_page", { id: "db" }],
    ["fetch", { id: "r" }],
    ["list_rows", { id: "db" }],
    ["search", { query: "Visible" }],
  ])
    outputs.push(await rest(name, args));
  assert.deepEqual(outputs[4], [{ id: "r", public: "Visible" }]);
  assert.deepEqual(
    outputs[1].fields.map((f) => f.id),
    ["public"],
  );
  assert.deepEqual(outputs[1].builtins, []);
  assert.deepEqual(outputs[1].readFields, ["public"]);
  assert.deepEqual(outputs[1].writeFields, ["public"]);
  const serialized = JSON.stringify(outputs);
  for (const secret of [
    "Hidden",
    "Secret",
    "Archived",
    "calc",
    "alias",
    "views",
    "attachments",
    "background",
    "emoji",
    "notes",
  ])
    assert.ok(!serialized.includes(secret), secret);
  for (const q of [
    "Hidden title",
    "Hidden value",
    "Hidden notes",
    "Archived value",
  ])
    assert.deepEqual(await rest("search", { query: q }), []);
  assert.equal(
    (await call("v1/list_rows", { id: "db", viewId: "v" })).status,
    403,
  );
  const rpc = async (name, args) =>
    (
      await (
        await call("mcp", {
          jsonrpc: "2.0",
          id: 1,
          method: "tools/call",
          params: { name, arguments: args },
        })
      ).json()
    ).result;
  assert.deepEqual(
    JSON.parse(
      (await rpc("search", { query: "Hidden value" })).content[0].text,
    ),
    [],
  );
  assert.deepEqual(
    JSON.parse((await rpc("fetch", { id: "r" })).content[0].text).properties,
    { public: "Visible" },
  );
  assert.equal(
    (
      await call("v1/update_row", {
        id: "db",
        rowId: "r",
        row: { public: "Changed" },
      })
    ).status,
    200,
  );
  assert.equal(state.data.pages[0].db.rows[0].secret, "Hidden value");
  ctx.readFields = ["calc"];
  assert.equal((await call("v1/list_rows", { id: "db" })).status, 400);
  assert.equal(
    (
      await call("v1/update_row", {
        id: "db",
        rowId: "r",
        row: { public: "Denied" },
      })
    ).status,
    403,
  );
  ctx.writeFields = ["calc"];
  assert.equal(
    (
      await call("v1/update_row", {
        id: "db",
        rowId: "r",
        row: { calc: "Denied" },
      })
    ).status,
    400,
  );
  ctx.writeFields = ["public"];
  ctx.readFields = null;
  const legacy = await rest("list_rows", { id: "db" });
  assert.equal(legacy[0].title, "Hidden title");
  assert.equal(legacy[0].secret, "Hidden value");
});

test("selected mentions cannot resolve through hidden names or rows", async () => {
  const personId = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
  const hiddenId = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
  const db = database();
  db.properties.push({ id: "person", name: "Person", type: "person" });
  db.rows[0].person = `user://${personId}`;
  db.rows[0].public = `<page url="/${hiddenId}"/>`;
  db.rows.push({
    id: hiddenId,
    title: "Hidden referenced title",
    atlasArchived: true,
  });
  const ctx = {
    scope: "database",
    role: "viewer",
    readFields: ["person", "public"],
    load: async () => ({
      version: 1,
      data: {
        notionNames: { [personId]: "Hidden person" },
        pages: [{ id: "db", title: "Database", db }],
      },
    }),
  };
  const call = async (name, body) =>
    await (
      await agents(
        new Request(`https://example.test/v1/${name}`, {
          method: "POST",
          body: JSON.stringify(body),
        }),
        ctx,
      )
    ).json();
  const rows = await call("list_rows", { id: "db" });
  assert.ok(!JSON.stringify(rows).includes("Hidden person"));
  assert.deepEqual(
    await call("search", { query: "Hidden referenced title" }),
    [],
  );
  assert.deepEqual(await call("search", { query: "Hidden person" }), []);
});

test("restricted reads only project rows needed for the request", async () => {
  const reads = [0, 0, 0, 0];
  const rows = reads.map((_, index) => ({
    id: `row${index}`,
    get public() {
      reads[index]++;
      return `value${index}`;
    },
  }));
  const db = {
    properties: [{ id: "public", name: "Public", type: "text" }],
    rows,
  };
  const ctx = {
    scope: "database",
    role: "viewer",
    readFields: ["public"],
    load: async () => ({
      version: 1,
      data: { pages: [{ id: "db", title: "DB", db }] },
    }),
  };
  const call = async (name, args) =>
    await (
      await agents(
        new Request(`https://example.test/v1/${name}`, {
          method: "POST",
          body: JSON.stringify(args),
        }),
        ctx,
      )
    ).json();
  await call("list_pages", {});
  assert.deepEqual(reads, [0, 0, 0, 0]);
  assert.deepEqual(await call("list_rows", { id: "db", offset: 1, limit: 1 }), [
    { id: "row1", public: "value1" },
  ]);
  assert.deepEqual(reads, [0, 1, 0, 0]);
  await call("get_page", { id: "row2" });
  assert.deepEqual(reads, [0, 1, 1, 0]);
  await call("search", { query: "value0" });
  assert.deepEqual(reads, [1, 1, 1, 0]);
});

test("restricted schema tolerates invalid unselected metadata and normalizes selected names", async () => {
  const db = {
    properties: [
      null,
      { id: "good", name: { secret: "hidden" }, type: "text" },
      { id: "missing" },
      { id: "title", type: "person" },
    ],
    rows: [{ id: "r", good: "ok", title: "name" }],
  };
  assert.throws(() => validateReadFields(db, ["missing"]), { status: 400 });
  const ctx = {
    scope: "database",
    role: "viewer",
    readFields: ["good", "title"],
    load: async () => ({
      version: 1,
      data: { pages: [{ id: "db", title: "DB", db }] },
    }),
  };
  const response = await agents(
    new Request("https://example.test/v1/get_schema", {
      method: "POST",
      body: JSON.stringify({ id: "db" }),
    }),
    ctx,
  );
  assert.equal(response.status, 200);
  const schema = await response.json();
  assert.equal(schema.fields[0].name, "good");
  assert.equal(schema.fields[0].type, "text");
  assert.equal(schema.builtins[0].type, "text");
  assert.ok(!JSON.stringify(schema).includes("hidden"));
});
