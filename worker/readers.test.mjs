import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { atlas } from "./atlas.mjs";
import { setupD1 } from "../cloudflare/d1-bucket.mjs";

const now = 1_800_000_000_000;
const workspace = "synthetic",
  other = "other";
const home = { pageId: "home" };
const card = { pageId: "db", rowId: "card" };
const visit = { pageId: "db" };
const restricted = (...grants) => ({ mode: "restricted", grants });
const grant = (id, role = "viewer", type = "user") => ({ id, role, type });
async function fixture(t) {
  t.mock.timers.enable({ apis: ["Date"], now });
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  sqlite.exec("PRAGMA foreign_keys=ON");
  const DB = {
    prepare(sql) {
      function prepared(...args) {
        const get = () => sqlite.prepare(sql);
        return {
          bind: prepared,
          first: async () => get().get(...args) ?? null,
          all: async () => ({ results: get().all(...args) }),
          run: async () => ({ meta: get().run(...args) }),
          execute: () => ({ results: get().all(...args) }),
        };
      }
      return prepared();
    },
    async batch(batch) {
      sqlite.exec("BEGIN");
      try {
        const x = batch.map((s) => s.execute());
        sqlite.exec("COMMIT");
        return x;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
  await setupD1(DB);
  const scope = {
    pages: [
      { id: "home", title: "Home" },
      {
        id: "db",
        title: "Tasks",
        parent: "home",
        db: {
          rows: [
            { id: "card", title: "A" },
            { id: "archived", title: "B", atlasArchived: true },
            { id: "trashed", title: "C", deleted: true },
          ],
        },
      },
      { id: "trash", title: "Hidden", deleted: true },
    ],
  };
  const users = {
    one: "owner",
    two: "admin",
    three: "viewer",
    four: "editor",
    five: "guest",
  };
  const run = (sql, ...args) => sqlite.prepare(sql).run(...args);
  for (const uid in users) {
    const email = uid + "@test.invalid";
    run(
      "INSERT INTO people(id,name,email) VALUES(?,?,?)",
      uid,
      uid === "four" ? email : "Test " + uid,
      email,
    );
  }
  for (const wid of [workspace, other]) {
    run(
      "INSERT INTO spaces(id,name,icon,version,ref) VALUES(?, 'Synthetic','page',7,'snapshot')",
      wid,
    );
    for (const [uid, role] of Object.entries(users))
      run("INSERT INTO members VALUES(?,?,?)", wid, uid, role);
  }
  const policy = (acl) =>
    run(
      "UPDATE spaces SET acl=?,accessVersion=accessVersion+1 WHERE id=?",
      JSON.stringify(acl),
      workspace,
    );
  let race = null;
  const env = {
    DB,
    BUCKET: {
      get: async () => {
        if (race) {
          race();
          race = null;
        }
        return Response.json(scope);
      },
    },
  };
  const call = async (uid, action, b = {}, expected = 200) => {
    const req = new Request("https://atlas.test/api/" + action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(uid ? {} : { Authorization: "Bearer fictitious" }),
      },
      body: JSON.stringify({ id: workspace, ...b }),
    });
    const result = await atlas(req, {
      ...env,
      principal: uid
        ? { uid: uid, name: uid, email: uid + "@test.invalid" }
        : undefined,
    });
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    const value = await result.json();
    assert.equal(
      result.status,
      expected,
      action + " " + JSON.stringify(value).slice(0, 200),
    );
    return value;
  };
  return { call, run, policy, raceOnRead: (fn) => (race = fn) };
}
test("Document and record visits are separate, server timed and de-duplicated for a 30 minute session", async (t) => {
  const { call } = await fixture(t);
  const first = await call("one", "seen", {
    ...card,
    uid: "two",
    count: 320,
    last: 0,
    now: 0,
  });
  assert.deepEqual(first, {
    readers: [{ id: "one", name: "Test one", first: now, last: now, count: 1 }],
    views: 1,
    total: 1,
    canList: true,
    tracking: true,
    nextOffset: null,
    now,
  });
  t.mock.timers.tick(1_799_999);
  const second = await call("one", "seen", card);
  assert.equal(second.views, 1);
  assert.equal(second.readers[0].last, now + 1_799_999);
  t.mock.timers.tick(1_800_000);
  const third = await call("one", "seen", card);
  assert.deepEqual(third.readers, [
    {
      id: "one",
      name: "Test one",
      first: now,
      last: now + 3_599_999,
      count: 2,
    },
  ]);
  t.mock.timers.tick(300_000);
  assert.equal((await call("one", "readers", card)).readers[0].last, third.now);
  for (const body of [
    home,
    visit,
    { ...card, id: other },
    { ...card, rowId: "archived" },
  ])
    assert.equal((await call("one", "readers", body)).total, 0);
  assert.equal((await call("one", "version")).version, 7);
  assert.equal((await call("one", "version")).accessVersion, 0);
});
test("Only full-access readers see other identities, ordered and counted after permission filtering", async (t) => {
  const { call, policy, run } = await fixture(t);
  const team = { id: "testTeam", members: [{ userId: "five" }] };
  policy({
    teams: [team],
    pages: {
      home: restricted(
        grant("five", "full"),
        grant("three"),
        grant("four", "editor"),
      ),
    },
  });
  for (const uid of ["one", "four", "three", "five"]) {
    t.mock.timers.tick(5);
    await call(uid, "seen", card);
  }
  const own = await call("three", "readers", card);
  assert.equal(own.canList, false);
  assert.equal(own.total, 1);
  assert.equal(own.views, 1);
  assert.deepEqual(
    own.readers.map((x) => x.id),
    ["three"],
  );
  const manager = await call("five", "readers", { ...card, limit: 2 });
  assert.equal(manager.total, 4);
  assert.equal(manager.nextOffset, 2);
  assert.deepEqual(
    manager.readers.map((x) => x.id),
    ["five", "three"],
  );
  const page2 = await call("two", "readers", { ...card, offset: 2, limit: 2 });
  assert.equal(page2.nextOffset, null);
  assert.deepEqual(
    page2.readers.map((x) => x.id),
    ["four", "one"],
  );
  assert(!JSON.stringify(page2).includes("@"));
  assert.equal(page2.readers[0].name, "");
  policy({
    teams: [team],
    pages: { home: restricted(grant("testTeam", "full", "team")) },
  });
  const allowed = await call("five", "readers", card);
  assert.equal(allowed.total, 2);
  assert.equal(allowed.views, 2);
  assert.deepEqual(
    allowed.readers.map((x) => x.id),
    ["five", "one"],
  );
  await call("four", "readers", card, 404);
  await call("three", "seen", card, 404);
  run("DELETE FROM members WHERE wid=? AND uid='five'", workspace);
  assert.equal((await call("one", "readers", card)).total, 1);
  run("INSERT INTO members VALUES(?,'five','guest')", workspace);
  assert.equal((await call("one", "readers", card)).total, 1);
});
test("Anonymous, inaccessible, invalid or removed targets cannot be tracked", async (t) => {
  const { call } = await fixture(t);
  for (const action of ["readers", "seen", "readerPrivacy"]) {
    await call(null, action, card, 401);
    await call("unknown", action, card, 404);
    await call("one", action, { id: {} }, 400);
  }
  for (const action of ["readers", "seen"]) {
    await call("five", action, card, 404);
    for (const body of [
      { pageId: "trash" },
      { pageId: "missing" },
      { ...card, rowId: "trashed" },
      { ...home, rowId: "card" },
    ])
      await call("one", action, body, 404);
    for (const b of [
      { pageId: null },
      { pageId: [] },
      { ...card, rowId: {} },
      { ...card, offset: -1 },
      { ...card, limit: 0 },
      { ...card, limit: 1000 },
    ])
      await call("one", action, b, 400);
  }
  assert.equal((await call("one", "readers", card)).total, 0);
});
test("Workspace opt-out erases just the caller's visits and applies until explicitly resumed", async (t) => {
  const { call } = await fixture(t);
  for (const uid of ["one", "three"])
    for (const item of [card, home, { ...card, id: other }])
      await call(uid, "seen", item);
  await call("three", "readerPrivacy", { tracking: "false" }, 400);
  assert.deepEqual(await call("three", "readerPrivacy"), { tracking: true });
  assert.deepEqual(
    await call("three", "readerPrivacy", { tracking: false, uid: "one" }),
    { tracking: false },
  );
  assert.equal((await call("three", "seen", home)).tracking, false);
  for (const b of [home, card]) {
    const current = await call("one", "readers", b);
    assert.deepEqual(
      current.readers.map((r) => r.id),
      ["one"],
    );
  }
  assert.equal((await call("one", "readers", { ...card, id: other })).total, 2);
  await call("three", "readerPrivacy", { tracking: true });
  t.mock.timers.tick(5);
  assert.equal((await call("three", "seen", card)).readers[0].first, now + 5);
  assert.equal((await call("one", "readers", home)).total, 1);
});
test("An ACL or snapshot change during a request refuses stale disclosures and writes", async (t) => {
  const { call, policy, raceOnRead, run } = await fixture(t);
  raceOnRead(() => policy({ pages: { home: restricted() } }));
  await call("three", "seen", home, 409);
  policy({});
  assert.equal((await call("one", "readers", home)).total, 0);
  raceOnRead(() => run("UPDATE spaces SET version=8 WHERE id=?", workspace));
  await call("one", "readers", home, 409);
});
