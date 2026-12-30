import assert from "node:assert/strict";
import test from "node:test";
import { agents } from "./agents.mjs";
import { openAPI } from "./agent_contract.mjs";
function fixture() {
  const pages = [
    {
      id: "tasks",
      title: "Tasks",
      db: {
        view: "table",
        properties: [{ id: "cost", name: "Budget", type: "number" }],
        savedViews: [
          { id: "main", name: "Table", config: { view: "table" } },
          {
            id: "due",
            name: "High priority",
            config: {
              view: "calendar",
              query: {
                filters: [
                  { key: "priority", op: "eq", value: "Haute" },
                  {
                    logic: "or",
                    rules: [
                      { key: "cost", op: "gt", value: 5 },
                      { key: "title", op: "contains", value: "projet" },
                    ],
                  },
                ],
                sorts: [{ key: "cost", dir: "desc" }],
              },
            },
          },
        ],
        templates: [
          {
            id: "recipe",
            name: "Recipe",
            values: { notesHTML: "secret test notes" },
          },
        ],
        defaultTemplate: "recipe",
        rows: [
          { id: "a", title: "Draft", cost: 50, priority: "Haute" },
          { id: "b", title: "Final", cost: 102, priority: "Haute" },
          { id: "c", title: "Final", cost: 200, priority: "Basse" },
          {
            id: "d",
            title: "Done",
            cost: 800,
            priority: "Haute",
            deleted: true,
          },
          { id: "e", title: "Done", cost: 2, priority: "Haute" },
          { id: "f", title: "Projet", cost: 0, priority: "Haute" },
        ],
      },
    },
  ];
  const ctx = {
    role: "viewer",
    load: async (write) => {
      assert.equal(write, false);
      return { version: 4, data: { pages } };
    },
    save: () => assert.fail("Unexpected write"),
  };
  const send = (path, input) =>
    agents(
      new Request("https://atlas.test" + path, {
        method: "POST",
        body: JSON.stringify(input),
      }),
      ctx,
    );
  const get = async (name, args = {}) => {
    const r = await send("/v1/" + name, { id: "tasks", ...args });
    assert.equal(r.status, 200);
    return r.json();
  };
  return { pages, send, get };
}
test("View discovery shares names and layout only; the same query runs before pagination through both agent APIs", async () => {
  const { pages, send, get } = fixture();
  const old = structuredClone(pages);
  const info = await get("get_schema");
  assert.deepEqual(
    info.views.map((v) => v.layout),
    ["table", "calendar"],
  );
  assert.equal(info.views[0].primary, true);
  assert.deepEqual(info.templates, [
    { id: "recipe", name: "Recipe", isDefault: true },
  ]);
  assert.doesNotMatch(
    JSON.stringify(info),
    /secret test notes|filters|notesHTML/,
  );
  assert.equal(info.rows, 5);
  assert.deepEqual(
    (await get("list_rows", { viewId: "due" })).map((r) => r.id),
    ["b", "a", "f"],
  );
  const r = await send("/mcp", {
    jsonrpc: "2.0",
    id: 12,
    method: "tools/call",
    params: {
      name: "list_rows",
      arguments: {
        id: "tasks",
        viewId: "due",
        compact: true,
        offset: 1,
        limit: 1,
      },
    },
  });
  const reply = await r.json();
  assert.equal(reply.result.isError ?? false, false);
  assert.deepEqual(
    JSON.parse(reply.result.content[0].text).map((r) => r.id),
    ["a"],
  );
  assert.deepEqual(
    (await get("list_rows")).map((r) => r.id),
    ["a", "b", "c", "e", "f"],
  );
  assert.equal(
    (await send("/v1/list_rows", { id: "tasks", viewId: "gone" })).status,
    404,
  );
  assert.equal(
    (await send("/v1/list_rows", { id: "tasks", viewId: 77 })).status,
    400,
  );
  assert.deepEqual(pages, old);
  assert.ok(
    openAPI("https://atlas.test").components.schemas.Database.properties.views,
  );
});
test("A database without named views exposes the default view and honours its filters", async () => {
  const { pages, get } = fixture();
  const db = pages[0].db;
  db.query = db.savedViews[1].config.query;
  delete db.savedViews;
  delete db.templates;
  delete db.defaultTemplate;
  const info = await get("get_schema");
  assert.deepEqual(info.views, [
    { id: "main", name: "table", layout: "table", primary: true },
  ]);
  assert.deepEqual(info.templates, []);
  assert.deepEqual(
    (await get("list_rows", { viewId: "main" })).map((r) => r.id),
    ["b", "a", "f"],
  );
});
