// Disposable fixtures. The authenticator below uses independent Node APIs.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac, randomBytes } from "node:crypto";
import { createClient } from "@libsql/client";
import { openSQLite } from "../scripts/sqlite.mjs";
import { libsqlDatabase } from "../scripts/libsql.mjs";
import { bootstrap } from "./bootstrap.mjs";
import { auth, signedIn } from "./auth.mjs";
import { matchedStep, provisionTotp, verifyTotp } from "./totp.mjs";

const origin = "https://atlas.test";
const random = () => randomBytes(32).toString("hex");
const key = () => randomBytes(32).toString("base64");
const request = (action, body, cookie = "", headers = {}) =>
  new Request(`${origin}/_atlas/${action}`, {
    method: "POST",
    headers: { origin, "content-type": "application/json", cookie, ...headers },
    body: JSON.stringify(body),
  });
const asCookie = (result) => result.headers.get("set-cookie").split(";")[0];

function authenticator(secret, now = Date.now()) {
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
  counter.writeBigUInt64BE(BigInt(Math.floor(now / 30000)));
  const mac = createHmac("sha1", raw).update(counter).digest();
  return String(
    (mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000,
  ).padStart(6, "0");
}

async function setup(t, adapter = "SQLite") {
  // A fixed server clock eliminates code rollovers during assertions.
  t.mock.timers.enable({ apis: ["Date"], now: 1800000005000 });
  const client =
    adapter === "libSQL" ? createClient({ url: "file::memory:" }) : null;
  const db = client ? libsqlDatabase(client) : openSQLite(":memory:");
  t.after(() => (client ? client.close() : db.close()));
  const password = random(),
    code = random(),
    installationKey = key();
  await bootstrap(db, {
    ATLAS_ACTIVATION_CODE: code,
    ATLAS_KEY: installationKey,
  });
  const send = (...args) => auth(request(...args), db, installationKey);
  const a = await send("activate", { password, code });
  assert.equal(a.status, 200);
  const cookie = asCookie(a);
  const owner = (path, data = {}, headers = {}) =>
    send(path, { password, ...data }, cookie, headers);
  const active = (session = cookie) =>
    signedIn(request("sessions", {}, session), db);
  const run = (sql) => db.prepare(sql).run();
  const first = (sql) => db.prepare(sql).first();
  const tick = () => t.mock.timers.tick(30000);
  async function begin() {
    const started = await owner("mfa-start");
    assert.equal(started.status, 200);
    assert.match(started.headers.get("cache-control"), /no-store/);
    const { secret, uri, expires } = await started.json();
    assert.match(secret, /^[A-Z2-7]{32}$/);
    const url = new URL(uri);
    assert.equal(url.protocol, "otpauth:");
    assert.equal(url.hostname, "totp");
    assert.equal(url.searchParams.get("secret"), secret);
    assert.equal(expires, Date.now() + 600000);
    return secret;
  }
  async function enable() {
    const secret = await begin();
    const otp = authenticator(secret);
    const enabled = await owner("mfa-enable", { otp });
    assert.equal(enabled.status, 200);
    const { code } = await enabled.json();
    assert.match(code, /^[a-f0-9]{64}$/);
    return { secret, otp, code };
  }
  return {
    db,
    send,
    owner,
    password,
    installationKey,
    cookie,
    active,
    run,
    first,
    begin,
    enable,
    tick,
  };
}

test("TOTP matches all six SHA-1 timestamps from RFC 6238 Appendix B at six digits", async () => {
  const seed = Buffer.from("12345678901234567890");
  for (const [seconds, otp] of [
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ]) {
    assert.equal(
      await matchedStep(seed, otp, seconds * 1000),
      Math.floor(seconds / 30),
    );
  }
  const now = 1111111109000;
  assert.equal(
    await matchedStep(seed, "081804", now + 30000),
    Math.floor(now / 30000),
  );
  assert.equal(
    await matchedStep(seed, "081804", now - 30000),
    Math.floor(now / 30000),
  );
  assert.equal(await matchedStep(seed, "081804", now + 60000), null);
  for (const otp of [81804, ["081804"], "08 1804", "0818040", "081804\n", null])
    assert.equal(await matchedStep(seed, otp, now), null);
});

test("An authenticator seed requires the matching installation key and intact ciphertext", async () => {
  const k = key();
  const { secret, encrypted } = await provisionTotp(k, "owner@example.test");
  const otp = authenticator(secret);
  const time = Date.now();
  assert.ok(!encrypted.includes(secret));
  assert.notEqual(await verifyTotp(k, encrypted, otp, time), null);
  await assert.rejects(verifyTotp(key(), encrypted, otp, time));
  const mutated = Buffer.from(encrypted, "base64");
  mutated[19] ^= 1;
  await assert.rejects(verifyTotp(k, mutated.toString("base64"), otp, time));
});

test("Enrollment requires a signed-in owner, the current password and the original session within ten minutes", async (t) => {
  const { send, owner, begin, password, first, run } = await setup(t);
  assert.equal((await send("mfa-start", { password })).status, 401);
  assert.equal(
    (await owner("mfa-start", {}, { origin: "https://other.invalid" })).status,
    403,
  );
  assert.equal(
    (await owner("mfa-start", {}, { authorization: "Bearer " + random() }))
      .status,
    403,
  );
  assert.equal((await owner("mfa-start", { password: random() })).status, 401);
  assert.equal(await first("SELECT * FROM atlas_totp"), null);
  const secret = await begin(),
    otp = authenticator(secret);
  const pending = await first("SELECT * FROM atlas_totp");
  assert.ok(!JSON.stringify(pending).includes(secret));
  const summary = await (await owner("sessions")).json();
  assert.equal(summary.mfaEnabled, false);
  assert.ok(!JSON.stringify(summary).includes(pending.encrypted));
  const other = asCookie(await send("login", { password }));
  assert.equal(
    (await send("mfa-enable", { password, otp }, other)).status,
    409,
  );
  assert.equal((await owner("mfa-enable", { otp: "invalid" })).status, 401);
  await run("UPDATE atlas_totp SET expires=0");
  assert.equal((await owner("mfa-enable", { otp })).status, 409);
  assert.equal((await send("login", { password })).status, 200);
});

for (const adapter of ["SQLite", "libSQL"])
  test(
    adapter +
      " TOTP enrollment and concurrent sign-ins accept each step once, including across owner browsers",
    async (t) => {
      const { send, owner, password, active, enable, tick } = await setup(
        t,
        adapter,
      );
      const other = asCookie(await send("login", { password }));
      const { secret, otp } = await enable();
      assert.ok(await active());
      assert.equal(await active(other), false);
      assert.equal((await (await owner("sessions")).json()).mfaEnabled, true);
      const missing = await send("login", { password });
      assert.equal(missing.status, 401);
      assert.equal(missing.headers.get("set-cookie"), null);
      assert.equal((await missing.json()).mfaRequired, true);
      assert.deepEqual(
        await (await send("login", { password: random() })).json(),
        { ok: false },
      );
      assert.equal((await send("login", { password, otp })).status, 401);
      tick();
      const next = { password, otp: authenticator(secret) };
      const results = await Promise.all([
        send("login", next),
        send("login", next),
      ]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
      assert.equal(
        results.find((r) => r.status === 401).headers.get("set-cookie"),
        null,
      );
      assert.ok(await active(asCookie(results.find((r) => r.status === 200))));
      assert.equal((await owner("mfa-disable", next)).status, 401);
      assert.equal((await send("login", next)).status, 429);
    },
  );

test("A login started before MFA enrollment cannot open a new session after MFA becomes active", async (t) => {
  const { db, password, owner, installationKey, begin } = await setup(t);
  const otp = authenticator(await begin());
  const delayed = {
    ...db,
    batch: async (commands) => {
      if (commands.length === 2)
        assert.equal((await owner("mfa-enable", { otp })).status, 200);
      return db.batch(commands);
    },
  };
  const result = await auth(
    request("login", { password }),
    delayed,
    installationKey,
  );
  assert.equal(result.status, 401);
  assert.equal(result.headers.get("set-cookie"), null);
  assert.equal((await (await owner("sessions")).json()).mfaEnabled, true);
});

test("Sensitive operations require fresh authenticator codes. Disabling MFA invalidates all other owner sessions", async (t) => {
  const { send, owner, password, active, enable, tick } = await setup(t);
  const { secret } = await enable();
  for (const [path, data] of [
    ["recovery-code", {}],
    ["revoke-recovery", {}],
    ["password", { newPassword: random() }],
    ["mfa-disable", {}],
  ])
    assert.equal((await owner(path, data)).status, 401);
  assert.equal((await owner("mfa-start")).status, 409);
  t.mock.timers.tick(300001);
  const second = asCookie(
    await send("login", { password, otp: authenticator(secret) }),
  );
  tick();
  const recovery = await owner("recovery-code", { otp: authenticator(secret) });
  assert.equal(recovery.status, 200);
  tick();
  assert.equal(
    (await owner("revoke-recovery", { otp: authenticator(secret) })).status,
    200,
  );
  tick();
  assert.equal(
    (await owner("mfa-disable", { otp: authenticator(secret) })).status,
    200,
  );
  assert.equal(await active(second), false);
  assert.equal(await active(), true);
  assert.equal((await send("login", { password })).status, 200);
});

test("Password rotation preserves active MFA and invalidates the previous recovery code", async (t) => {
  const { send, owner, password, active, enable, tick } = await setup(t);
  const { secret, code } = await enable();
  const next = random();
  tick();
  assert.equal(
    (await owner("password", { otp: authenticator(secret), newPassword: next }))
      .status,
    200,
  );
  assert.equal(await active(), false);
  assert.equal(
    (await send("recover", { code, newPassword: random() })).status,
    401,
  );
  assert.equal((await send("login", { password })).status, 401);
  assert.equal((await send("login", { password: next })).status, 401);
  tick();
  assert.equal(
    (await send("login", { password: next, otp: authenticator(secret) }))
      .status,
    200,
  );
});

test("Emergency recovery clears owner MFA, pending invitations and member sessions without removing collaborator accounts", async (t) => {
  const { send, owner, first, run, active, enable } = await setup(t);
  const old = await (await owner("recovery-code")).json();
  const { code } = await enable();
  const newPassword = random();
  assert.equal(
    (await send("recover", { code: old.code, newPassword })).status,
    401,
  );
  for (const table of [
    "atlas_member_invites",
    "atlas_member_sessions",
    "atlas_member_accounts",
  ]) {
    await run("CREATE TABLE " + table + "(id INTEGER PRIMARY KEY)");
    await run("INSERT INTO " + table + " VALUES(1)");
  }
  assert.equal((await send("recover", { code, newPassword })).status, 200);
  assert.equal(await active(), false);
  for (const table of [
    "atlas_member_invites",
    "atlas_member_sessions",
    "atlas_totp",
  ])
    assert.equal(await first("SELECT * FROM " + table), null);
  assert.ok(await first("SELECT * FROM atlas_member_accounts"));
  assert.equal((await send("login", { password: newPassword })).status, 200);
});

test("Failed recovery-code storage rolls MFA enrollment and other-session revocation back together", async (t) => {
  const { owner, send, password, active, begin, run } = await setup(t);
  const other = asCookie(await send("login", { password }));
  const secret = await begin();
  const otp = authenticator(secret);
  await run(
    "CREATE TRIGGER stop_recovery BEFORE INSERT ON atlas_recovery BEGIN SELECT RAISE(ABORT,'synthetic failure'); END",
  );
  await assert.rejects(owner("mfa-enable", { otp }), /synthetic failure/);
  assert.ok(await active(other));
  assert.equal((await (await owner("sessions")).json()).mfaEnabled, false);
  await run("DROP TRIGGER stop_recovery");
  assert.equal((await owner("mfa-enable", { otp })).status, 200);
});
