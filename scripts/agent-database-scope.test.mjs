import assert from "node:assert/strict";
import test from "node:test";
import { setupD1 } from "../cloudflare/d1-bucket.mjs";
import { atlas } from "../worker/atlas.mjs";
import { openSQLite } from "./sqlite.mjs";

const owner = { uid: "owner", email: "owner@example.test" };
const row = {
  id: "card",
  title: "Visible task",
  status: "Todo",
  source_1: "Todo",
};
const rowUpdate = { id: "tasks", rowId: "card", row: { title: "New title" } };
const example = {
  pages: [
    { id: "folder", title: "Separate parent" },
    {
      id: "tasks",
      parent: "folder",
      title: "Tasks",
      db: {
        structureLocked: true,
        view: "board",
        fieldOptions: { status: ["Todo", "Done"] },
        fieldAliases: { status: "source_1" },
        properties: [
          { id: "source_1", name: "Progress", type: "status" },
          { id: "estimate", name: "Estimate", type: "number" },
        ],
        rows: [
          {
            ...row,
            notesHTML: "<p>Original card body</p>",
            attachments: [{ name: "brief.pdf", url: "/media/attachment-id" }],
            comments: [{ author: "Owner", text: "Discussion text" }],
          },
          { id: "archived", title: "Archived task", atlasArchived: true },
          { id: "deleted", title: "Deleted task", deleted: true },
        ],
      },
    },
    { id: "child", parent: "tasks", sourceRow: "card", title: "Separate child" },
    {
      id: "other",
      title: "Separate database",
      db: { rows: [{ id: "other-card", title: "Unrelated task" }] },
    },
  ],
};

async function fixture(t) {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupD1(db);
  await db.batch([
    db.prepare(
      "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY, expires INTEGER)",
    ),
    db.prepare(
      "INSERT INTO atlas_sessions VALUES('test-owner-session', 4102444800000)",
    ),
  ]);
  const objects = new Map();
  const bucket = {
    put: async (key, value) => objects.set(key, value),
    get: async (key) => (objects.has(key) ? new Response(objects.get(key)) : null),
    delete: async (key) => objects.delete(key),
  };
  async function send(path, body, { status = 200, token, principal } = {}) {
    const result = await atlas(
      new Request("https://atlas.test" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      }),
      {
        DB: db,
        BUCKET: bucket,
        principal,
        browserSession: principal === owner ? "test-owner-session" : null,
        ownerSession: principal === owner ? "test-owner-session" : null,
      },
    );
    const output = await result.json();
    assert.equal(result.status, status, `${path} ${JSON.stringify(output)}`);
    return output;
  }
  const { id } = await send(
    "/api/create",
    { data: example },
    { principal: owner },
  );
  const api = (action, body = {}, status) =>
    send("/api/" + action, { id, ...body }, { principal: owner, status });
  const issue = (overrides = {}, status) =>
    api(
      "agent",
      { scope: "database", role: "editor", pageId: "tasks", ...overrides },
      status,
    );
  const rest = (token, name, body, status) =>
    send("/v1/" + name, body, { token, status });
  const rpc = async (token, path, method, params) =>
    (await send(path, { jsonrpc: "2.0", id: 1, method, params }, { token })).result;
  const mcp = (token, path, name, args) =>
    rpc(token, path, "tools/call", { name, arguments: args });
  const read = async () => {
    const { ref, version } = await db
      .prepare("SELECT ref, version FROM spaces WHERE id=?")
      .bind(id)
      .first();
    return { ref, version, data: JSON.parse(objects.get(ref)) };
  };
  return { api, issue, rest, rpc, mcp, read, bucket, objects, db, id, send };
}

