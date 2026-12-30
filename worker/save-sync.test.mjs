import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const window = {};
for (const name of ["reconcile", "save-sync", "views"])
  runInNewContext(
    readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    { window, structuredClone },
  );
const pack = (pages) => new Map(pages.map((p) => [p.id, JSON.stringify(p)]));
const page = {
  id: "sheet",
  title: "Test",
  db: {
    view: "table",
    properties: [],
    rows: [{ id: "first", title: "Draft", status: "New", cost: 1 }],
  },
};
const pages = (fields = {}) => {
  const out = structuredClone(page);
  Object.assign(out.db.rows[0], fields);
  return [out];
};
const stale = () => Object.assign(Error("stale"), { status: 409 });
const meta = { name: "Workspace", icon: "page" };
const changes = (rows, b, s) => ({
  changes: rows.filter((r) => b.get(r.id) !== s.get(r.id)),
  recordChanges: [],
});
function scenario(mine, theirs, options = {}) {
  const calls = [];
  let remote = {
    id: "w",
    ...meta,
    version: 2,
    accessVersion: 1,
    role: "editor",
    roles: { sheet: "editor" },
    data: { pages: theirs },
    ...options,
  };
  const args = {
    baseline: pack(pages()),
    snapshot: pack(mine),
    role: "editor",
    roles: { sheet: "editor" },
    baseMeta: meta,
    changes,
    request: { ...meta, id: "w", version: 1, accessVersion: 1 },
    active: () => true,
    api: async (action, data) => {
      calls.push(action);
      if (action === "load") return structuredClone(remote);
      if (data.version !== remote.version) throw stale();
      assert.equal(data.accessVersion, remote.accessVersion);
      remote.data.pages = structuredClone(data.changes);
      return { version: ++remote.version };
    },
  };
  return { calls, args, remote };
}
test("A stale save keeps concurrent changes and a subsequent edit in a still-open record cannot erase them", async () => {
  const mine = pages({ cost: 72 }),
    theirs = pages({ title: "From the team" });
  const { args, calls, remote } = scenario(mine, theirs);
  const r = await window.AtlasSaveSync.persist(args);
  assert.equal(r.merged, true);
  assert.deepEqual(calls, ["save", "load", "save"]);
  assert.deepEqual(
    remote.data.pages,
    pages({ cost: 72, title: "From the team" }),
  );
  const next = await window.AtlasSaveSync.persist({
    ...args,
    needsRefresh: true,
    baseline: pack(mine),
    snapshot: pack(pages({ cost: 75 })),
  });
  assert.equal(next.version, 4);
  assert.deepEqual(calls.slice(-2), ["load", "save"]);
  assert.deepEqual(
    remote.data.pages,
    pages({ cost: 75, title: "From the team" }),
  );
});
test("A conflict shows both versions and does not retry the same cell", async () => {
  const { args, calls } = scenario(pages({ cost: 2 }), pages({ cost: 3 }));
  await assert.rejects(
    window.AtlasSaveSync.persist(args),
    (e) =>
      e.status === 409 &&
      e.conflicts[0].field === "cost" &&
      e.conflicts[0].rowId === "first" &&
      e.other[0].db.rows[0].cost === 3,
  );
  assert.deepEqual(calls, ["save", "load"]);
});
test("Do not rebase across access revisions, role changes or workspace changes", async () => {
  for (const option of [
    { accessVersion: 2 },
    { role: "viewer" },
    { roles: { sheet: "none" } },
    { id: "another" },
  ]) {
    const { args, calls } = scenario(
      pages({ cost: 9 }),
      pages({ status: "Ready" }),
      option,
    );
    await assert.rejects(window.AtlasSaveSync.persist(args), { status: 409 });
    assert.deepEqual(calls, ["save", "load"]);
  }
});
test("Retry is bounded under repeated writes, and identical edits are acknowledged without a new revision", async () => {
  const { args, calls } = scenario(pages({ cost: 9 }), pages({ cost: 9 }));
  assert.equal((await window.AtlasSaveSync.persist(args)).version, 2);
  assert.deepEqual(calls, ["save", "load"]);
  const concurrent = scenario(pages({ cost: 8 }), pages({ status: "Ready" }));
  let posts = 0;
  const api = async (a, data) => {
    if (a === "save") {
      posts++;
      throw stale();
    }
    return concurrent.args.api(a, data);
  };
  await assert.rejects(
    window.AtlasSaveSync.persist({ ...concurrent.args, api }),
    { status: 409 },
  );
  assert.equal(posts, 3);
});
test("CSV export limits rows and fields, quotes multiline text and neutralizes spreadsheet formulas", () => {
  const file = window.AtlasViews.csv(
    ["title", "cost"],
    [
      { title: "=SUM(A1:A5)", secret: "absent", cost: -7 },
      { title: 'a,b"\\n'.replace("\\n", "\n"), cost: 0 },
    ],
    (x) => x,
    (r, k) => r[k],
  );
  assert.equal(
    file,
    '\ufeff"title","cost"\r\n"\'=SUM(A1:A5)","-7"\r\n"a,b""\n","0"\r\n',
  );
});
test("View snapshots have no copied records, properties, or mutable references", () => {
  const db = {
    view: "table",
    properties: [{ id: "a" }],
    rows: [{ id: 1 }],
    savedViews: [],
    query: { filters: [{ key: "a" }] },
    tableLayout: { widths: { a: 120 } },
    hiddenColumns: ["cost"],
  };
  const config = window.AtlasViews.capture(db);
  assert.deepEqual(Object.keys(config).sort(), [
    "hiddenColumns",
    "query",
    "tableLayout",
    "view",
  ]);
  config.query.filters[0].key = "b";
  assert.equal(db.query.filters[0].key, "a");
  window.AtlasViews.apply(db, { view: "list", cardFields: ["b"] });
  assert.equal(db.view, "list");
  assert.equal(db.query, undefined);
  assert.equal(db.tableLayout, undefined);
  assert.equal(db.rows.length, 1);
});
