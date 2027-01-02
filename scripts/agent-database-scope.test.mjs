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
        browserSession: principal === owner ? "test-owner-session" : principal?.session ?? null,
        isMember: !!principal?.member,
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

const columnScope = {
  scope: "database-columns",
  role: "viewer",
  readFields: ["status"],
};

test("A column reader sees only selected values through REST and both MCP routes", async (t) => {
  const { issue, api, rest, mcp, rpc } = await fixture(t);
  const legacy = await issue({ writeFields: ["status"] });
  const reader = await issue(columnScope);
  assert.equal(reader.role, "viewer");
  assert.deepEqual(reader.readFields, ["status"]);
  assert.equal(reader.scope, "database");
  const entries = await api("keys");
  const grant = entries.find((g) => g.role === "viewer");
  assert.deepEqual(grant.readFields, ["status"]);
  assert.equal(grant.writeFields, undefined);
  assert.equal(grant.scope, "database");
  assert.equal(grant.token, undefined);
  assert.equal(entries.find((g) => g.role === "editor").readFields, undefined);
  const { token } = reader;
  const schema = await rest(token, "get_schema", { id: "tasks" });
  assert.deepEqual(schema.readFields, ["status"]);
  assert.deepEqual(
    schema.builtins.map((field) => field.id),
    ["status"],
  );
  assert.deepEqual(schema.fields, []);
  assert.equal(schema.writeFields, undefined);
  assert.deepEqual(await rest(token, "list_rows", { id: "tasks" }), [
    { id: "card", status: "Todo" },
  ]);
  assert.equal(
    (await rest(legacy.token, "list_rows", { id: "tasks" }))[0].title,
    row.title,
  );
  await rest(token, "get_page", { id: "other" }, 404);
  await rest(token, "list_rows", { id: "tasks", viewId: "board" }, 403);
  await rest(
    token,
    "update_row",
    { ...rowUpdate, row: { status: "Done" } },
    403,
  );
  for (const path of ["/mcp", "/v1/mcp"]) {
    const discovery = await rpc(token, path, "server/discover", {});
    assert.match(discovery.instructions, /read-only/);
    const { tools } = await rpc(token, path, "tools/list", {});
    assert.ok(tools.every((tool) => tool.annotations.readOnlyHint));
    const get = async (name, args) =>
      JSON.parse((await mcp(token, path, name, args)).content[0].text);
    const card = await get("fetch", { id: "card" });
    assert.equal(card.status, "Todo");
    for (const field of ["title", "notes", "text", "attachments", "source_1"])
      assert.ok(!Object.hasOwn(card, field));
    assert.deepEqual(await get("search", { query: "Visible task" }), []);
    assert.deepEqual(await get("search", { query: "Original card body" }), []);
    assert.equal((await get("search", { query: "Todo" })).length, 1);
    assert.equal(
      (await mcp(token, path, "update_row", rowUpdate)).isError,
      true,
    );
  }
  await api("unkey", { hash: grant.hash });
  await rest(token, "list_pages", {}, 401);
  await rest(legacy.token, "list_pages", {});
});

test("Column editors need separate read and write lists and preserve unselected data", async (t) => {
  const { issue, api, rest, rpc, read } = await fixture(t);
  const editor = {
    ...columnScope,
    role: "editor",
    readFields: ["status", "estimate"],
    writeFields: ["status"],
  };
  const { token } = await issue(editor);
  const [grant] = await api("keys");
  assert.equal(grant.role, "editor");
  assert.deepEqual(grant.writeFields, editor.writeFields);
  assert.deepEqual(grant.readFields, editor.readFields);
  const schema = await rest(token, "get_schema", { id: "tasks" });
  assert.deepEqual(schema.readFields, editor.readFields);
  assert.deepEqual(schema.writeFields, editor.writeFields);
  const { tools } = await rpc(token, "/v1/mcp", "tools/list", {});
  assert.deepEqual(
    tools
      .filter((tool) => !tool.annotations.readOnlyHint)
      .map((tool) => tool.name),
    ["update_row"],
  );
  const before = await read();
  await rest(
    token,
    "update_row",
    { ...rowUpdate, row: { status: "Done", estimate: 5 } },
    403,
  );
  await rest(token, "add_row", { id: "tasks", row: { status: "Todo" } }, 403);
  assert.deepEqual(await read(), before);
  await rest(token, "update_row", {
    ...rowUpdate,
    row: { status: "Done" },
    ifVersion: before.version,
  });
  const expected = structuredClone(before.data.pages);
  Object.assign(expected[1].db.rows[0], { status: "Done", source_1: "Done" });
  assert.deepEqual((await read()).data.pages, expected);
  assert.deepEqual(await rest(token, "list_rows", { id: "tasks" }), [
    { id: "card", status: "Done" },
  ]);
  const creator = await issue({
    ...editor,
    readFields: ["title"],
    writeFields: ["title"],
  });
  await rest(creator.token, "add_row", {
    id: "tasks",
    row: { title: "Only name" },
  });
  const added = (await rest(creator.token, "list_rows", { id: "tasks" })).at(
    -1,
  );
  assert.deepEqual(Object.keys(added).sort(), ["id", "title"]);
  assert.equal(added.title, "Only name");
});

