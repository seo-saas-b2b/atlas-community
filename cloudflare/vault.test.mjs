import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { openSQLite } from "../scripts/sqlite.mjs";
import { setupAuth, digest } from "./auth.mjs";
import { setupMembers } from "./members.mjs";
import { vault } from "./vault.mjs";

const origin = "https://vault.example.test";
const opaque = (bytes) => randomBytes(bytes).toString("base64");
// Unit tests treat bytes as opaque. The integration checks use the actual
// browser encryption and decryption routines against the bundled Worker.
const envelope = (revision = 1) => ({
  revision,
  salt: opaque(16),
  iv: opaque(12),
  payload: opaque(96),
});

async function setup(t) {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupAuth(db);
  await setupMembers(db);
  async function account(uid, member) {
    const token = randomBytes(32).toString("hex");
    const hash = await digest(token);
    const expires = Date.now() + 60000;
    const table = member ? "atlas_member_sessions" : "atlas_sessions";
    if (member)
      await db
        .prepare(
          "INSERT INTO atlas_member_sessions(hash, uid, expires) VALUES(?,?,?)",
        )
        .bind(hash, uid, expires)
        .run();
    else
      await db
        .prepare("INSERT INTO atlas_sessions(hash, expires) VALUES(?,?)")
        .bind(hash, expires)
        .run();
    function send(body, { headers = {}, query = "", method = "POST" } = {}) {
      const request = new Request(origin + "/api/vault" + query, {
        method,
        headers: {
          origin,
          cookie: "__Host-atlas=" + token,
          "Content-Type": "application/json",
          ...headers,
        },
        body:
          method === "GET"
            ? undefined
            : typeof body === "string"
              ? body
              : JSON.stringify(body),
      });
      return vault(request, db, uid, member);
    }
    const read = () => send({ account: uid });
    const save = (record) => send({ account: uid, record });
    const expire = () =>
      db
        .prepare("UPDATE " + table + " SET expires=0 WHERE hash=?")
        .bind(hash)
        .run();
    const revoke = () =>
      db
        .prepare("DELETE FROM " + table + " WHERE hash=?")
        .bind(hash)
        .run();
    return { uid, send, read, save, expire, revoke };
  }
  return { db, account };
}

test("Personal vaults are isolated by authenticated account, including two collaborators", async (t) => {
  const { db, account } = await setup(t);
  const clients = [
    await account("owner", false),
    await account("member-a", true),
    await account("member-b", true),
  ];
  const records = new Map();
  for (const client of clients) {
    assert.deepEqual(await (await client.read()).json(), { record: null });
    const record = envelope();
    assert.deepEqual(await (await client.save(record)).json(), { revision: 1 });
    records.set(client.uid, record);
  }
  for (const client of clients) {
    for (const other of clients.filter((x) => x !== client)) {
      assert.equal((await client.send({ account: other.uid })).status, 403);
      assert.equal(
        (await client.send({ account: other.uid, record: envelope(2) })).status,
        403,
      );
    }
    assert.deepEqual(await (await client.read()).json(), {
      record: records.get(client.uid),
    });
  }
  assert.equal(
    await db
      .prepare("SELECT count(*) AS total FROM atlas_vaults")
      .first("total"),
    3,
  );
});

test("Vault creation and subsequent revisions use atomic conflict guards", async (t) => {
  const { account } = await setup(t);
  const a = await account("owner", false);
  const b = await account("owner", false);
  assert.equal((await a.save(envelope(2))).status, 409);
  for (const revision of [1, 2, 3]) {
    const records = [envelope(revision), envelope(revision)];
    const results = await Promise.all([a.save(records[0]), b.save(records[1])]);
    assert.deepEqual(results.map((x) => x.status).sort(), [200, 409]);
    const winner = records[results.findIndex((r) => r.status === 200)];
    assert.equal((await b.save(envelope(revision + 2))).status, 409);
    assert.equal((await a.save(envelope(revision))).status, 409);
    assert.deepEqual(await (await b.read()).json(), { record: winner });
  }
});

test("Vault storage rechecks owner and member sessions inside read and write statements", async (t) => {
  const { account } = await setup(t);
  for (const member of [false, true]) {
    const uid = member ? "member" : "owner";
    const expired = await account(uid, member);
    const live = await account(uid, member);
    await expired.expire();
    assert.equal((await expired.read()).status, 401);
    assert.equal((await expired.save(envelope())).status, 409);
    const record = envelope();
    assert.equal((await live.save(record)).status, 200);
    await live.revoke();
    assert.equal((await live.read()).status, 401);
    assert.equal((await live.save(envelope(2))).status, 409);
    const fresh = await account(uid, member);
    assert.deepEqual(await (await fresh.read()).json(), { record });
  }
});

test("Vault accepts only same-origin JSON browser requests bound to the current account", async (t) => {
  const { db, account } = await setup(t);
  const { send, uid } = await account("owner", false);
  const body = { account: uid, record: envelope() };
  for (const options of [
    { method: "GET" },
    { query: "?account=owner" },
    { headers: { origin: "https://other.invalid" } },
    { headers: { authorization: "Bearer fictional" } },
    { headers: { "content-type": "text/plain" } },
  ])
    assert.equal((await send(body, options)).status, 403);
  assert.equal((await send(body, { headers: { cookie: "" } })).status, 401);
  assert.equal((await send({ record: envelope() })).status, 403);
  assert.equal(
    (await send({ account: uid, phrase: "fictional input" })).status,
    400,
  );
  assert.equal((await send({ ...body, notes: [] })).status, 400);
  assert.equal((await send("{")).status, 400);
  assert.equal(
    await db
      .prepare("SELECT name FROM sqlite_master WHERE name='atlas_vaults'")
      .first(),
    null,
  );
});

test("Vault bounds request bytes and ciphertext independently, including base64 padding", async (t) => {
  const { account } = await setup(t);
  const owner = await account("owner", false);
  const maxBytes = 1024 * 1024 + 16;
  const valid = envelope();
  for (const partial of [
    { revision: 0 },
    { revision: -1 },
    { revision: "1" },
    { revision: 1.5 },
    { revision: Number.MAX_SAFE_INTEGER + 1 },
    { salt: opaque(15) },
    { iv: opaque(13) },
    { payload: "invalid??" },
    { payload: opaque(17) },
    { salt: "A".repeat(21) + "B==" },
    { payload: opaque(maxBytes + 1) },
    { payload: opaque(maxBytes + 3) },
    { title: "fictional plaintext" },
  ])
    assert.equal(
      (await owner.save({ ...valid, ...partial })).status,
      400,
      Object.keys(partial).join(),
    );
  assert.equal(
    (
      await owner.send(
        { account: owner.uid },
        { headers: { "content-length": "1400001" } },
      )
    ).status,
    413,
  );
  assert.equal((await owner.send(" ".repeat(1400001))).status, 413);
  const record = { ...valid, payload: opaque(maxBytes) };
  assert.equal((await owner.save(record)).status, 200);
  const result = await (await owner.read()).json();
  assert.ok(result.record.payload === record.payload);
});

test("Malformed stored records fail closed without echoing their contents", async (t) => {
  const { db, account } = await setup(t);
  const owner = await account("owner", false);
  await owner.save(envelope());
  await db
    .prepare("UPDATE atlas_vaults SET payload=? WHERE uid=?")
    .bind("fictional invalid record", owner.uid)
    .run();
  const response = await owner.read();
  assert.equal(response.status, 503);
  assert.doesNotMatch(await response.text(), /fictional invalid record/);
});
