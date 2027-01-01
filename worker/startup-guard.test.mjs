import test from "node:test";
import assert from "node:assert/strict";
import { openSQLite } from "../scripts/sqlite.mjs";
import { setupD1, d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { setupAuth } from "../cloudflare/auth.mjs";
import { setupMembers } from "../cloudflare/members.mjs";
import { atlas } from "./atlas.mjs";

const owner = { uid: "owner", name: "Owner", email: "owner@example.invalid" };
const member = {
  uid: "member",
  name: "Editor",
  email: "editor@example.invalid",
};
const ownerHash = "a".repeat(64);
const memberHash = "b".repeat(64);
const original = "Synthetic private contents";
const change = {
  version: 1,
  accessVersion: 0,
  data: { pages: [{ id: "page", title: "Revised title" }] },
};

async function fixture(t) {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupD1(db);
  await setupAuth(db);
  await setupMembers(db);
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  const bucket = d1Bucket(db);
  const expiry = Date.now() + 3600000;
  await db.batch([
    sql(
      "INSERT INTO atlas_sessions(hash,expires) VALUES(?,?)",
      ownerHash,
      expiry,
    ),
    sql(
      "INSERT INTO atlas_member_sessions(hash,uid,expires) VALUES(?,?,?)",
      memberHash,
      member.uid,
      expiry,
    ),
  ]);

  async function send(path, { user = owner, body = {}, env = {} } = {}) {
    const upload = typeof body === "string";
    const get = path.startsWith("/media/");
    const request = new Request("https://atlas.test" + path, {
      method: get ? "GET" : "POST",
      headers: upload
        ? {
            "Content-Type": "text/plain",
            "Content-Length": String(Buffer.byteLength(body)),
            "X-Atlas-Upload": "1",
          }
        : { "Content-Type": "application/json" },
      body: get ? undefined : upload ? body : JSON.stringify(body),
    });
    return atlas(request, {
      DB: db,
      BUCKET: bucket,
      principal: user,
      isMember: user === member,
      browserSession: user === member ? memberHash : ownerHash,
      ...env,
    });
  }

  // Revoke only after the actual D1 object operation succeeds. A test must
  // reach this point to count as an in-flight conflict.
  function intercept(method, prefix, statement) {
    let calls = 0;
    t.after(() => assert.equal(calls, 1, method + " " + prefix));
    return {
      ...bucket,
      async [method](key, ...args) {
        const value = await bucket[method](key, ...args);
        if (key.startsWith(prefix)) {
          const result = await statement.run();
          assert.equal(result.meta.changes, 1);
          calls++;
        }
        return value;
      },
    };
  }
  return { db, sql, send, intercept };
}

async function workspace(t) {
  const f = await fixture(t);
  const { sql, db } = f;
  await db.batch([
    sql(
      "INSERT INTO spaces(id,name,icon,version,ref) VALUES('space','Workspace','layers',1,'snap/first')",
    ),
    sql(
      "INSERT INTO members VALUES('space','owner','owner'),('space','member','editor')",
    ),
    ...[owner, member].map(({ uid, name, email }) =>
      sql("INSERT INTO people(id,name,email) VALUES(?,?,?)", uid, name, email),
    ),
  ]);
  await d1Bucket(db).put(
    "snap/first",
    JSON.stringify({ pages: [{ id: "page", title: original }] }),
  );
  const api = (action, user, body = {}, BUCKET) =>
    f.send("/api/" + action, {
      user,
      body: { id: "space", ...body },
      env: BUCKET ? { BUCKET } : {},
    });
  const upload = (BUCKET) =>
    f.send("/api/upload?id=space&pid=page&name=example.txt", {
      user: member,
      body: original,
      env: BUCKET ? { BUCKET } : {},
    });
  const revoke = (user) =>
    user === member
      ? sql("DELETE FROM atlas_member_sessions WHERE hash=?", memberHash)
      : sql("DELETE FROM atlas_sessions WHERE hash=?", ownerHash);
  return { ...f, api, upload, revoke };
}

async function denied(response, status = 409) {
  const text = await response.text();
  assert.ok(!text.includes(original), "private content in rejected response");
  assert.equal(response.status, status);
}

test("A stable profile opens with one query, no writes, and workspace membership order intact", async (t) => {
  const { db, sql, send } = await workspace(t);
  await db.batch([
    sql(
      "UPDATE people SET language='es',gemini='stored-value' WHERE id='owner'",
    ),
    sql(
      "INSERT INTO spaces(id,name,icon,version,ref) VALUES('another','Another','star',1,'snap/second')",
    ),
    sql("INSERT INTO members VALUES('another','owner','viewer')"),
  ]);
  const changes = () => sql("SELECT total_changes() AS n").first("n");
  const baseline = await changes();
  for (const localOnly of [false, true]) {
    let count = 0;
    const DB = {
      ...db,
      prepare(sql) {
        count++;
        return db.prepare(sql);
      },
    };
    const response = await send("/api/me", { env: { DB, localOnly } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(count, 1);
    assert.equal(await changes(), baseline);
    assert.equal(result.language, "es");
    assert.equal(result.gemini, !localOnly);
    assert.equal(result.storedGemini, localOnly ? true : undefined);
    assert.equal(result.localOnly, localOnly ? true : undefined);
    assert.ok(!JSON.stringify(result).includes("stored-value"));
    assert.deepEqual(result.workspaces, [
      { id: "space", name: "Workspace", icon: "layers", role: "owner" },
      { id: "another", name: "Another", icon: "star", role: "viewer" },
    ]);
  }
});

test("First sign-in with no workspaces creates only the owner profile and preserves language on rename", async (t) => {
  const { sql, send } = await fixture(t);
  for (const user of [member, owner]) {
    const response = await send("/api/me", { user, env: { localOnly: true } });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.deepEqual(result.workspaces, []);
    assert.equal(result.language, "en");
    assert.equal(result.gemini, false);
    assert.equal(result.storedGemini, false);
  }
  assert.deepEqual((await sql("SELECT id FROM people").all()).results, [
    { id: "owner" },
  ]);
  await sql("UPDATE people SET language='fr' WHERE id='owner'").run();
  const renamed = await send("/api/me", {
    user: { ...owner, name: "Renamed" },
  });
  assert.equal((await renamed.json()).language, "fr");
  assert.equal(
    await sql("SELECT name FROM people WHERE id='owner'").first("name"),
    "Renamed",
  );
});

for (const [label, query] of [
  ["membership removal", "DELETE FROM members WHERE uid='member'"],
  ["role change", "UPDATE members SET role='viewer' WHERE uid='member'"],
  [
    "session revocation",
    "DELETE FROM atlas_member_sessions WHERE uid='member'",
  ],
]) {
  test("Load refuses stale content after " + label, async (t) => {
    const { api, intercept, sql } = await workspace(t);
    const valid = await api("load", member);
    assert.equal((await valid.json()).data.pages[0].title, original);
    await denied(
      await api("load", member, {}, intercept("get", "snap/", sql(query))),
    );
  });
}

for (const user of [member, owner]) {
  test(
    "Revoking the " +
      user.uid +
      " session during save discards staged revisions and snapshot",
    async (t) => {
      const { api, intercept, sql, revoke } = await workspace(t);
      await denied(
        await api(
          "save",
          user,
          change,
          intercept("put", "snap/", revoke(user)),
        ),
      );
      assert.deepEqual(await sql("SELECT ref, version FROM spaces").first(), {
        ref: "snap/first",
        version: 1,
      });
      assert.deepEqual(
        (await sql("SELECT name FROM atlas_objects").all()).results,
        [{ name: "snap/first" }],
      );
      assert.equal(
        await sql("SELECT count(*) AS n FROM atlas_parts").first("n"),
        1,
      );
    },
  );
}

test("A revoked upload leaves no file, metadata or orphaned chunks", async (t) => {
  const { upload, intercept, sql, revoke } = await workspace(t);
  await denied(await upload(intercept("put", "media/", revoke(member))));
  assert.equal(await sql("SELECT count(*) AS n FROM uploads").first("n"), 0);
  assert.equal(
    await sql(
      "SELECT count(*) AS n FROM atlas_objects WHERE name LIKE 'media/%'",
    ).first("n"),
    0,
  );
  assert.equal(
    await sql("SELECT count(*) AS n FROM atlas_parts").first("n"),
    1,
  );
});

test("Media becomes unavailable if the reader signs out while the object loads", async (t) => {
  const { upload, send, intercept, revoke } = await workspace(t);
  const uploaded = await upload();
  assert.equal(uploaded.status, 200);
  const { url } = await uploaded.json();
  assert.equal(await (await send(url, { user: member })).text(), original);
  await denied(
    await send(url, {
      user: member,
      env: { BUCKET: intercept("get", "media/", revoke(member)) },
    }),
    404,
  );
});

test("A revision preview cannot return old content after owner sign-out", async (t) => {
  const { api, intercept, revoke } = await workspace(t);
  assert.equal((await api("save", owner, change)).status, 200);
  const body = { pageId: "page", version: 1 };
  const valid = await api("history", owner, body);
  assert.equal((await valid.json()).previous.title, original);
  await denied(
    await api(
      "history",
      owner,
      body,
      intercept("get", "revisions/", revoke(owner)),
    ),
  );
});
