import { test } from "node:test";
import assert from "node:assert/strict";
import { agents } from "./agents.mjs";
import { validateWriteFields } from "./agent_fields.mjs";

const database = () => ({
  properties: [
    { id: "custom", name: "Custom", type: "text" },
    { id: "calc", name: "Calculated", type: "formula" },
    { id: "statusAlias", name: "Status alias", type: "status" },
  ],
  fieldAliases: { status: "statusAlias" },
  rows: [
    {
      id: "r",
      title: "Before",
      status: "À faire",
      statusAlias: "À faire",
      custom: "before",
      notes: "old",
    },
  ],
});

test("grant validation accepts only distinct exact writable IDs", () => {
  const db = database();
  assert.equal(validateWriteFields(db, null), null);
  assert.deepEqual(
    validateWriteFields(db, [
      "title",
      "custom",
      "notes",
      "emoji",
      "background",
    ]),
    ["title", "custom", "notes", "emoji", "background"],
  );
  for (const bad of [
    false,
    {},
    [],
    ["statusAlias"],
    ["calc"],
    ["Custom"],
    ["id"],
    ["title", "title"],
    [null],
  ])
    assert.throws(() => validateWriteFields(db, bad), { status: 400 });
  assert.throws(() => validateWriteFields({}, ["title"]), { status: 400 });
  db.properties.push({ id: "custom", name: "Duplicate", type: "text" });
  assert.throws(() => validateWriteFields(db, ["custom"]), { status: 400 });
});

test("REST and MCP enforce field permissions atomically and advertise available operations", async () => {
  let state = {
    version: 1,
    data: { pages: [{ id: "db", title: "DB", db: database() }] },
  };
  const ctx = {
    scope: "database",
    role: "editor",
    writeFields: ["custom"],
    load: async () => structuredClone(state),
    save: async (version, data) => {
      assert.equal(version, state.version);
      state = { version: version + 1, data };
      return state.version;
    },
  };
  const call = (path, body) =>
    agents(
      new Request("https://example.test/" + path, {
        method: "POST",
        body: JSON.stringify(body),
      }),
      ctx,
    );
  const rest = (name, row) => call("v1/" + name, { id: "db", rowId: "r", row });
  assert.equal((await rest("update_row", { custom: "ok" })).status, 200);
  assert.equal(state.data.pages[0].db.rows[0].custom, "ok");
  assert.equal(
    (await rest("update_row", { custom: "bad", title: "bad" })).status,
    403,
  );
  assert.equal(state.data.pages[0].db.rows[0].custom, "ok");
  assert.equal(
    (await call("v1/add_row", { id: "db", row: { custom: "x" } })).status,
    403,
  );
  const rpc = (method, params = {}) =>
    call("mcp", { jsonrpc: "2.0", id: 1, method, params });
  let names = (await (await rpc("tools/list")).json()).result.tools.map(
    (t) => t.name,
  );
  assert.ok(names.includes("update_row"));
  assert.ok(!names.includes("add_row"));
  let result = await (
    await rpc("tools/call", {
      name: "update_row",
      arguments: { id: "db", rowId: "r", row: { notes: "denied" } },
    })
  ).json();
  assert.equal(result.result.isError, true);
  assert.equal(state.data.pages[0].db.rows[0].notes, "old");
  ctx.writeFields = [];
  names = (await (await rpc("tools/list")).json()).result.tools.map(
    (t) => t.name,
  );
  assert.ok(!names.includes("add_row") && !names.includes("update_row"));
  ctx.writeFields = ["title"];
  assert.equal(
    (await call("v1/add_row", { id: "db", row: { title: "New" } })).status,
    200,
  );
  const created = state.data.pages[0].db.rows.at(-1);
  assert.equal(created.title, "New");
  assert.equal(created.statusAlias, "À faire");
  ctx.writeFields = ["status"];
  assert.equal((await rest("update_row", { status: "En cours" })).status, 200);
  assert.equal(state.data.pages[0].db.rows[0].statusAlias, "En cours");
  assert.equal(
    (await rest("update_row", { statusAlias: "À faire" })).status,
    403,
  );
  assert.deepEqual(
    (await (await call("v1/get_schema", { id: "db" })).json()).writeFields,
    ["status"],
  );
  ctx.writeFields = null;
  assert.equal((await rest("update_row", { title: "Legacy" })).status, 200);
  ctx.role = "viewer";
  assert.equal((await rest("update_row", { title: "Denied" })).status, 403);
});
