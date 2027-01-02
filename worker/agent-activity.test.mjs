import assert from "node:assert/strict";
import test from "node:test";
import { createClient } from "@libsql/client";
import { d1Bucket, setupD1 } from "../cloudflare/d1-bucket.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import { openSQLite } from "../scripts/sqlite.mjs";
import { listAgentGrants, recordAgentUse } from "./agent-activity.mjs";
import { databaseAgentRole } from "./agent_contract.mjs";
import { atlas } from "./atlas.mjs";

const hour = 60 * 60 * 1000;
const day = 24 * hour;
const now = 1800000000000;
const sample = "activity-workspace";
const run = (db, sql, ...args) =>
  db
    .prepare(sql)
    .bind(...args)
    .run();
const addGrant = (
  db,
  hash,
  expires,
  wid = sample,
  kind = "agent",
  role = "viewer",
) =>
  run(
    db,
    "INSERT INTO grants(hash,wid,kind,role,pid,expires,label,email,issuedBy) VALUES(?,?,?,?,?,?,?,?,?)",
    hash,
    wid,
    kind,
    role,
    role === databaseAgentRole ? "database-id" : null,
    expires,
    "Example integration",
    "private@example.invalid",
    "private-user-id",
  );

async function openDatabase(t, adapter) {
  if (adapter === "D1") {
    const { Miniflare, convertV4MiniflareOptions } = await import("miniflare");
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        modules: true,
        script: "export default {fetch(){return new Response()}}",
        d1Databases: ["DB"],
        compatibilityDate: "2026-01-01",
      }),
    );
    t.after(() => mf.dispose());
    return await mf.getD1Database("DB");
  }
  if (adapter === "libSQL") {
    const client = createClient({ url: "file::memory:" });
    t.after(() => client.close());
    return libsqlDatabase(client);
  }
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  return db;
}

for (const adapter of ["SQLite", "libSQL", "D1"]) {
  test(`${adapter} records one throttled timestamp per grant and clears expired activity`, async (t) => {
    const db = await openDatabase(t, adapter);
    const parallel = { prepare: db.prepare.bind(db) };
    await setupD1(db);
    await addGrant(db, "near", now + 3 * day);
    await addGrant(
      db,
      "later",
      now + 3 * day + 1,
      sample,
      "agent",
      databaseAgentRole,
    );
    await addGrant(db, "expiring", now + hour);
    await addGrant(db, "other", now + day, "other-workspace");
    await addGrant(db, "non-agent", now + day, sample, "invite");
    await addGrant(db, "expired", now);

    // Two distinct bindings exercise the idempotent upgrade for an existing schema.
    await Promise.all([
      recordAgentUse(db, sample, "near", now),
      recordAgentUse(parallel, sample, "expiring", now),
    ]);
    await recordAgentUse(parallel, sample, "near", now + 1);
    await recordAgentUse(db, sample, "other", now);
    await recordAgentUse(db, sample, "non-agent", now);
    await recordAgentUse(db, sample, "expired", now);
    const listed = await listAgentGrants(db, sample, now);
    const byHash = new Map(listed.map((row) => [row.hash, row]));
    assert.equal(byHash.size, 3);
    assert.deepEqual(byHash.get("near"), {
      hash: "near",
      role: "viewer",
      label: "Example integration",
      expires: now + 3 * day,
      pid: null,
      lastUsed: now,
      expiringSoon: true,
    });
    assert.equal(byHash.get("expiring").lastUsed, now);
    assert.deepEqual(byHash.get("later"), {
      hash: "later",
      role: "editor",
      scope: "database",
      label: "Example integration",
      expires: now + 3 * day + 1,
      pid: "database-id",
      lastUsed: null,
      expiringSoon: false,
    });
    const lastUsed = (hash) =>
      db
        .prepare("SELECT lastUsed FROM grants WHERE hash=?")
        .bind(hash)
        .first("lastUsed");
    for (const hash of ["other", "non-agent", "expired"])
      assert.equal(await lastUsed(hash), null);
    await recordAgentUse(db, sample, "near", now + hour / 4);
    await recordAgentUse(db, sample, "near", now + 1);
    assert.equal(await lastUsed("near"), now + hour / 4);

    const remaining = await listAgentGrants(db, sample, now + hour);
    assert.ok(remaining.every((row) => row.hash !== "expiring"));
    assert.equal(await lastUsed("expiring"), null);
    await run(db, "DELETE FROM grants WHERE hash='near'");
    await recordAgentUse(db, sample, "near", now + 2 * hour);
    assert.equal(
      await db.prepare("SELECT * FROM grants WHERE hash='near'").first(),
      null,
    );
  });
}

