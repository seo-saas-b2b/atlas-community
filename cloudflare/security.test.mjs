import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import { openSQLite } from "../scripts/sqlite.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import { bootstrap } from "./bootstrap.mjs";
import { auth, digest, loginState, signedIn } from "./auth.mjs";

const origin = "https://atlas.test";
const random = () => randomBytes(32).toString("hex");
const request = (path, body, cookie = "", headers = {}) =>
  new Request(origin + "/_atlas/" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json", origin, cookie, ...headers },
    body: JSON.stringify(body),
  });
const cookieOf = (r) => r.headers.get("set-cookie").split(";")[0];
async function fixture(t, remoteAdapter = false) {
  const client = remoteAdapter ? createClient({ url: "file::memory:" }) : null;
  const db = client ? libsqlDatabase(client) : openSQLite(":memory:");
  t.after(() => (client ? client.close() : db.close()));
  const activation = random(),
    password = random(),
    newPassword = random();
  await bootstrap(db, {
    ATLAS_ACTIVATION_CODE: activation,
    ATLAS_KEY: randomBytes(32).toString("base64"),
  });
  const send = (...args) => auth(request(...args), db);
  const first = await send("activate", { code: activation, password });
  assert.equal(first.status, 200);
  const cookie = cookieOf(first);
  const owner = (path, body = {}, headers = {}) =>
    send(path, body, cookie, headers);
  const one = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .first();
  const run = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  const active = (value = cookie) =>
    signedIn(request("sessions", {}, value), db);
  const issue = async () => {
    const r = await owner("recovery-code", { password });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("cache-control"), /no-store/);
    const fields = await r.json();
    assert.match(fields.code, /^[a-f0-9]{64}$/);
    assert.ok(fields.expires > Date.now() + 179 * 86400000);
    return fields;
  };
  return {
    db,
    send,
    owner,
    cookie,
    active,
    one,
    run,
    password,
    newPassword,
    issue,
  };
}

test("Session list shows only creation, expiry and current status. Revocation keeps the selected browser only when requested.", async (t) => {
  const { db, owner, send, password, cookie, active } = await fixture(t);
  const other = cookieOf(await send("login", { password }));
  const list = await (await owner("sessions")).json();
  assert.equal(list.sessions.length, 2);
  assert.equal(list.recoveryExpires, null);
  assert.equal(list.salt, (await loginState(db)).public_salt);
  assert.deepEqual(
    list.sessions.map((s) => s.current),
    [true, false],
  );
  for (const s of list.sessions) {
    assert.deepEqual(Object.keys(s).sort(), ["created", "current", "expires"]);
    assert.equal(s.expires - s.created, 14 * 86400000);
    assert.ok(s.created <= Date.now());
  }
  assert.equal((await owner("revoke-sessions", { scope: "any" })).status, 400);
  assert.equal(
    (await owner("revoke-sessions", { scope: "others" })).status,
    200,
  );
  assert.equal(await active(cookie), true);
  assert.equal(await active(other), false);
  assert.equal(
    (await send("revoke-sessions", { scope: "all" }, other)).status,
    401,
  );
  const r = await owner("revoke-sessions", { scope: "all" });
  assert.deepEqual(await r.json(), { ok: true, revoked: 1 });
  assert.match(r.headers.get("set-cookie"), /Max-Age=0$/);
  assert.equal(await active(), false);
});

test("An owner password change requires a current credential, revokes all browser sessions and invalidates recovery codes.", async (t) => {
  const { owner, send, password, newPassword, active, issue, one } =
    await fixture(t);
  const other = cookieOf(await send("login", { password }));
  const { code } = await issue();
  const before = await one("SELECT * FROM atlas_owner");
  assert.equal(
    (await owner("password", { password: random(), newPassword })).status,
    401,
  );
  assert.equal(
    (await owner("password", { password, newPassword: password })).status,
    400,
  );
  assert.equal(
    (await owner("password", { password, newPassword: "raw" })).status,
    400,
  );
  assert.deepEqual(await one("SELECT * FROM atlas_owner"), before);
  const r = await owner("password", { password, newPassword });
  assert.equal(r.status, 200);
  assert.match(r.headers.get("set-cookie"), /Max-Age=0$/);
  assert.equal(await active(), false);
  assert.equal(await active(other), false);
  const after = await one("SELECT * FROM atlas_owner");
  assert.equal(after.public_salt, before.public_salt);
  assert.notEqual(after.server_salt, before.server_salt);
  assert.notEqual(after.verifier, newPassword);
  assert.equal(
    (await send("recover", { code, newPassword: random() })).status,
    401,
  );
  assert.equal((await send("login", { password })).status, 401);
  assert.equal((await send("login", { password: newPassword })).status, 200);
});

