import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import { openSQLite } from "../scripts/sqlite.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import {
  auth,
  cookieHash,
  digest,
  documentContext,
  signedIn,
} from "./auth.mjs";
import { bootstrap, ownerProfile } from "./bootstrap.mjs";
import { memberAuth, memberPrincipal } from "./members.mjs";
import {
  idleMilliseconds,
  sessionSeconds,
  validateSession,
} from "./session.mjs";

const origin = "https://atlas.test";
const minute = 60000;
const day = 1440 * minute;
const random = () => randomBytes(32).toString("hex");
const cookieOf = (response) => response.headers.get("set-cookie").split(";")[0];
const request = (path, cookie, body = {}, headers = {}) =>
  new Request(origin + path, {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

async function fixture(t, minutes) {
  t.mock.timers.enable({ apis: ["Date"], now: 1810000000000 });
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  const env = {
    ATLAS_KEY: randomBytes(32).toString("base64"),
    ATLAS_ACTIVATION_CODE: random(),
  };
  await bootstrap(db, env);
  const owner = ownerProfile(env);
  const account = (path, cookie, body) =>
    auth(request("/_atlas/" + path, cookie, body), db, env.ATLAS_KEY, minutes);
  const team = (path, cookie, body) =>
    memberAuth(
      request("/_atlas/member-" + path, cookie, body),
      db,
      owner,
      env.ATLAS_KEY,
      minutes,
    );
  const password = random();
  const cookie = cookieOf(
    await account("activate", "", {
      code: env.ATLAS_ACTIVATION_CODE,
      password,
    }),
  );
  const present = (path, headers = {}) =>
    signedIn(request("/api/" + path, cookie, {}, headers), db, minutes);
  return { db, cookie, present, password, team, account };
}

test("A browser document binds to one session without exposing credentials or granting access", async (t) => {
  const { db, cookie, password, account } = await fixture(t);
  const req = request("/api/session", cookie);
  const context = await documentContext(req);
  assert.ok(/^[a-f0-9]{32}$/.test(context));
  assert.ok(!(await cookieHash(req)).includes(context));
  assert.ok(!cookie.includes(context));
  assert.equal(await documentContext(request("/api/me", cookie)), context);
  assert.equal(await documentContext(request("/api/me", "")), null);
  assert.equal(
    await documentContext(request("/api/me", cookie + "; " + cookie)),
    null,
  );
  assert.equal(
    await signedIn(
      request("/api/me", "", {}, { "X-Atlas-Document": context }),
      db,
    ),
    false,
  );
  const fresh = cookieOf(await account("login", cookie, { password }));
  assert.ok(context !== (await documentContext(request("/api/me", fresh))));
  assert.equal(await signedIn(req, db), false);
  assert.equal(await signedIn(request("/api/me", fresh), db), true);
});

test("Browser idle policy accepts whole minutes between 1 and 1440 and defaults safely", () => {
  for (const n of ["1", 10, "1440"])
    assert.equal(idleMilliseconds(n), n * minute);
  for (const value of [undefined, null, "", "0", 0])
    assert.equal(idleMilliseconds(value), 14 * day);
  for (const value of ["1.5", "-1", "1441", "off", Infinity])
    assert.equal(idleMilliseconds(value), 60 * minute);
});

test("Idle owner expires despite polling, passive requests or cross-site activity hints", async (t) => {
  const { db, cookie, present, account } = await fixture(t, "60");
  const original = await db.prepare("SELECT * FROM atlas_sessions").first();
  assert.equal(original.expires, Date.now() + 60 * minute);
  t.mock.timers.tick(59 * minute);
  for (const path of ["version", "load", "inbox", "discussionList", "reader"])
    assert.equal(await present(path), true);
  assert.equal(
    await present("version", {
      origin: "https://other.invalid",
      "x-atlas-activity": "1",
    }),
    true,
  );
  assert.equal(
    await signedIn(
      new Request(origin + "/media/file", { headers: { cookie } }),
      db,
      "60",
    ),
    true,
  );
  assert.deepEqual(
    await db.prepare("SELECT * FROM atlas_sessions").first(),
    original,
  );
  t.mock.timers.tick(minute);
  assert.equal(await present("version", { "x-atlas-activity": "1" }), false);
  assert.equal((await account("sessions", cookie)).status, 401);
  assert.equal(
    await db
      .prepare("SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?")
      .bind(original.hash, Date.now())
      .first(),
    null,
  );
});

test("Same-origin activity refreshes at most once per touch window without extending the 14-day cap", async (t) => {
  const { db, cookie, present, account } = await fixture(t, "1440");
  const started = Date.now();
  const row = () => db.prepare("SELECT * FROM atlas_sessions").first();
  const changes = async () =>
    (await db.prepare("SELECT total_changes() AS n").first()).n;
  const before = await changes();
  t.mock.timers.tick(29000);
  assert.equal(await present("save"), true);
  assert.equal(await changes(), before);
  t.mock.timers.tick(1000);
  assert.equal(await present("version", { "x-atlas-activity": "1" }), true);
  assert.equal(await changes(), before + 1);
  assert.equal((await row()).expires, Date.now() + day);
  for (let i = 1; i < 28; i++) {
    t.mock.timers.tick(day / 2);
    assert.equal(await present("save"), true);
    assert.ok((await row()).expires <= started + 14 * day);
  }
  assert.equal((await row()).created, started);
  assert.equal((await row()).expires, started + 14 * day);
  const sessions = (await (await account("sessions", cookie)).json()).sessions;
  assert.deepEqual(sessions, [
    { current: true, created: started, expires: started + 14 * day },
  ]);
  t.mock.timers.tick(day / 2 - 30000);
  assert.equal(await present("save"), false);
});

test("A shorter policy and logout cannot be undone by stale activity", async (t) => {
  const { db, cookie, account, password } = await fixture(t, "60");
  t.mock.timers.tick(5 * minute);
  const incoming = request("/api/save", cookie);
  assert.equal(await signedIn(incoming, db, "5"), false);
  assert.equal(await signedIn(incoming, db, "60"), false);
  const fresh = cookieOf(await account("login", "", { password }));
  const row = await db.prepare("SELECT * FROM atlas_sessions").first();
  t.mock.timers.tick(minute);
  assert.equal((await account("logout", fresh)).status, 200);
  assert.equal(
    await validateSession(
      db,
      "atlas_sessions",
      row,
      request("/api/save", fresh),
      "60",
    ),
    false,
  );
  assert.equal(await signedIn(request("/api/save", fresh), db), false);
});

test("Independent member sessions use the installation timeout on claims, login, API reads and security operations", async (t) => {
  const { db, cookie, team } = await fixture(t, "2");
  const email = "test@example.invalid",
    password = random();
  const invite = await team("invite", cookie, {
    id: "workspace",
    email,
    role: "viewer",
  });
  const { code } = await invite.json();
  const member = cookieOf(
    await team("claim", "", { email, password, name: "Studio", code }),
  );
  const second = cookieOf(await team("login", "", { email, password }));
  const active = (token, flag) =>
    memberPrincipal(
      request(
        "/api/version",
        token,
        {},
        flag ? { "x-atlas-activity": "1" } : {},
      ),
      db,
      "2",
    );
  t.mock.timers.tick(90 * 1000);
  assert.equal((await active(member, true)).email, email);
  assert.equal((await active(second, false)).email, email);
  t.mock.timers.tick(30 * 1000);
  assert.equal((await active(member, false)).email, email);
  assert.equal(await active(second, true), null);
  assert.equal((await team("profile", second)).status, 401);
  assert.equal((await team("mfa-start", second, { password })).status, 401);
  assert.equal((await team("list", cookie, { id: "workspace" })).status, 401);
  t.mock.timers.tick(90 * 1000);
  assert.equal(await active(member, true), null);
});

for (const adapter of ["SQLite", "libSQL", "D1"]) {
  test(
    adapter +
      " migrates old sessions using issuance time, never an extra full idle window",
    async (t) => {
      let db;
      if (adapter === "libSQL") {
        const client = createClient({ url: "file::memory:" });
        t.after(() => client.close());
        db = libsqlDatabase(client);
      } else if (adapter === "D1") {
        const { Miniflare, convertV4MiniflareOptions } =
          await import("miniflare");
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
        db = await mf.getD1Database("DB");
      } else {
        db = openSQLite(":memory:");
        t.after(() => db.close());
      }
      const now = Date.now();
      const recent = random(),
        stale = random();
      const req = (token) => request("/api/version", "__Host-atlas=" + token);
      await db.batch([
        db.prepare(
          "CREATE TABLE atlas_sessions (hash TEXT PRIMARY KEY NOT NULL, expires INTEGER NOT NULL)",
        ),
        db
          .prepare("INSERT INTO atlas_sessions VALUES(?,?)")
          .bind(await digest(recent), now + sessionSeconds * 1000 - minute),
        db
          .prepare("INSERT INTO atlas_sessions VALUES(?,?)")
          .bind(await digest(stale), now + sessionSeconds * 1000 - 65 * minute),
      ]);
      assert.equal(await signedIn(req(random()), db), false);
      assert.equal(
        (await db.prepare("PRAGMA table_info(atlas_sessions)").all()).results
          .length,
        2,
      );
      const check = () => signedIn(req(recent), db, "60");
      if (adapter === "SQLite")
        assert.deepEqual(await Promise.all([check(), check()]), [true, true]);
      assert.equal(await check(), true);
      assert.equal(await signedIn(req(stale), db, "60"), false);
      const row = await db
        .prepare("SELECT * FROM atlas_sessions WHERE hash=?")
        .bind(await digest(recent))
        .first();
      assert.equal(row.created, now - minute);
      assert.equal(row.touched, now - minute);
      assert.equal(row.expires, now + 59 * minute);
      const member = random();
      await db.batch([
        db.prepare(
          "CREATE TABLE atlas_member_sessions(hash TEXT PRIMARY KEY, uid TEXT, expires INTEGER)",
        ),
        db.prepare(
          "CREATE TABLE atlas_member_accounts(uid TEXT PRIMARY KEY, email TEXT)",
        ),
        db.prepare("CREATE TABLE members(uid TEXT, role TEXT)"),
        db.prepare("CREATE TABLE people(id TEXT PRIMARY KEY, name TEXT)"),
        db.prepare("INSERT INTO members VALUES('test','viewer')"),
        db.prepare("INSERT INTO people VALUES('test','Test')"),
        db.prepare(
          "INSERT INTO atlas_member_accounts VALUES('test','test@example.invalid')",
        ),
        db
          .prepare("INSERT INTO atlas_member_sessions VALUES(?,'test',?)")
          .bind(await digest(member), now + sessionSeconds * 1000 - minute),
      ]);
      assert.equal((await memberPrincipal(req(member), db, "60")).uid, "test");
      const touched = request(
        "/api/version",
        "__Host-atlas=" + member,
        {},
        { "x-atlas-activity": "1" },
      );
      assert.equal((await memberPrincipal(touched, db, "60")).uid, "test");
      const updated = await db
        .prepare("SELECT * FROM atlas_member_sessions")
        .first();
      assert.equal(updated.created, now - minute);
      assert.ok(updated.touched >= now);
      assert.equal(updated.expires, updated.touched + 60 * minute);
      for (const [prefix, token] of [
        ["", recent],
        ["member-", member],
      ]) {
        const send = async (value) => {
          const act = request(
            "/_atlas/" + prefix + "idle",
            "__Host-atlas=" + token,
            value,
          );
          return prefix
            ? memberAuth(act, db, {}, undefined, "60")
            : auth(act, db, undefined, "60");
        };
        assert.equal((await send({ minutes: 100 })).status, 400);
        const changed = await (await send({ minutes: 2 })).json();
        assert.deepEqual(changed.idle, { minutes: 2, maximum: 60 });
        assert.ok(changed.expires >= now + 2 * minute);
        assert.equal((await (await send({})).json()).idle.minutes, 2);
        const inherited = await (await send({ minutes: 0 })).json();
        assert.deepEqual(inherited.idle, { minutes: 0, maximum: 60 });
        assert.ok(inherited.expires >= now + 60 * minute);
      }
    },
  );
}

test("Idle sign-out starts off, costs no activity writes and never bypasses the absolute cap", async (t) => {
  const { db, cookie, present, account } = await fixture(t);
  const started = Date.now();
  const options = await (await account("sessions", cookie)).json();
  assert.deepEqual(options.idle, { minutes: 0, maximum: 0 });
  assert.equal(options.sessions[0].expires, started + 14 * day);
  const changes = async () =>
    (await db.prepare("SELECT total_changes() AS n").first()).n;
  const before = await changes();
  t.mock.timers.tick(13 * day);
  for (let i = 0; i < 60; i++) {
    t.mock.timers.tick(minute);
    assert.ok(await present("version", { "x-atlas-activity": "1" }));
    assert.ok(await present("save"));
  }
  assert.equal(await changes(), before);
  t.mock.timers.tick(day - 60 * minute);
  assert.equal(await present("version"), false);
  assert.equal((await account("idle", cookie, { minutes: 0 })).status, 401);
});

test("Idle sign-out is browser-specific, reversible and race-safe for an owner", async (t) => {
  const { db, cookie, password, account, present } = await fixture(t);
  const other = cookieOf(await account("login", "", { password }));
  const started = Date.now();
  const option = (body) => account("idle", cookie, body);
  for (const body of [
    { minutes: -1 },
    { minutes: null },
    { minutes: "5" },
    { minutes: 1441 },
    { minutes: 0.1 },
    { minutes: 0, hash: "other" },
  ]) {
    assert.equal((await option(body)).status, 400);
  }
  assert.equal((await option({ minutes: 30 })).status, 200);
  const old = await db
    .prepare("SELECT * FROM atlas_sessions WHERE idle_minutes=30")
    .first();
  assert.equal(old.expires, started + 30 * minute);
  assert.equal((await (await account("idle", other)).json()).idle.minutes, 0);
  t.mock.timers.tick(4 * minute);
  const disabled = await (await option({ minutes: 0 })).json();
  assert.equal(disabled.expires, started + 14 * day);
  assert.ok(
    await validateSession(
      db,
      "atlas_sessions",
      old,
      request("/api/save", cookie),
    ),
  );
  t.mock.timers.tick(2 * day);
  assert.ok(await present("version"));
  const chosen = await (await option({ minutes: 5 })).json();
  assert.equal(chosen.expires, Date.now() + 5 * minute);
  t.mock.timers.tick(4 * minute);
  assert.ok(await present("save"));
  t.mock.timers.tick(5 * minute);
  assert.equal(await present("save"), false);
  assert.equal((await option({ minutes: 0 })).status, 401);
  assert.equal((await account("sessions", other)).status, 200);
});

test("An administrator ceiling remains mandatory for both roles and bounds every choice", async (t) => {
  const { db, cookie, account, team } = await fixture(t, "12");
  const email = "example@example.invalid",
    password = random();
  const code = (
    await (
      await team("invite", cookie, { id: "workspace", email, role: "viewer" })
    ).json()
  ).code;
  const member = cookieOf(
    await team("claim", "", { email, password, name: "Studio", code }),
  );
  assert.equal((await team("idle", cookie, { minutes: 1 })).status, 401);
  assert.equal((await account("idle", member, { minutes: 1 })).status, 401);
  for (const [run, token] of [
    [account, cookie],
    [team, member],
  ]) {
    const update = async (minutes) => run("idle", token, { minutes });
    assert.equal((await update(13)).status, 400);
    assert.deepEqual((await (await update(5)).json()).idle, {
      minutes: 5,
      maximum: 12,
    });
    const result = await (await update(0)).json();
    assert.deepEqual(result.idle, { minutes: 0, maximum: 12 });
    assert.equal(result.expires, Date.now() + 12 * minute);
  }
  assert.equal((await team("idle", member, { minutes: 3 })).status, 200);
  t.mock.timers.tick(3 * minute);
  assert.equal((await team("idle", member, { minutes: 0 })).status, 401);
  assert.ok(await signedIn(request("/api/version", cookie), db, "12"));
  t.mock.timers.tick(9 * minute);
  assert.equal((await account("idle", cookie, { minutes: 0 })).status, 401);
});

test("Upgrading 0.3.1 preserves active sessions without reviving an expired session or resetting the 14-day clock", async (t) => {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  const live = random(),
    expired = random(),
    now = Date.now();
  await db.batch([
    db.prepare(
      "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY, expires INTEGER, created INTEGER, touched INTEGER)",
    ),
    db
      .prepare("INSERT INTO atlas_sessions VALUES(?,?,?,?)")
      .bind(await digest(live), now + minute, now - day, now - 59 * minute),
    db
      .prepare("INSERT INTO atlas_sessions VALUES(?,?,?,?)")
      .bind(await digest(expired), now - minute, now - day, now - 61 * minute),
  ]);
  const check = (token) =>
    signedIn(request("/api/version", "__Host-atlas=" + token), db);
  assert.ok(await check(live));
  assert.equal(await check(expired), false);
  const row = await db
    .prepare("SELECT * FROM atlas_sessions WHERE hash=?")
    .bind(await digest(live))
    .first();
  assert.equal(row.idle_minutes, 0);
  assert.equal(row.expires, now + 13 * day);
});
