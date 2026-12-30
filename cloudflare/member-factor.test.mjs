import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import { openSQLite } from "../scripts/sqlite.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import { bootstrap, ownerProfile } from "./bootstrap.mjs";
import { auth, signedIn } from "./auth.mjs";
import { memberAuth, memberPrincipal } from "./members.mjs";
import { verifyTotp } from "./totp.mjs";

const origin = "https://atlas.test";
const random = () => randomBytes(32).toString("hex");
const req = (action, data, cookie = "", headers = {}) =>
  new Request(`${origin}/_atlas/${action}`, {
    method: "POST",
    headers: { origin, cookie, "content-type": "application/json", ...headers },
    body: JSON.stringify(data),
  });
const asCookie = (result) => result.headers.get("set-cookie").split(";")[0];

function codeFromKey(secret) {
  const bits = [...secret]
    .map((ch) =>
      "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567"
        .indexOf(ch)
        .toString(2)
        .padStart(5, "0"),
    )
    .join("");
  const raw = Buffer.from(
    bits.match(/.{8}/g).map((group) => parseInt(group, 2)),
  );
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000)));
  const mac = createHmac("sha1", raw).update(counter).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}

async function setup(t, adapter = "SQLite") {
  t.mock.timers.enable({ apis: ["Date"], now: 1800000005000 });
  const client =
    adapter === "libSQL" ? createClient({ url: "file::memory:" }) : null;
  const db = client ? libsqlDatabase(client) : openSQLite(":memory:");
  t.after(() => (client ? client.close() : db.close()));
  const env = {
    ATLAS_ACTIVATION_CODE: random(),
    ATLAS_KEY: randomBytes(32).toString("base64"),
  };
  const principal = ownerProfile(env);
  await bootstrap(db, env);
  const owner = asCookie(
    await auth(
      req("activate", { password: random(), code: env.ATLAS_ACTIVATION_CODE }),
      db,
      env.ATLAS_KEY,
    ),
  );
  const post = (path, data, cookie = "", headers = {}, database = db) =>
    memberAuth(
      req("member-" + path, data, cookie, headers),
      database,
      principal,
      env.ATLAS_KEY,
    );
  const member = async (email = "designer@example.invalid") => {
    const password = random();
    const invitation = await post(
      "invite",
      { id: "workspace", email, role: "viewer" },
      owner,
    );
    assert.equal(invitation.status, 200);
    const { code } = await invitation.json();
    const joined = await post("claim", {
      email,
      code,
      password,
      name: "Taylor",
    });
    assert.equal(joined.status, 200);
    const cookie = asCookie(joined);
    const action = (path, fields = {}, session = cookie) =>
      post(path, { password, ...fields }, session);
    const profile = async () => (await action("profile")).json();
    const login = (fields = {}) =>
      post("login", { email, password, ...fields });
    async function start() {
      const r = await action("mfa-start");
      assert.equal(r.status, 200);
      const { secret, uri, expires } = await r.json();
      assert.equal(expires, Date.now() + 600000);
      assert.equal(new URL(uri).searchParams.get("secret"), secret);
      return secret;
    }
    const enable = async (secret) => {
      const r = await action("mfa-enable", { otp: codeFromKey(secret) });
      assert.equal(r.status, 200);
      assert.deepEqual(await r.json(), { ok: true });
    };
    return { cookie, password, email, action, profile, login, start, enable };
  };
  const active = (session) =>
    memberPrincipal(req("member-profile", {}, session), db);
  return { db, member, owner, post, active, installationKey: env.ATLAS_KEY };
}