test("No owner action uses bearer authority, cross-origin requests or missing cookies. Recovery is rate limited.", async (t) => {
  const { send, owner, password, newPassword, cookie } = await fixture(t);
  for (const action of [
    "sessions",
    "idle",
    "revoke-sessions",
    "password",
    "recovery-code",
    "revoke-recovery",
  ]) {
    assert.equal((await send(action, {})).status, 401);
    assert.equal((await send(action, {}, cookie + "; " + cookie)).status, 401);
    assert.equal(
      (await owner(action, {}, { authorization: "Bearer " + random() })).status,
      403,
    );
    assert.equal(
      (await owner(action, {}, { origin: "https://other.invalid" })).status,
      403,
    );
    assert.equal(
      (await owner(action, {}, { "sec-fetch-site": "cross-site" })).status,
      403,
    );
  }
  assert.equal(
    (
      await send("recover", { code: random(), newPassword }, "", {
        origin: "https://other.invalid",
      })
    ).status,
    403,
  );
  assert.equal(
    (await owner("password", { password: [password], newPassword })).status,
    400,
  );
  assert.equal(
    (await send("recover", { code: "bad", newPassword })).status,
    400,
  );
  assert.equal(
    (
      await send("recover", {
        code: random(),
        newPassword: newPassword.repeat(130),
      })
    ).status,
    400,
  );
  for (let i = 0; i < 9; i++)
    assert.equal(
      (await send("recover", { code: random(), newPassword })).status,
      401,
    );
  const limited = await owner("recovery-code", { password });
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "300");
  assert.equal((await owner("sessions")).status, 200);
});

test("A rotated, revoked or expired recovery code cannot be redeemed or retrieved.", async (t) => {
  const { owner, send, password, newPassword, one, run, active, issue } =
    await fixture(t);
  const first = await issue();
  const replacement = await issue();
  assert.notEqual(first.code, replacement.code);
  const record = await one("SELECT * FROM atlas_recovery");
  assert.equal(record.code_hash, await digest(replacement.code));
  assert.equal(
    (await send("recover", { code: first.code, newPassword })).status,
    401,
  );
  const list = await (await owner("sessions")).json();
  assert.equal(list.recoveryExpires, replacement.expires);
  assert.ok(!JSON.stringify(list).includes(record.code_hash));
  assert.ok(!JSON.stringify(list).includes(replacement.code));
  assert.equal(
    (await owner("revoke-recovery", { password: random() })).status,
    401,
  );
  assert.equal((await owner("revoke-recovery", { password })).status, 200);
  assert.equal(
    (await send("recover", { code: replacement.code, newPassword })).status,
    401,
  );
  const final = await issue();
  await run("UPDATE atlas_recovery SET expires=0");
  assert.equal(
    (await send("recover", { code: final.code, newPassword })).status,
    401,
  );
  assert.equal((await (await owner("sessions")).json()).recoveryExpires, null);
  assert.equal(await active(), true);
});

for (const adapter of ["SQLite", "libSQL"])
  test(
    adapter +
      " recovery atomically consumes a single code and revokes sessions, ordinary tokens and MCP approval receipts.",
    async (t) => {
      const { send, password, newPassword, one, run, active, issue } =
        await fixture(t, adapter === "libSQL");
      const other = cookieOf(await send("login", { password }));
      const { code } = await issue();
      const account = await one("SELECT * FROM people");
      const workspace = await one("SELECT * FROM spaces");
      await run(
        "INSERT INTO grants(hash,wid,kind,role,expires) VALUES(?, 'workspace', 'agent', 'viewer', ?)",
        random(),
        Date.now() + 60000,
      );
      await run(
        "INSERT INTO grants(hash,wid,kind,role,expires) VALUES(?, 'workspace', 'request', 'viewer', ?)",
        random(),
        Date.now() + 60000,
      );
      await run(
        "CREATE TABLE atlas_import_jobs(wid TEXT PRIMARY KEY,kind TEXT,secret TEXT,expires INTEGER,tag TEXT,rev INTEGER)",
      );
      await run(
        "INSERT INTO atlas_import_jobs VALUES('private','mcp',?,?,?,5)",
        random(),
        Date.now() + 60000,
        "approved:" + random(),
      );
      await run(
        "INSERT INTO atlas_import_jobs VALUES('upload','archive',NULL,0,'in-progress',7)",
      );
      const before = await one(
        "SELECT * FROM atlas_import_jobs WHERE kind='mcp'",
      );
      assert.equal(
        (await send("recover", { code: random(), newPassword })).status,
        401,
      );
      assert.deepEqual(
        await one("SELECT * FROM atlas_import_jobs WHERE kind='mcp'"),
        before,
      );
      assert.equal(await active(), true);
      const both = await Promise.all([
        send("recover", { code, newPassword }),
        send("recover", { code, newPassword }),
      ]);
      assert.deepEqual(both.map((r) => r.status).sort(), [200, 401]);
      assert.equal(await active(), false);
      assert.equal(await active(other), false);
      assert.equal(await one("SELECT * FROM atlas_recovery"), null);
      assert.equal(await one("SELECT * FROM grants WHERE kind='agent'"), null);
      assert.ok(await one("SELECT * FROM grants WHERE kind='request'"));
      assert.deepEqual(
        await one("SELECT * FROM atlas_import_jobs WHERE kind='mcp'"),
        { ...before, secret: null, expires: 0, tag: null, rev: 6 },
      );
      assert.equal(
        (await one("SELECT rev FROM atlas_import_jobs WHERE kind='archive'"))
          .rev,
        7,
      );
      assert.deepEqual(await one("SELECT * FROM people"), account);
      assert.deepEqual(await one("SELECT * FROM spaces"), workspace);
      assert.equal((await send("login", { password })).status, 401);
      assert.equal(
        (await send("login", { password: newPassword })).status,
        200,
      );
    },
  );