test("A database editor reads and edits only the selected database rows", async (t) => {
  const { api, issue, rest, rpc, mcp, read, send } = await fixture(t);
  const { token, ...grant } = await issue({ label: "QA agent" });
  assert.deepEqual(grant, {
    pid: "tasks",
    role: "editor",
    scope: "database",
    expires: grant.expires,
  });
  const [key] = await api("keys");
  assert.equal(key.scope, "database");
  assert.equal(key.role, "editor");
  assert.equal(key.pid, "tasks");
  assert.equal(key.label, "QA agent");
  assert.equal(key.token, undefined);

  for (const path of ["/mcp", "/v1/mcp"]) {
    const { tools } = await rpc(token, path, "tools/list", {});
    assert.deepEqual(
      tools.map(({ name }) => name),
      ["search", "fetch", "list_pages", "get_page", "get_schema", "list_rows", "add_row", "update_row"],
    );
    assert.deepEqual(
      tools.filter(({ annotations }) => !annotations.readOnlyHint).map(({ name }) => name),
      ["add_row", "update_row"],
    );
    const result = await mcp(token, path, "list_pages", {});
    assert.deepEqual(JSON.parse(result.content[0].text).map(({ id }) => id), [
      "tasks",
    ]);
    const pageWrite = await mcp(token, path, "update_page", { id: "tasks", title: "No" });
    assert.equal(pageWrite.isError, true);
    const otherWrite = await mcp(token, path, "update_row", {
      ...rowUpdate,
      id: "other",
      rowId: "other-card",
    });
    assert.equal(otherWrite.isError, true);
  }

  const pageList = await send("/v1/list_pages", {}, { principal: owner, token });
  assert.deepEqual(pageList.map(({ id }) => id), ["tasks"]);
  const schema = await rest(token, "get_schema", { id: "tasks" });
  assert.equal(schema.rows, 1);
  const [card] = await rest(token, "list_rows", { id: "tasks" });
  assert.equal(card.id, "card");
  assert.deepEqual(card.attachments, [{ name: "brief.pdf" }]);
  assert.doesNotMatch(JSON.stringify(card), /Discussion text|attachment-id/);
  for (const id of ["folder", "child", "other", "other-card", "deleted", "archived"])
    await rest(token, "fetch", { id }, 404);
  for (const query of ["Separate", "Archived task", "Discussion text"])
    assert.deepEqual(await rest(token, "search", { query }), []);

  const before = await read();
  await rest(token, "create_page", { title: "No" }, 403);
  await rest(token, "update_page", { id: "tasks", title: "No" }, 403);
  await rest(token, "create_property", { id: "tasks", name: "No", type: "text" }, 403);
  await rest(
    token,
    "update_property",
    { id: "tasks", propertyId: "estimate", name: "No" },
    403,
  );
  await rest(token, "add_row", { id: "other", row: { title: "No" } }, 404);
  for (const rowId of ["archived", "deleted", "other-card"])
    await rest(token, "update_row", { ...rowUpdate, rowId }, 404);
  for (const field of ["attachments", "comments", "atlasArchived", "deleted"])
    await rest(token, "update_row", { ...rowUpdate, row: { [field]: "No" } }, 400);
  assert.deepEqual(await read(), before);

  const update = await rest(token, "update_row", {
    ...rowUpdate,
    ifVersion: schema.version,
    row: { ...rowUpdate.row, source_1: "Done", estimate: 0 },
  });
  await rest(token, "update_row", { ...rowUpdate, ifVersion: schema.version }, 409);
  const added = await mcp(token, "/v1/mcp", "add_row", {
    id: "tasks",
    ifVersion: update.version,
    row: { title: "New task" },
  });
  assert.equal(added.isError, undefined);
  const { rowId, version } = JSON.parse(added.content[0].text);
  assert.equal(version, before.version + 2);
  const after = await read();
  const expected = structuredClone(before.data.pages);
  expected[1].db.rows[0] = {
    ...expected[1].db.rows[0],
    title: "New title",
    status: "Done",
    source_1: "Done",
    estimate: 0,
  };
  expected[1].db.rows.push({
    id: rowId,
    title: "New task",
    status: "Todo",
    priority: "Moyenne",
    source_1: "Todo",
  });
  assert.deepEqual(after.data.pages, expected);
  assert.equal(after.data.__atlasRevisions[0].author, "API");
  assert.equal(after.data.__atlasRevisions[0].items[0][0], '["tasks","card"]');
});

