import { atlas } from "../worker/atlas.mjs";
import { d1Bucket } from "./d1-bucket.mjs";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { test } from "node:test";
import { createClient } from "@libsql/client";
import { openSQLite } from "../scripts/sqlite.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import { bootstrap, ownerProfile } from "./bootstrap.mjs";
import { auth, digest, publicSalt, signedIn } from "./auth.mjs";
import { memberAuth, memberPrincipal, memberLogout } from "./members.mjs";

const origin = "https://atlas.test";
const random = () => randomBytes(32).toString("hex");
const request = (action, data = {}, cookie = "", headers = {}) =>
  new Request(origin + "/_atlas/" + action, {
    method: "POST",
    headers: { origin, cookie, "Content-Type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
const extract = (r) => r.headers.get("set-cookie").split(";")[0];
const email = "studio@example.invalid";
const initial = { id: "workspace", email, role: "viewer" };
async function fixture(t, adapter = "SQLite") {
  let db;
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
    db = await mf.getD1Database("DB");
  } else if (adapter === "libSQL") {
    const client = createClient({ url: "file::memory:" });
    t.after(() => client.close());
    db = libsqlDatabase(client);
  } else {
    db = openSQLite(":memory:");
    t.after(() => db.close());
  }
  const env = {
    ATLAS_ACTIVATION_CODE: random(),
    ATLAS_KEY: randomBytes(32).toString("base64"),
  };
  const principal = ownerProfile(env);
  await bootstrap(db, env);
  const activated = await auth(
    request("activate", {
      password: random(),
      code: env.ATLAS_ACTIVATION_CODE,
    }),
    db,
    env.ATLAS_KEY,
  );
  assert.equal(activated.status, 200);
  const owner = extract(activated),
    password = random();
  const post = (action, body, cookie, headers) =>
    memberAuth(
      request("member-" + action, body, cookie, headers),
      db,
      principal,
      env.ATLAS_KEY,
    );
  const invited = async (fields = {}) => {
    const response = await post("invite", { ...initial, ...fields }, owner);
    assert.equal(response.status, 200);
    const invitation = await response.json();
    assert.match(invitation.code, /^[0-9a-f]{64}$/);
    return invitation;
  };
  const query = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .first();
  const run = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  const get = (cookie) =>
    memberPrincipal(request("member-profile", {}, cookie), db);
  const join = (code, fields = {}) =>
    post("claim", { code, email, name: "Taylor", password, ...fields });
  return {
    db,
    principal,
    owner,
    password,
    post,
    invited,
    query,
    run,
    get,
    join,
  };
}

for (const adapter of ["SQLite", "libSQL", "D1"]) {
  test(
    adapter +
      " signs in a new collaborator and keeps the owner session namespace separate",
    async (t) => {
      const { db, post, owner, invited, get, query, join, password } =
        await fixture(t, adapter);
      assert.equal(await get(owner), null);
      const { code } = await invited({
        email: email.toUpperCase(),
        role: "commenter",
      });
      const pending = await query("SELECT * FROM atlas_member_invites");
      assert.equal(pending.hash, await digest(code));
      assert.ok(!JSON.stringify(pending).includes(code));
      const result = await join(code, {
        uid: "owner",
        role: "owner",
        email: "  " + email + "  ",
      });
      assert.equal(result.status, 200);
      assert.match(
        result.headers.get("set-cookie"),
        /^__Host-atlas=.*Secure; HttpOnly; SameSite=Lax/,
      );
      const cookie = extract(result);
      const actor = await get(cookie);
      assert.match(actor.uid, /^collab-/);
      assert.equal(actor.name, "Taylor");
      assert.equal(actor.email, email);
      assert.equal(await signedIn(request("sessions", {}, cookie), db), false);
      assert.equal((await post("invite", initial, cookie)).status, 401);
      assert.equal(await get(cookie + "; " + cookie), null);
      assert.equal(
        (await query("SELECT role FROM members WHERE uid=?", actor.uid)).role,
        "commenter",
      );
      assert.equal(
        (await query("SELECT accessVersion FROM spaces WHERE id='workspace'"))
          .accessVersion,
        1,
      );
      assert.equal(
        (await query("SELECT COUNT(*) AS n FROM atlas_member_invites")).n,
        0,
      );
      assert.ok(
        (
          await query(
            "SELECT verifier FROM atlas_member_accounts WHERE uid=?",
            actor.uid,
          )
        ).verifier !== password,
      );
      const profile = await (await post("profile", {}, cookie)).json();
      assert.deepEqual(profile, {
        ok: true,
        ...actor,
        salt: await publicSalt(db),
        mfaEnabled: false,
      });
      assert.equal((await join(code)).status, 401);
      assert.equal((await post("invite", initial, owner)).status, 409);
      const session = await post("login", { email, password });
      assert.equal(session.status, 200);
      const second = extract(session);
      assert.deepEqual(await get(second), actor);
      const next = random();
      assert.equal(
        (
          await post(
            "password",
            { password: random(), newPassword: next },
            cookie,
          )
        ).status,
        401,
      );
      assert.deepEqual(await get(second), actor);
      const changed = await post(
        "password",
        { password, newPassword: next },
        cookie,
      );
      assert.equal(changed.status, 200);
      assert.match(changed.headers.get("set-cookie"), /Max-Age=0$/);
      assert.equal(await get(second), null);
      assert.equal(await get(cookie), null);
      assert.equal((await post("login", { email, password })).status, 401);
      const third = extract(await post("login", { email, password: next }));
      assert.deepEqual(await get(third), actor);
      await memberLogout(
        request("logout", {}, third, { origin: "https://other.invalid" }),
        db,
      );
      assert.deepEqual(await get(third), actor);
      await memberLogout(request("logout", {}, third), db);
      assert.equal(await get(third), null);
      assert.equal(await signedIn(request("sessions", {}, owner), db), true);
    },
  );
}

test("A claim needs the chosen address and a live code. Reissue, expiry and cancellation invalidate the prior code.", async (t) => {
  const { post, owner, invited, query, join, run } = await fixture(t);
  const prior = await invited(),
    fresh = await invited();
  const pending = await (await post("list", { id: "workspace" }, owner)).json();
  assert.deepEqual(pending.invites, [
    {
      inviteId: fresh.inviteId,
      email,
      role: "viewer",
      expires: fresh.expires,
      existing: false,
    },
  ]);
  assert.equal((await join(prior.code)).status, 401);
  assert.equal(
    (await join(fresh.code, { email: "wrong@example.invalid" })).status,
    401,
  );
  assert.equal(
    (await post("revoke", { id: "workspace", inviteId: fresh.inviteId }, owner))
      .status,
    200,
  );
  assert.equal((await join(fresh.code)).status, 401);
  const expired = await invited();
  await run("UPDATE atlas_member_invites SET expires=0");
  assert.equal((await join(expired.code)).status, 401);
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_accounts")).n,
    0,
  );
  assert.equal((await query("SELECT COUNT(*) AS n FROM people")).n, 1);
});

test("Existing accounts require the current password to add a second workspace. The role and name cannot be self-assigned.", async (t) => {
  const { post, invited, get, query, join, run, password } = await fixture(t);
  const { code } = await invited();
  const first = await join(code);
  const actor = await get(extract(first));
  await run(
    "INSERT INTO spaces(id,name,icon,version,ref) VALUES('studio','Studio','home',1,'test/ref')",
  );
  await run(
    "INSERT INTO members(wid,uid,role) VALUES('studio','owner','owner')",
  );
  const other = await invited({ id: "studio", role: "editor" });
  assert.equal(other.existing, true);
  assert.equal((await join(other.code, { password: random() })).status, 401);
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM members WHERE uid=?", actor.uid)).n,
    1,
  );
  const again = await join(other.code, { name: "Different", role: "admin" });
  assert.equal(again.status, 200);
  assert.deepEqual(await get(extract(again)), actor);
  assert.equal(
    (
      await query(
        "SELECT role FROM members WHERE uid=? AND wid='studio'",
        actor.uid,
      )
    ).role,
    "editor",
  );
  await run("UPDATE members SET role='admin' WHERE uid=?", actor.uid);
  assert.equal(await get(extract(first)), null);
  await run("DELETE FROM members WHERE uid=?", actor.uid);
  assert.equal(await get(extract(again)), null);
  assert.equal((await post("login", { email, password })).status, 401);
});