test("An interrupted recovery rolls back credential replacement, session deletion and grant revocation together.", async (t) => {
  const { db, send, newPassword, active, one, run, issue } = await fixture(t);
  const { code } = await issue();
  const prior = await one("SELECT * FROM atlas_owner");
  await run(
    "INSERT INTO grants(hash,wid,kind,role,expires) VALUES(?, 'workspace','agent','viewer',?)",
    random(),
    Date.now() + 60000,
  );
  await run(
    "CREATE TRIGGER stop_delete BEFORE DELETE ON grants BEGIN SELECT RAISE(ABORT,'synthetic storage failure'); END",
  );
  await assert.rejects(
    send("recover", { code, newPassword }),
    /synthetic storage failure/,
  );
  assert.equal(await active(), true);
  assert.deepEqual(await one("SELECT * FROM atlas_owner"), prior);
  assert.ok(await one("SELECT * FROM grants WHERE kind='agent'"));
  assert.ok(await one("SELECT * FROM atlas_recovery"));
  await run("DROP TRIGGER stop_delete");
  // A concurrent first import creates its storage after discovery and
  // before the credential batch starts. It must not escape revocation.
  const concurrent = {
    ...db,
    batch: async (commands) => {
      if (commands.length === 4) {
        await run(
          "CREATE TABLE atlas_import_jobs(kind TEXT, secret TEXT, expires INTEGER, tag TEXT, rev INTEGER)",
        );
        await run(
          "INSERT INTO atlas_import_jobs VALUES('mcp',?,?,NULL,1)",
          random(),
          Date.now() + 60000,
        );
      }
      return db.batch(commands);
    },
  };
  assert.equal(
    (await auth(request("recover", { code, newPassword }), concurrent)).status,
    401,
  );
  assert.equal(await active(), true);
  assert.ok(await one("SELECT * FROM atlas_recovery"));
  assert.equal((await send("recover", { code, newPassword })).status, 200);
  assert.equal(
    (await one("SELECT secret FROM atlas_import_jobs")).secret,
    null,
  );
});

test("Existing databases can opt in without recreating the owner or importing data.", async (t) => {
  const { owner, send, run, one, issue, newPassword } = await fixture(t);
  const prior = await one("SELECT * FROM atlas_owner");
  await run("DROP TABLE atlas_recovery");
  assert.equal(
    (await send("recover", { code: random(), newPassword })).status,
    401,
  );
  assert.equal(
    await one("SELECT name FROM sqlite_master WHERE name='atlas_recovery'"),
    null,
  );
  assert.equal((await owner("sessions")).status, 200);
  assert.deepEqual(await one("SELECT * FROM atlas_owner"), prior);
  const { code } = await issue();
  assert.equal((await send("recover", { code, newPassword })).status, 200);
});

test("A login started before a password change cannot issue a stale session after the transaction commits.", async (t) => {
  const { db, owner, password, newPassword, active, one } = await fixture(t);
  const delayed = {
    ...db,
    batch: async (commands) => {
      if (commands.length === 2) {
        const result = await owner("password", { password, newPassword });
        assert.equal(result.status, 200);
      }
      return db.batch(commands);
    },
  };
  const stale = await auth(request("login", { password }), delayed);
  assert.equal(stale.status, 401);
  assert.equal(await active(), false);
  assert.equal(await one("SELECT * FROM atlas_sessions"), null);
});