for (const adapter of ["SQLite", "libSQL"])
  test(
    adapter +
      " requires the enrolled member's password and fresh OTP on each sign-in and disable",
    async (t) => {
      const { member, active } = await setup(t, adapter);
      const { action, profile, login, start, enable, cookie } = await member();
      const second = asCookie(await login());
      const secret = await start();
      assert.equal((await profile()).mfaEnabled, false);
      await enable(secret);
      assert.equal((await profile()).mfaEnabled, true);
      assert.ok(await active(cookie));
      assert.equal(await active(second), null);
      const challenge = await login();
      assert.equal(challenge.status, 401);
      assert.deepEqual(await challenge.json(), {
        ok: false,
        mfaRequired: true,
      });
      assert.equal(challenge.headers.get("set-cookie"), null);
      assert.deepEqual(await (await login({ password: random() })).json(), {
        ok: false,
      });
      assert.equal((await login({ otp: codeFromKey(secret) })).status, 401);
      t.mock.timers.tick(30000);
      const otp = codeFromKey(secret);
      const attempts = await Promise.all([login({ otp }), login({ otp })]);
      assert.deepEqual(attempts.map((r) => r.status).sort(), [200, 401]);
      const fresh = asCookie(attempts.find((r) => r.status === 200));
      assert.ok(await active(fresh));
      assert.equal((await action("mfa-disable", { otp })).status, 401);
      assert.equal((await action("mfa-disable", { otp })).status, 429);
      t.mock.timers.tick(300001);
      const removed = await action("mfa-disable", { otp: codeFromKey(secret) });
      assert.equal(removed.status, 200);
      assert.equal((await profile()).mfaEnabled, false);
      assert.equal(await active(fresh), null);
      assert.ok(await active(cookie));
      assert.equal((await login()).status, 200);
    },
  );

test("Member enrollment rejects owner cookies, wrong passwords, cross-origin requests, different sessions and expired secrets", async (t) => {
  const { db, member, post, owner } = await setup(t);
  const { password, action, login, start, profile, cookie } = await member();
  assert.equal((await post("mfa-start", { password }, owner)).status, 401);
  assert.equal(
    (
      await post("mfa-start", { password }, cookie, {
        origin: "https://other.invalid",
      })
    ).status,
    403,
  );
  assert.equal((await action("mfa-start", { password: random() })).status, 401);
  const other = asCookie(await login());
  const secret = await start(),
    otp = codeFromKey(secret);
  assert.equal((await action("mfa-enable", { otp }, other)).status, 409);
  assert.equal((await action("mfa-enable", { otp: "invalid" })).status, 401);
  t.mock.timers.tick(600001);
  assert.equal(
    (await action("mfa-enable", { otp: codeFromKey(secret) })).status,
    409,
  );
  assert.equal((await profile()).mfaEnabled, false);
  assert.equal((await login()).status, 200);
  assert.ok(await signedIn(req("sessions", {}, owner), db));
});

test("Enabling member MFA never discloses a seed to another user or permits swapping owner and member ciphertext", async (t) => {
  const { db, member, installationKey } = await setup(t);
  const first = await member(),
    second = await member("writer@example.invalid");
  const secret = await first.start();
  await first.enable(secret);
  const own = await first.profile(),
    other = await second.profile();
  assert.equal(own.mfaEnabled, true);
  assert.equal(other.mfaEnabled, false);
  assert.ok(!JSON.stringify([own, other]).includes(secret));
  const { encrypted } = await db
    .prepare("SELECT encrypted FROM atlas_member_totp WHERE uid=?")
    .bind(own.uid)
    .first();
  assert.ok(!encrypted.includes(secret));
  const otp = codeFromKey(secret);
  assert.notEqual(
    await verifyTotp(installationKey, encrypted, otp, Date.now(), own.uid),
    null,
  );
  await assert.rejects(
    verifyTotp(installationKey, encrypted, otp, Date.now(), other.uid),
  );
  await assert.rejects(verifyTotp(installationKey, encrypted, otp, Date.now()));
  assert.equal((await first.action("mfa-start")).status, 409);
  assert.equal((await second.login()).status, 200);
});

test("A member sign-in delayed until MFA enrollment cannot open a new session", async (t) => {
  const { db, member, post } = await setup(t);
  const { password, email, start, enable, profile } = await member();
  const secret = await start();
  let delayed = false;
  const wrapper = {
    ...db,
    batch: async (commands) => {
      if (commands.length === 2 && !delayed) {
        delayed = true;
        await enable(secret);
      }
      return db.batch(commands);
    },
  };
  const result = await post("login", { password, email }, "", {}, wrapper);
  assert.equal(delayed, true);
  assert.equal(result.status, 401);
  assert.equal(result.headers.get("set-cookie"), null);
  assert.equal((await profile()).mfaEnabled, true);
});