test("Only a live workspace owner can offer access and every member operation is same-origin", async (t) => {
  const { db, principal, owner, post, invited, join } = await fixture(t);
  const spoof = { authorization: "Bearer " + random() };
  for (const action of [
    "invite",
    "list",
    "revoke",
    "claim",
    "login",
    "password",
    "profile",
    "mfa-start",
    "mfa-enable",
    "mfa-disable",
  ]) {
    for (const headers of [
      spoof,
      { origin: "" },
      { origin: "https://other.invalid" },
      { "sec-fetch-site": "cross-site" },
    ])
      assert.equal((await post(action, initial, owner, headers)).status, 403);
    assert.equal(
      (await post(action, initial, owner, { "content-type": "text/plain" }))
        .status,
      415,
    );
    assert.equal(
      (await post(action, { extra: "a".repeat(8193) }, owner)).status,
      400,
    );
  }
  assert.equal((await post("invite", initial)).status, 401);
  assert.equal(
    (await post("invite", { ...initial, id: "other" }, owner)).status,
    403,
  );
  assert.equal(
    (await post("invite", { ...initial, email: principal.email }, owner))
      .status,
    400,
  );
  for (const role of ["admin", "owner", "guest", "full", "content", null, ""])
    assert.equal(
      (await post("invite", { ...initial, role }, owner)).status,
      400,
    );
  const { code } = await invited();
  const ticket = extract(await join(code));
  for (const action of ["invite", "list", "revoke"])
    assert.equal((await post(action, initial, ticket)).status, 401);
  for (const action of ["sessions", "revoke-sessions", "recovery-code"])
    assert.equal((await auth(request(action, {}, ticket), db)).status, 401);
});