test("Invalid and stale column policies fail closed", async (t) => {
  const { api, issue, db, rest, read } = await fixture(t);
  for (const invalid of [
    { scope: "page" },
    { scope: "database" },
    { scope: undefined },
    { readFields: undefined },
    { readFields: null },
    { readFields: [] },
    { readFields: ["notes"] },
    { readFields: ["source_1"] },
    { readFields: ["status", "status"] },
    { readFields: ["unknown"] },
    { writeFields: ["status"] },
    { role: "editor" },
    { role: "editor", writeFields: ["estimate"] },
    { role: "editor", writeFields: [] },
    { pageId: "folder" },
    { pageId: null },
    { role: "owner" },
  ])
    await issue({ ...columnScope, ...invalid }, 400);
  assert.deepEqual(await api("keys"), []);
  const { token } = await issue({ ...columnScope, readFields: ["estimate"] });
  const [entry] = await api("keys");
  for (const policy of [null, "{", "[]", '["status",false]']) {
    await db
      .prepare("UPDATE grants SET readFields=? WHERE hash=?")
      .bind(policy, entry.hash)
      .run();
    await rest(token, "list_pages", {}, 401);
  }
  await db
    .prepare("UPDATE grants SET readFields=?,writeFields=? WHERE hash=?")
    .bind('["estimate"]', '["estimate"]', entry.hash)
    .run();
  await rest(token, "list_pages", {}, 401);
  await db
    .prepare("UPDATE grants SET writeFields=NULL WHERE hash=?")
    .bind(entry.hash)
    .run();
  const { data, version } = await read();
  const target = data.pages.find((p) => p.id === "tasks");
  target.db.properties = target.db.properties.filter(
    (p) => p.id !== "estimate",
  );
  await api("save", {
    version,
    changes: [target],
    order: data.pages.map((p) => p.id),
  });
  await rest(token, "list_rows", { id: "tasks" }, 400);
});

test("Recheck column policies after loading and when saving", async (t) => {
  const { issue, bucket, db, rest, read, objects } = await fixture(t);
  const { token } = await issue({
    ...columnScope,
    role: "editor",
    writeFields: ["status"],
  });
  const before = await read();
  const set = (columns) =>
    db
      .prepare("UPDATE grants SET readFields=? WHERE kind='agent'")
      .bind(JSON.stringify(columns))
      .run();
  const get = bucket.get;
  bucket.get = async (key) => {
    bucket.get = get;
    const obj = await get(key);
    await set(["estimate"]);
    return obj;
  };
  await rest(token, "list_rows", { id: "tasks" }, 401);
  await rest(token, "list_pages", {}, 401);
  await set(["status"]);
  const put = bucket.put;
  bucket.put = async (key, value) => {
    await put(key, value);
    if (key.startsWith("snap/")) await set(["estimate", "status"]);
  };
  await rest(
    token,
    "update_row",
    { ...rowUpdate, row: { status: "Done" } },
    409,
  );
  assert.deepEqual(await read(), before);
  assert.deepEqual([...objects.keys()], [before.ref]);
});

