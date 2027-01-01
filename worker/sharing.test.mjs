// Real Atlas worker routes with disposable local D1 and R2 stand-ins. All
// identities, invitations, links and attachments exist only inside this test.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { atlas } from "./atlas.mjs";

const user = (id, role) => ({ type: "user", id, role });
const group = (id, role) => ({ type: "team", id, role });
const email = (uid) => uid + "@test.invalid";
const page = (state, id) => state.data.pages.find((p) => p.id === id);
const pageIds = (state) => state.data.pages.map((p) => p.id);
const revision = (state) => ({
  version: state.version,
  accessVersion: state.accessVersion,
});
const change = (state, ...changes) => ({
  ...revision(state),
  changes,
  order: pageIds(state),
});
const owner = "owner";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY,expires INTEGER); INSERT INTO atlas_sessions VALUES('session-fixture',4102444800000)",
  );
  t.after(() => db.close());
  const migrations = new URL("../scripts/fixtures/", import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((n) => n.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  const files = new Map();
  const env = {
    DB: {
      prepare(sql) {
        return {
          run: () => ({ meta: db.prepare(sql).run() }),
          bind(...args) {
            const stmt = db.prepare(sql);
            return {
              first: () => stmt.get(...args),
              all: () => ({ results: stmt.all(...args) }),
              run: () => ({ meta: stmt.run(...args) }),
            };
          },
        };
      },
      batch(statements) {
        db.exec("BEGIN");
        try {
          const changes = statements.map((s) => s.run());
          db.exec("COMMIT");
          return changes;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    BUCKET: {
      async put(name, value) {
        if (value instanceof ReadableStream)
          value = await new Response(value).arrayBuffer();
        files.set(name, value);
      },
      get: (name) => (files.has(name) ? new Response(files.get(name)) : null),
      delete: (name) => Promise.resolve(files.delete(name)),
    },
  };
  async function send(actor, path, body, status = 200, token) {
    const upload = typeof body === "string";
    const request = new Request("https://atlas.test" + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {
        "Content-Type": upload ? "text/plain" : "application/json",

        ...(token ? { Authorization: "Bearer " + token } : {}),
        ...(upload
          ? {
              "X-Atlas-Upload": "1",
              "Content-Length": String(Buffer.byteLength(body)),
            }
          : {}),
      },
      body: upload ? body : JSON.stringify(body),
    });
    const result = await atlas(request, {
      ...env,
      ownerSession: actor ? "session-fixture" : null,
      principal: actor
        ? { uid: actor, name: actor, email: email(actor) }
        : undefined,
    });
    const output = result.headers
      .get("content-type")
      ?.includes("application/json")
      ? await result.json()
      : await result.text();
    assert.equal(
      result.status,
      status,
      actor + " " + path + " " + JSON.stringify(output).slice(0, 200),
    );
    return output;
  }
  let id;
  const api = (actor, action, body = {}, status = 200) =>
    send(actor, "/api/" + action, { id, ...body }, status);
  const load = (actor, status) => api(actor, "load", {}, status);
  const restrict = (pageId, ...grants) =>
    api(owner, "pageAccess", { pageId, mode: "restricted", grants });
  const mcp = async (actor, name, args, token) => {
    const { result } = await send(
      actor,
      token ? "/v1/mcp" : "/mcp",
      {
        jsonrpc: "2.0",
        method: "tools/call",
        id: 2,
        params: { name, arguments: args },
      },
      200,
      token,
    );
    return result;
  };
  await api(owner, "me");
  ({ id } = await api(owner, "create", {
    name: "Projects",
    icon: "board",
    data: {
      pages: [
        { id: "home", title: "Welcome", html: "Hello" },
        { id: "vault", title: "Confidential parent" },
        {
          id: "tasks",
          parent: "vault",
          sourceRow: "private-row",
          title: "Project Neptune",
          db: {
            view: "board",
            properties: [],
            rows: [
              {
                id: "card",
                title: "Prototype",
                status: "À faire",
                notes: "Secret text",
                comments: [{ author: "owner", text: "Legacy discussion" }],
                attachments: [{ url: "/media/old", name: "Internal file" }],
              },
            ],
          },
        },
        {
          id: "detail",
          title: "Hidden child",
          parent: "tasks",
          sourceRow: "card",
        },
      ],
    },
  }));
  return { db, api, send, load, restrict, mcp, id, bucket: env.BUCKET };
}

test("A database key reads its cards but no parent, child, other page, or unrelated search result", async (t) => {
  const { api, send, mcp, restrict } = await setup(t);
  const grant = await api(owner, "agent", {
    role: "editor",
    pageId: "tasks",
    label: "Example agent",
    days: 7,
  });
  assert.equal(grant.role, "viewer");
  assert.equal(grant.pid, "tasks");
  const { token } = grant;
  const rest = (name, body, status) =>
    send(null, "/v1/" + name, body, status, token);
  assert.deepEqual(
    (await rest("list_pages", {})).map((p) => p.id),
    ["tasks"],
  );
  const schema = await rest("get_schema", { id: "tasks" });
  assert.doesNotMatch(
    JSON.stringify(schema),
    /private-row|Confidential parent|Hidden child/,
  );
  assert.equal((await rest("list_rows", { id: "tasks" }))[0].id, "card");
  const record = await mcp(null, "get_page", { id: "card" }, token);
  assert.equal(JSON.parse(record.content[0].text).title, "Prototype");
  assert.equal((await rest("search", { query: "Prototype" })).length, 1);
  for (const id of ["home", "detail", "vault", "private-row"]) {
    await rest("get_page", { id }, 404);
    assert.equal((await mcp(null, "fetch", { id }, token)).isError, true);
  }
  assert.deepEqual(await rest("search", { query: "Hidden child" }), []);
  await rest("update_page", { id: "tasks", title: "No" }, 403);
  await rest("create_page", { title: "No" }, 403);
  const mutation = { id: "tasks", rowId: "card", row: { title: "No" } };
  assert.equal((await mcp(null, "update_row", mutation, token)).isError, true);
  assert.equal((await rest("get_page", { id: "card" })).title, "Prototype");
  // An unrelated signed session must not widen a supplied bearer key.
  const response = await send(
    owner,
    "/mcp",
    {
      jsonrpc: "2.0",
      method: "tools/call",
      id: 1,
      params: { name: "list_pages", arguments: {} },
    },
    200,
    token,
  );
  assert.deepEqual(
    JSON.parse(response.result.content[0].text).map((p) => p.id),
    ["tasks"],
  );
  await restrict("vault");
  await rest("list_pages", {}, 403);
  await api(owner, "agent", { pageId: "tasks" }, 403);
  assert.equal(
    (await mcp(null, "get_page", { id: "card" }, token)).isError,
    true,
  );
});

test("Scoped access expires, can be revoked, and cannot be granted to a deleted or private page", async (t) => {
  const now = 1_800_000_000_000;
  const day = 86_400_000;
  t.mock.timers.enable({ apis: ["Date"], now });
  const { api, send, load, restrict } = await setup(t);
  const create = (options = {}, code) =>
    api(owner, "agent", { pageId: "home", role: "viewer", ...options }, code);
  const pages = (key, status) =>
    send(null, "/v1/list_pages", {}, status, key.token);
  for (const days of [0, -1, 2, 365, "30", null]) await create({ days }, 400);
  for (const pageId of [false, "", 42, {}]) await create({ pageId }, 400);
  await create({ pageId: "missing" }, 403);
  const first = await create({ days: 1 });
  assert.equal(first.expires, now + day);
  const [entry] = await api(owner, "keys");
  assert.equal(entry.pid, "home");
  assert.equal(entry.role, "viewer");
  assert.equal(entry.expires, first.expires);
  assert(!entry.token && entry.hash);
  assert.deepEqual(
    (await pages(first)).map((p) => p.id),
    ["home"],
  );
  await send(null, "/v1/get_page", { id: "card" }, 404, first.token);
  t.mock.timers.tick(day);
  await pages(first, 401);
  assert.deepEqual(await api(owner, "keys"), []);
  const second = await create({ days: 30 });
  assert.equal(second.expires, Date.now() + 30 * day);
  const [secondEntry] = await api(owner, "keys");
  await api(owner, "unkey", { hash: secondEntry.hash });
  await pages(second, 401);
  const third = await create();
  assert.equal(third.expires, Date.now() + 7 * day);
  const live = await load(owner);
  const home = page(live, "home");
  home.deleted = "home";
  await api(owner, "save", change(live, home));
  await pages(third, 401);
  await create({}, 403);
  await restrict("tasks");
  await create({ pageId: "tasks" }, 403);
});

test("MCP and REST require a separate grant and advertise only its permitted tools", async (t) => {
  const { api, send } = await setup(t);
  const discovery = { jsonrpc: "2.0", method: "tools/list", id: 12 };
  await send(owner, "/v1/list_pages", {}, 401);
  for (const path of ["/mcp", "/v1/mcp"])
    await send(owner, path, discovery, 401);
  await api(owner, "agent", { role: "owner" }, 400);

  for (const spec of [
    { role: "viewer" },
    { role: "editor", pageId: "tasks" },
    { role: "editor" },
  ]) {
    const { token, role } = await api(owner, "agent", spec);
    const editable = role === "editor";
    for (const path of ["/mcp", "/v1/mcp"]) {
      const { result } = await send(owner, path, discovery, 200, token);
      const names = result.tools.map((tool) => tool.name);
      assert(names.includes("list_pages"));
      assert.equal(names.includes("update_page"), editable);
      if (!editable)
        assert(result.tools.every((tool) => tool.annotations.readOnlyHint));
    }
    await send(
      null,
      "/v1/update_page",
      { id: "home", title: "New title" },
      editable ? 200 : 403,
      token,
    );
  }
  assert.equal(page(await api(owner, "load"), "home").title, "New title");
});

test("Workspace grant reads verify current access after loading a snapshot", async (t) => {
  const { api, send, bucket } = await setup(t);
  const { token } = await api(owner, "agent", { role: "viewer" });
  const [entry] = await api(owner, "keys");
  const read = bucket.get;
  bucket.get = async (name) => {
    const file = read(name);
    bucket.get = read;
    await api(owner, "unkey", { hash: entry.hash });
    return file;
  };
  await send(null, "/v1/list_pages", {}, 401, token);
});

test("A workspace read retries against the latest access policy after an in-flight change", async (t) => {
  const { api, send, bucket, restrict } = await setup(t);
  const { token } = await api(owner, "agent", { role: "viewer" });
  const read = bucket.get;
  bucket.get = async (name) => {
    const file = read(name);
    bucket.get = read;
    await restrict("vault");
    return file;
  };
  await send(null, "/v1/list_pages", {}, 409, token);
  assert.deepEqual(
    (await send(null, "/v1/list_pages", {}, 200, token)).map((p) => p.id),
    ["home"],
  );
});

test("An in-flight owner request cannot issue credentials after session revocation", async (t) => {
  const { db, api } = await setup(t);
  const start = { name: "Studio", mode: "mcp" };
  const { workspaceId } = await api(owner, "importStart", start);
  const readJob = () =>
    db
      .prepare("SELECT secret,rev FROM atlas_import_jobs WHERE wid=?")
      .get(workspaceId);
  const job = readJob();
  assert.ok(job.secret);
  // Simulate the session being revoked between dispatch and the grant write.
  db.exec("DELETE FROM atlas_sessions");
  await api(owner, "agent", { role: "viewer" }, 401);
  await api(owner, "importRotate", { workspaceId }, 409);
  await api(owner, "importStart", start, 401);
  assert.deepEqual(readJob(), job);
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM atlas_import_jobs").get().n,
    1,
  );
  assert.equal(
    db.prepare("SELECT COUNT(*) AS n FROM grants WHERE kind='agent'").get().n,
    0,
  );
});

test("Bulk revocation only retires the confirmed agent list for the current workspace", async (t) => {
  const { db, api, send, id } = await setup(t);
  const grant = (options = {}) =>
    api(owner, "agent", { role: "viewer", ...options });
  const reader = await grant({ pageId: "home" });
  const editor = await grant({ role: "editor" });
  const shown = (await api(owner, "keys")).map((k) => k.hash);
  assert.equal(shown.length, 2);
  const later = await grant();
  const other = await api(owner, "create", {
    name: "Other",
    data: { pages: [{ id: "start", title: "Start" }] },
  });
  const elsewhere = await grant({ id: other.id });
  const [unrelated] = await api(owner, "keys", { id: other.id });
  const foreign = Buffer.alloc(32, 3).toString("base64");
  db.prepare(
    "INSERT INTO grants(hash,kind,wid,role,expires) VALUES(?, 'invite', ?, 'viewer', ?)",
  ).run(foreign, id, Date.now() + 60000);
  await api(owner, "unkey", { hashes: [shown[0], null] }, 400);
  const out = await api(owner, "unkey", {
    hashes: [...shown, foreign, unrelated.hash],
  });
  assert.equal(out.revoked, 2);
  for (const grant of [reader, editor])
    await send(null, "/v1/list_pages", {}, 401, grant.token);
  for (const grant of [later, elsewhere])
    await send(null, "/v1/list_pages", {}, 200, grant.token);
  assert.equal(
    db
      .prepare("SELECT count(*) AS n FROM grants WHERE kind='invite' AND wid=?")
      .get(id).n,
    1,
  );
  const [left] = await api(owner, "keys");
  db.exec("DELETE FROM atlas_sessions");
  await api(owner, "unkey", { hash: left.hash }, 401);
  assert.equal((await api(owner, "keys")).length, 1);
});