test("A restricted editor advertises and writes only the approved columns", async (t) => {
  const { api, issue, rest, rpc, mcp, read } = await fixture(t);
  const writeFields = ["status", "estimate"];
  const limited = await issue({ scope: "database-fields", writeFields });
  assert.deepEqual(limited.writeFields, writeFields);
  const { token } = limited;
  const [entry] = await api("keys");
  assert.deepEqual(entry.writeFields, writeFields);
  assert.equal(entry.scope, "database");
  assert.equal(entry.role, "editor");
  assert.equal(entry.token, undefined);
  const schema = await rest(token, "get_schema", { id: "tasks" });
  assert.deepEqual(schema.writeFields, writeFields);
  const before = await read();
  for (const path of ["/mcp", "/v1/mcp"]) {
    const { tools } = await rpc(token, path, "tools/list", {});
    assert.deepEqual(
      tools.filter((item) => !item.annotations.readOnlyHint).map((item) => item.name),
      ["update_row"],
    );
    const result = await mcp(token, path, "update_row", {
      ...rowUpdate, row: { estimate: 7, title: "Not approved" },
    });
    assert.equal(result.isError, true);
  }
  await rest(token, "add_row", { id: "tasks", row: { estimate: 7 } }, 403);
  await rest(token, "update_row", rowUpdate, 403);
  assert.deepEqual(await read(), before);
  await rest(token, "update_row", {
    ...rowUpdate, row: { status: "Done", estimate: 4 },
  });
  const after = await read();
  const expected = structuredClone(before.data.pages);
  Object.assign(expected[1].db.rows[0], { status: "Done", source_1: "Done", estimate: 4 });
  assert.deepEqual(after.data.pages, expected);
  await api("unkey", { hash: entry.hash });
  await rest(token, "list_pages", {}, 401);
  const creator = await issue({ writeFields: ["title"] });
  await rest(creator.token, "add_row", { id: "tasks", row: { title: "New", estimate: 2 } }, 403);
  await rest(creator.token, "add_row", { id: "tasks", row: { title: "New" } });
  assert.equal((await read()).data.pages[1].db.rows.at(-1).title, "New");
});

test("Field selection cannot silently become a broad grant", async (t) => {
  const { issue, api, rest, db } = await fixture(t);
  await issue({ scope: "database-fields" }, 400);
  for (const writeFields of [null, [], ["estimate", "estimate"], ["unknown"], ["source_1"], ["id"], "status"]) {
    await issue({ writeFields }, 400);
  }
  for (const scope of ["workspace", "page"]) {
    await api("agent", { scope, pageId: scope === "page" ? "tasks" : null, role: "viewer", writeFields: ["title"] }, 400);
  }
  assert.deepEqual(await api("keys"), []);
  const { token } = await issue({ writeFields: ["estimate"] });
  const [entry] = await api("keys");
  for (const policy of [null, "{", "[]", '["estimate",false]']) {
    await db.prepare("UPDATE grants SET writeFields=? WHERE hash=?").bind(policy, entry.hash).run();
    await rest(token, "update_row", rowUpdate, 401);
  }
  assert.deepEqual((await api("keys"))[0].writeFields, []);
  await api("unkey", { hash: entry.hash });
  assert.deepEqual(await api("keys"), []);
});

test("A field policy is rechecked atomically at the snapshot switch", async (t) => {
  const { issue, db, read, bucket, objects, rest } = await fixture(t);
  const { token } = await issue({ writeFields: ["title"] });
  const before = await read();
  const put = bucket.put;
  bucket.put = async (key, value) => {
    await put(key, value);
    if (key.startsWith("snap/"))
      await db.prepare("UPDATE grants SET writeFields=? WHERE kind='agent'").bind('["estimate"]').run();
  };
  await rest(token, "update_row", rowUpdate, 409);
  assert.deepEqual(await read(), before);
  assert.deepEqual([...objects.keys()], [before.ref]);
  await rest(token, "update_row", rowUpdate, 403);
});