test("Concurrent claims consume once and a failed membership write leaves no partial identity", async (t) => {
  const { invited, join, query, run } = await fixture(t);
  const { code } = await invited();
  await run(
    "CREATE TRIGGER reject_member BEFORE INSERT ON members BEGIN SELECT RAISE(ABORT,'test failure'); END",
  );
  await assert.rejects(join(code), /test failure/);
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_accounts")).n,
    0,
  );
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_sessions")).n,
    0,
  );
  assert.equal(
    (
      await query(
        "SELECT COUNT(*) AS n FROM atlas_member_invites WHERE claim IS NULL",
      )
    ).n,
    1,
  );
  await run("DROP TRIGGER reject_member");
  const pair = await Promise.all([join(code), join(code)]);
  assert.deepEqual(pair.map((r) => r.status).sort(), [200, 401]);
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_accounts")).n,
    1,
  );
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_sessions")).n,
    1,
  );
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM accessLog WHERE action='join'")).n,
    1,
  );
});

test("An in-flight invitation cannot survive owner session revocation", async (t) => {
  const { db, post, owner, invited, query, run } = await fixture(t);
  const prior = await invited(),
    batch = db.batch;
  db.batch = async (statements) => {
    await run("DELETE FROM atlas_sessions");
    return batch(statements);
  };
  assert.equal(
    (await post("invite", { ...initial, role: "editor" }, owner)).status,
    409,
  );
  const remaining = await query(
    "SELECT invite_id AS inviteId, role FROM atlas_member_invites",
  );
  assert.deepEqual(remaining, { inviteId: prior.inviteId, role: "viewer" });
});

test("Repeated failed member sign-ins are throttled without exhausting owner or other account attempts", async (t) => {
  const { post, invited, join, owner } = await fixture(t);
  const { code } = await invited({ email: "studio.two@example.invalid" });
  for (let i = 0; i < 10; i++)
    assert.equal(
      (await post("login", { email, password: random() })).status,
      401,
    );
  const denied = await post("login", { email, password: random() });
  assert.equal(denied.status, 429);
  assert.equal(denied.headers.get("retry-after"), "300");
  assert.equal(
    (await join(code, { email: "studio.two@example.invalid" })).status,
    200,
  );
  assert.equal((await post("list", { id: "workspace" }, owner)).status, 200);
});

test("Offboarding revokes live sessions, clears grants, and gives a new invitation a fresh identity", async (t) => {
  const { db, principal, invited, join, get, query, run, post, password } =
    await fixture(t);
  await run(
    "INSERT INTO spaces(id,name,icon,version,ref) VALUES('studio','Studio','home',1,'test/ref')",
  );
  await run(
    "INSERT INTO members(wid,uid,role) VALUES('studio','owner','owner')",
  );
  const other = await invited({ id: "studio" });
  const cookie = extract(await join((await invited()).code));
  const person = await get(cookie);
  const api = async (actor, action, body = {}, status = 200) => {
    const response = await atlas(
      new Request(origin + "/api/" + action, {
        method: "POST",
        headers: { origin, "Content-Type": "application/json" },
        body: JSON.stringify({ id: "workspace", ...body }),
      }),
      {
        DB: db,
        BUCKET: d1Bucket(db),
        principal: actor,
        isMember: actor !== principal,
      },
    );
    assert.equal(response.status, status, action);
    return response.json();
  };
  const page = await api(person, "load");
  assert.equal(page.role, "viewer");
  assert.equal(page.data.pages[0].id, "home");
  await api(
    person,
    "save",
    { version: page.version, accessVersion: page.accessVersion },
    403,
  );
  for (const action of [
    "member",
    "agent",
    "importStart",
    "create",
    "history",
    "teamSave",
  ])
    await api(person, action, { userId: person.uid, role: "owner" }, 403);
  await api(principal, "member", { userId: person.uid, role: "admin" }, 403);
  await api(principal, "member", {
    userId: person.uid,
    role: "commenter",
    accessVersion: page.accessVersion,
  });
  assert.equal(await get(cookie), null);
  const fresh = extract(await post("login", { email, password }));
  assert.deepEqual(await get(fresh), person);
  assert.equal((await api(person, "load")).role, "commenter");
  await api(principal, "pageAccess", {
    pageId: "home",
    mode: "restricted",
    grants: [{ id: person.uid, type: "user", role: "viewer" }],
  });
  await api(principal, "member", { userId: person.uid, role: "remove" });
  assert.equal(await get(fresh), null);
  assert.equal((await post("login", { email, password })).status, 401);
  assert.equal((await join(other.code)).status, 401);
  assert.ok(
    !(await query("SELECT acl FROM spaces WHERE id='workspace'")).acl.includes(
      person.uid,
    ),
  );
  assert.equal(
    (await query("SELECT COUNT(*) AS n FROM atlas_member_accounts")).n,
    0,
  );
  const renewed = extract(
    await join((await invited()).code, { password: random() }),
  );
  const replacement = await get(renewed);
  assert.notEqual(replacement.uid, person.uid);
  assert.equal((await api(replacement, "load")).data.pages.length, 0);
  assert.equal((await post("login", { email, password })).status, 401);
});