test("Column excerpts recheck membership, grant and session after loading the snapshot", async (t) => {
  const { api, db, send, id, bucket } = await fixture(t);
  const member = (uid) => ({
    uid,
    member: true,
    email: uid + "@example.test",
    session: uid + "-browser",
  });
  const viewer = member("viewer"),
    other = member("other");
  const run = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  await db
    .prepare(
      "CREATE TABLE atlas_member_sessions(hash TEXT PRIMARY KEY,uid TEXT,expires INTEGER)",
    )
    .run();
  for (const person of [viewer, other]) {
    await run(
      "INSERT INTO people (id,name,email) VALUES(?,?,?)",
      person.uid,
      person.uid,
      person.email,
    );
    await run(
      "INSERT INTO members (wid,uid,role) VALUES(?,?,'viewer')",
      id,
      person.uid,
    );
    await run(
      "INSERT INTO atlas_member_sessions VALUES(?,?,4102444800000)",
      person.session,
      person.uid,
    );
  }
  const list = () =>
    send("/api/columnMemberList", { id }, { principal: viewer });
  assert.deepEqual(await list(), { items: [] });
  await api("columnMemberGrant", {
    pageId: "tasks",
    userId: viewer.uid,
    readFields: ["status"],
    accessVersion: 0,
  });
  const { items } = await list();
  assert.equal(items.length, 1);
  const [{ hash, title }] = items;
  assert.equal(title, "Tasks");
  const view = (status = 200, principal = viewer, params = {}) =>
    send(
      "/api/columnMemberRead",
      { id, hash, ...params },
      { principal, status },
    );
  const projection = await view();
  assert.deepEqual(projection.rows, [["Todo"]]);
  assert.deepEqual(projection.fields, [{ id: "status", name: "" }]);
  assert.equal(projection.more, false);
  assert.doesNotMatch(
    JSON.stringify(projection),
    /Visible task|source_1|card|brief.pdf|Archived|Discussion|Separate parent/,
  );
  assert.deepEqual((await view(200, viewer, { offset: 25 })).rows, []);
  await view(400, viewer, { uid: "other" });
  await view(400, viewer, { offset: -1 });
  await view(403, other);
  await view(403, { ...viewer, session: null });
  await view(403, owner);
  await send(
    "/api/columnMemberGrant",
    { id },
    { principal: viewer, status: 403 },
  );
  const original = bucket.get;
  for (const [sql, undo] of [
    ["UPDATE grants SET expires=1", "UPDATE grants SET expires=4102444800000"],
    [
      "UPDATE grants SET readFields='[1]'",
      "UPDATE grants SET readFields='[\"status\"]'",
    ],
    [
      "UPDATE grants SET writeFields='[]'",
      "UPDATE grants SET writeFields=NULL",
    ],
    [
      "UPDATE grants SET role='viewer'",
      "UPDATE grants SET role='database-column-member'",
    ],
    [
      "UPDATE members SET role='guest' WHERE uid='viewer'",
      "UPDATE members SET role='viewer' WHERE uid='viewer'",
    ],
    [
      "UPDATE members SET role='admin' WHERE uid='owner'",
      "UPDATE members SET role='owner' WHERE uid='owner'",
    ],
    [
      "UPDATE atlas_member_sessions SET expires=1",
      "UPDATE atlas_member_sessions SET expires=4102444800000",
    ],
    [
      "UPDATE spaces SET accessVersion=accessVersion+1",
      "UPDATE spaces SET accessVersion=accessVersion-1",
    ],
  ]) {
    bucket.get = async (key) => {
      await db.prepare(sql).run();
      return original(key);
    };
    await view(403);
    bucket.get = original;
    await db.prepare(undo).run();
    await view();
  }
  await api("columnMemberRevoke", { pageId: "tasks", hash, accessVersion: 1 });
  await view(403);
  assert.deepEqual(await list(), { items: [] });
});