test("Database edit credentials require an eligible database and expire or revoke normally", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: 1_800_000_000_000 });
  const { api, issue, rest, rpc, db, id, send } = await fixture(t);
  for (const input of [
    { pageId: null }, { pageId: [] }, { pageId: "folder" },
    { role: "viewer" }, { role: undefined },
    { scope: "workspace" }, { scope: "page" }, { scope: "unknown" },
  ]) await issue(input, 400);
  await issue({ pageId: "missing" }, 403);
  const member = { uid: "editor", email: "editor@example.test" };
  await db
    .prepare("INSERT INTO members(wid,uid,role) VALUES(?,?,'editor')")
    .bind(id, member.uid)
    .run();
  await send(
    "/api/agent",
    { id, scope: "database", pageId: "tasks", role: "editor" },
    { principal: member, status: 403 },
  );
  assert.deepEqual(await api("keys"), []);

  const malformed = "synthetic-bearer-with-missing-target";
  const hash = Buffer.from(
    await crypto.subtle.digest("SHA-256", Buffer.from(malformed)),
  ).toString("base64");
  await db
    .prepare("INSERT INTO grants(hash,wid,kind,role,expires) VALUES(?,?,'agent','database-editor',?)")
    .bind(hash, id, Date.now() + 3600000)
    .run();
  await rest(malformed, "list_pages", {}, 401);

  const { token: expiring, expires } = await issue({ days: 1 });
  assert.equal(expires, Date.now() + 86400000);
  t.mock.timers.tick(86400000);
  await rest(expiring, "update_row", rowUpdate, 401);

  const { token } = await issue({ label: "Revoke this" });
  const entry = (await api("keys")).find(({ label }) => label === "Revoke this");
  assert.deepEqual(await api("unkey", { hash: entry.hash }), { ok: true, revoked: 1 });
  await rest(token, "list_pages", {}, 401);

  const legacy = await api("agent", { pageId: "tasks", role: "editor" });
  assert.equal(legacy.role, "viewer");
  assert.equal(legacy.scope, undefined);
  await rest(legacy.token, "update_row", rowUpdate, 403);
  const legacyHash = Buffer.from(
    await crypto.subtle.digest("SHA-256", Buffer.from(legacy.token)),
  ).toString("base64");
  await db.prepare("UPDATE grants SET role='editor' WHERE hash=?").bind(legacyHash).run();
  await rest(legacy.token, "update_row", rowUpdate, 403);
  const editor = await api("agent", { role: "editor" });
  assert.equal(editor.scope, undefined);
  const { tools } = await rpc(editor.token, "/v1/mcp", "tools/list", {});
  assert.equal(tools.filter(({ annotations }) => !annotations.readOnlyHint).length, 6);
  await rest(editor.token, "update_page", { id: "folder", title: "Updated parent" });
});

test("Issuing a database editor grant checks access at the moment of grant creation", async (t) => {
  const { api, issue, bucket } = await fixture(t);
  const get = bucket.get;
  bucket.get = async (key) => {
    bucket.get = get;
    const obj = await get(key);
    await api("pageAccess", { pageId: "folder", mode: "restricted", grants: [] });
    return obj;
  };
  await issue({}, 409);
  await issue({}, 403);
  assert.deepEqual(await api("keys"), []);
});

test("A database editor stops working after the target loses its database", async (t) => {
  const { api, issue, rest, read } = await fixture(t);
  const { token } = await issue();
  const { data, version } = await read();
  const target = data.pages.find(({ id }) => id === "tasks");
  delete target.db;
  await api("save", { version, changes: [target], order: data.pages.map(({ id }) => id) });
  await rest(token, "get_page", { id: "tasks" }, 403);
  await rest(token, "update_row", rowUpdate, 403);
});

for (const revoke of [false, true]) {
  test(`A database write cannot publish after ${revoke ? "revocation" : "an ancestor restriction"}`, async (t) => {
    const { api, issue, rest, read, bucket, objects } = await fixture(t);
    const { token } = await issue();
    const [entry] = await api("keys");
    const before = await read();
    const put = bucket.put;
    bucket.put = async (key, value) => {
      await put(key, value);
      if (key.startsWith("snap/")) {
        if (revoke) await api("unkey", { hash: entry.hash });
        else await api("pageAccess", { pageId: "folder", mode: "restricted", grants: [] });
      }
    };
    await rest(token, "update_row", rowUpdate, 409);
    assert.deepEqual(await read(), before);
    assert.deepEqual([...objects.keys()], [before.ref]);
    await rest(token, "list_pages", {}, revoke ? 401 : 403);
    await rest(token, "update_row", rowUpdate, revoke ? 401 : 403);
  });
}