// Independent authenticator for the random, disposable account in this test.
function codeFor(secret) {
  const bits = Array.from(secret, (c) =>
    "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(c).toString(2).padStart(5, "0"),
  ).join("");
  const key = Buffer.from(
    bits.match(/.{8}/g).map((group) => parseInt(group, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", key).update(counter).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}

for (const adapter of ["SQLite", "libSQL"]) {
  test(
    adapter +
      " requires the collaborator's second factor to add another workspace and to change the password",
    async (t) => {
      t.mock.timers.enable({ apis: ["Date"], now: 1800000005000 });
      const { post, invited, join, get, run, query, password } = await fixture(
        t,
        adapter,
      );
      const ticket = extract(await join((await invited()).code));
      const actor = await get(ticket);
      const { secret } = await (
        await post("mfa-start", { password }, ticket)
      ).json();
      const enabling = codeFor(secret);
      assert.equal(
        (await post("mfa-enable", { password, otp: enabling }, ticket)).status,
        200,
      );
      assert.equal(
        (await (await post("profile", {}, ticket)).json()).mfaEnabled,
        true,
      );
      await run(
        "INSERT INTO spaces(id,name,icon,version,ref) VALUES('studio','Studio','home',1,'test/ref')",
      );
      await run(
        "INSERT INTO members(wid,uid,role) VALUES('studio','owner','owner')",
      );
      const { code } = await invited({ id: "studio" });
      const challenged = await join(code);
      assert.equal(challenged.status, 401);
      assert.deepEqual(await challenged.json(), {
        ok: false,
        mfaRequired: true,
      });
      assert.equal((await join(code, { otp: enabling })).status, 401);
      assert.equal(
        (
          await query(
            "SELECT COUNT(*) AS n FROM members WHERE uid=?",
            actor.uid,
          )
        ).n,
        1,
      );
      t.mock.timers.tick(30000);
      const next = codeFor(secret);
      const accepted = await join(code, { otp: next });
      assert.equal(accepted.status, 200);
      const additional = extract(accepted);
      assert.equal(
        (
          await query(
            "SELECT COUNT(*) AS n FROM members WHERE uid=?",
            actor.uid,
          )
        ).n,
        2,
      );
      const newPassword = random(),
        body = { password, newPassword };
      assert.equal((await post("password", body, ticket)).status, 401);
      assert.equal(
        (await post("password", { ...body, otp: next }, ticket)).status,
        401,
      );
      assert.deepEqual(await get(additional), actor);
      t.mock.timers.tick(300000);
      const otp = codeFor(secret);
      assert.equal(
        (await post("password", { ...body, otp }, ticket)).status,
        200,
      );
      assert.equal(await get(ticket), null);
      assert.equal(await get(additional), null);
      const current = { email, password: newPassword };
      assert.equal((await post("login", { ...current, otp })).status, 401);
      assert.equal(
        (await (await post("login", current)).json()).mfaRequired,
        true,
      );
      t.mock.timers.tick(30000);
      const loggedIn = await post("login", {
        ...current,
        otp: codeFor(secret),
      });
      assert.equal(loggedIn.status, 200);
      assert.deepEqual(await get(extract(loggedIn)), actor);
    },
  );
}