test("Encrypted pages enforce separate membership, snapshots and revision checks", async (t) => {
  const { api, id, send, db, bucket, objects, mcp } = await fixture(t);
  const member = {
    member: true,
    session: "member-session",
    uid: "recipient",
    email: "member@example.test",
  };
  const run = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  await db
    .prepare(
      "CREATE TABLE atlas_member_sessions(hash TEXT PRIMARY KEY,uid TEXT,expires INTEGER)",
    )
    .run();
  await run(
    "INSERT INTO members(wid,uid,role) VALUES(?,?,'viewer')",
    id,
    member.uid,
  );
  await run(
    "INSERT INTO atlas_member_sessions VALUES(?,?,4102444800000)",
    member.session,
    member.uid,
  );
  const { pageId } = await api("newSealed", { version: 1, accessVersion: 0 });
  const page = { pageId };
  const first = {
    ...page,
    revision: 0,
    nonce: Buffer.alloc(12, 1).toString("base64"),
    ciphertext: Buffer.alloc(78, 2).toString("base64"),
  };
  const second = {
    ...first,
    revision: 1,
    nonce: Buffer.alloc(12, 3).toString("base64"),
  };
  const recipient = (action, body, status) =>
    send("/api/" + action, { id, ...body }, { principal: member, status });
  await recipient("sealedRead", page, 403);
  await api("sealedRead", { pageId: "tasks" }, 403);
  assert.deepEqual(await api("sealedRead", page), { revision: 0 });
  await api("sealedWrite", { ...first, key: "not-an-input" }, 400);
  await api("sealedWrite", { ...first, nonce: "short" }, 400);
  await api("sealedWrite", { ...first, ciphertext: "not base64" }, 400);
  await api(
    "sealedWrite",
    { ...first, ciphertext: Buffer.alloc(524289).toString("base64") },
    400,
  );
  await api("sealedWrite", { ...first, revision: -1 }, 400);
  assert.deepEqual(await api("sealedWrite", first), { revision: 1 });
  await api("sealedWrite", first, 409);
  await api("sealedWrite", { ...first, revision: 1 }, 409);
  const { data, version, accessVersion } = await api("load");
  const placeholder = data.pages.find((p) => p.id === pageId);
  assert.equal(placeholder.atlasSealed, 1);
  assert.equal(placeholder.html, "");
  for (const text of [JSON.stringify(data), ...objects.values()])
    assert.ok(!String(text).includes(first.ciphertext));
  await api("history", page, 403);
  await api("agent", { ...page, scope: "page", role: "viewer" }, 403);
  await api(
    "save",
    {
      version,
      accessVersion,
      changes: [{ id: "ordinary-subpage", title: "Plain", parent: pageId, html: "" }],
      order: [...data.pages.map((x) => x.id), "ordinary-subpage"],
    },
    403,
  );
  for (const changed of [
    { html: "ordinary" },
    { atlasSealed: 0 },
    { title: "unexpected" },
    { parent: "folder" },
  ]) {
    await api(
      "save",
      {
        version,
        accessVersion,
        changes: [{ ...placeholder, ...changed }],
        order: data.pages.map((x) => x.id),
      },
      403,
    );
  }
  const access = (role) =>
    api("pageAccess", {
      ...page,
      mode: "restricted",
      grants: role ? [{ id: member.uid, type: "user", role }] : [],
    });
  await access("viewer");
  assert.deepEqual(await recipient("sealedRead", page), {
    revision: 1,
    nonce: first.nonce,
    ciphertext: first.ciphertext,
  });
  await recipient("sealedWrite", second, 403);
  await access("editor");
  assert.deepEqual(await recipient("sealedWrite", second), { revision: 2 });
  const third = {
    ...first,
    revision: 2,
    nonce: Buffer.alloc(12, 4).toString("base64"),
  };
  const original = bucket.get;
  bucket.get = async (key) => {
    await db.prepare("UPDATE atlas_member_sessions SET expires=1").run();
    return original(key);
  };
  await recipient("sealedRead", page, 403);
  await db
    .prepare("UPDATE atlas_member_sessions SET expires=4102444800000")
    .run();
  await recipient("sealedWrite", third, 409);
  bucket.get = original;
  assert.equal((await api("sealedRead", page)).revision, 2);
  await db
    .prepare("UPDATE atlas_member_sessions SET expires=4102444800000")
    .run();
  await access(null);
  await recipient("sealedRead", page, 403);
  await api("pageAccess", { ...page, mode: "workspace", grants: [] });
  const { token } = await api("agent", { scope: "workspace", role: "viewer" });
  const listing = await mcp(token, "/v1/mcp", "list_pages", {});
  assert.ok(!JSON.stringify(listing).includes(pageId));
  await api("agent", { ...page, scope: "page", role: "viewer" }, 403);
  const loaded = await api("load");
  const save = async (deleted, version) =>
    api("save", {
      version,
      accessVersion: loaded.accessVersion,
      changes: [{ ...placeholder, deleted }],
      order: data.pages.map((p) => p.id),
    });
  const trashed = await save(pageId, loaded.version);
  await api("sealedRead", page, 403);
  await save(undefined, trashed.version);
  assert.equal((await api("sealedRead", page)).revision, 2);
});