test("Unavailable activity storage leaves the grant list and expiry information usable", async (t) => {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupD1(db);
  await addGrant(db, "sample", now + day);
  const readOnlySchema = {
    ...db,
    prepare(sql) {
      if (sql.startsWith("ALTER TABLE")) throw Error("Storage is unavailable");
      return db.prepare(sql);
    },
  };
  await recordAgentUse(readOnlySchema, sample, "sample", now);
  const [row] = await listAgentGrants(readOnlySchema, sample, now);
  assert.equal(row.expiringSoon, true);
  assert.equal(Object.hasOwn(row, "lastUsed"), false);
});

test("Only successful REST and MCP tool calls record activity visible to workspace owners", async (t) => {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupD1(db);
  const bucket = d1Bucket(db);
  await bucket.put(
    "snap/activity",
    JSON.stringify({ pages: [{ id: "fixture", title: "Synthetic page" }] }),
  );
  await run(
    db,
    "INSERT INTO spaces(id,name,icon,version,ref) VALUES(?, 'Example', 'page', 1, 'snap/activity')",
    sample,
  );
  await run(
    db,
    "INSERT INTO members VALUES(?, 'owner', 'owner'), (?, 'admin', 'admin')",
    sample,
    sample,
  );
  await run(
    db,
    "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY, expires INTEGER)",
  );
  await run(db, "INSERT INTO atlas_sessions VALUES('session',4102444800000)");
  const send = async (path, body, { actor, token, DB = db } = {}) => {
    const request = new Request("https://atlas.test" + path, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: "Bearer " + token } : {}),
      },
      body: JSON.stringify(body),
    });
    const response = await atlas(request, {
      DB,
      BUCKET: bucket,
      principal: actor
        ? { uid: actor, email: actor + "@example.invalid" }
        : undefined,
      ownerSession: actor === "owner" ? "session" : null,
    });
    return { status: response.status, body: await response.json() };
  };
  const owner = { actor: "owner" };
  const list = async () =>
    (await send("/api/keys", { id: sample }, owner)).body;
  const issue = async (label) =>
    (await send("/api/agent", { id: sample, role: "viewer", label }, owner))
      .body.token;
  const rest = await issue("REST fixture");
  const rpc = await issue("MCP fixture");
  assert.ok(rest && rpc);
  const calls = { jsonrpc: "2.0", id: 1 };
  const first = await list();
  assert.equal(first.length, 2);
  assert.ok(first.every((row) => row.lastUsed === null));
  assert.equal(
    (await send("/api/keys", { id: sample }, { actor: "admin" })).status,
    403,
  );
  assert.equal(
    (await send("/v1/list_pages", {}, { token: "x".repeat(32) })).status,
    401,
  );
  assert.equal(
    (await send("/v1/mcp", { ...calls, method: "ping" }, { token: rpc }))
      .status,
    200,
  );
  const failed = await send(
    "/mcp",
    {
      ...calls,
      method: "tools/call",
      params: { name: "get_page", arguments: { id: "missing" } },
    },
    { token: rpc },
  );
  assert.equal(failed.body.result.isError, true);
  assert.ok((await list()).every((row) => row.lastUsed === null));

  const broken = {
    ...db,
    prepare(sql) {
      if (sql.startsWith("UPDATE grants SET lastUsed=?"))
        throw Error("Activity storage error");
      return db.prepare(sql);
    },
  };
  assert.equal(
    (await send("/v1/list_pages", {}, { token: rest, DB: broken })).status,
    200,
  );
  assert.ok((await list()).every((row) => row.lastUsed === null));
  assert.equal((await send("/v1/list_pages", {}, { token: rest })).status, 200);
  const success = await send(
    "/v1/mcp",
    { ...calls, method: "tools/call", params: { name: "list_pages" } },
    { token: rpc },
  );
  assert.equal(success.body.result.isError, undefined);
  assert.equal(success.body.result.content[0].type, "text");
  const active = await list();
  assert.ok(active.every((row) => Number.isSafeInteger(row.lastUsed)));
  assert.ok(!JSON.stringify(active).includes(rest));
  assert.ok(!JSON.stringify(active).includes(rpc));
  assert.ok(!JSON.stringify(active).includes("Synthetic page"));
  const revoked = active.find((row) => row.label === "REST fixture");
  assert.equal(
    (await send("/api/unkey", { id: sample, hash: revoked.hash }, owner))
      .status,
    200,
  );
  assert.equal((await send("/v1/list_pages", {}, { token: rest })).status, 401);
  assert.equal((await list()).length, 1);
  assert.equal(
    await db
      .prepare("SELECT lastUsed FROM grants WHERE hash=?")
      .bind(revoked.hash)
      .first(),
    null,
  );
});
