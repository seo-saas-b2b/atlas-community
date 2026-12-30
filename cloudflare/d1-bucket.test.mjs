import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { atlas } from "../worker/atlas.mjs";
import { d1Bucket, setupD1 } from "./d1-bucket.mjs";

function sqlite(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  function binding() {
    return {
      prepare(query) {
        const statement = (args = []) => ({
          bind: (...values) => statement(values),
          first: async () => db.prepare(query).get(...args) || null,
          all: async () => ({ results: db.prepare(query).all(...args) }),
          run: async () => ({ meta: db.prepare(query).run(...args) }),
          execute: () => ({ results: db.prepare(query).all(...args) }),
        });
        return statement();
      },
      async batch(statements) {
        db.exec("BEGIN");
        try {
          const result = statements.map((s) => s.execute());
          db.exec("COMMIT");
          return result;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    };
  }
  return { db, binding };
}
const directory = new URL("../scripts/fixtures/", import.meta.url);
const migrations = readdirSync(directory)
  .filter((name) => name.endsWith(".sql"))
  .sort()
  .map((name) => readFileSync(new URL(name, directory), "utf8"));

test("D1 bootstraps empty and partially migrated databases with identical Drizzle columns and preserves existing rows", async (t) => {
  const { db: reference } = sqlite(t);
  for (const sql of migrations) reference.exec(sql);
  for (let i = 0; i <= migrations.length; i++) {
    const { db, binding } = sqlite(t);
    for (const sql of migrations.slice(0, i)) db.exec(sql);
    if (i)
      db.exec(
        "INSERT INTO spaces(id,name,icon,version,ref) VALUES('t','Test','page',17,'test')",
      );
    await setupD1(binding());
    await setupD1(binding());
    for (const { name } of reference
      .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
      .all()) {
      const fields = "PRAGMA table_info(" + name + ")";
      assert.deepEqual(
        db.prepare(fields).all(),
        reference.prepare(fields).all(),
      );
    }
    if (i) {
      const space = db.prepare("SELECT * FROM spaces WHERE id='t'").get();
      assert.equal(space.version, 17);
      assert.equal(space.acl, "{}");
      assert.equal(space.accessVersion, 0);
    }
  }
});

test("Supports binary streams, slices, empty files, compression, overwrites and deletion", async (t) => {
  const { db, binding } = sqlite(t);
  const d1 = binding();
  await setupD1(d1);
  const store = d1Bucket(d1),
    key = "test/'?x";
  assert.equal(await store.get(key), null);
  const fixture = randomBytes(3400101).subarray(1, 3400100);
  await store.put(key, new Blob([fixture]).stream());
  assert.equal(
    db.prepare("SELECT MAX(length(payload)) n FROM atlas_parts").get().n,
    1000000,
  );
  const old = await store.get(key);
  const doc = { text: "東京 and Málaga. ".repeat(500000) };
  await store.put(key, JSON.stringify(doc));
  assert.deepEqual(Buffer.from(await old.arrayBuffer()), fixture);
  assert.deepEqual(await (await store.get(key)).json(), doc);
  assert.equal(db.prepare("SELECT count(*) n FROM atlas_parts").get().n, 1);
  await store.put(key, new Uint8Array());
  assert.equal((await (await store.get(key)).arrayBuffer()).byteLength, 0);
  await store.delete(key);
  await store.delete(key);
  assert.equal(await store.get(key), null);
  assert.equal(db.prepare("SELECT count(*) n FROM atlas_parts").get().n, 0);
});

test("Partial writes never replace a good object. Incomplete chunks fail closed.", async (t) => {
  const { db, binding } = sqlite(t);
  const d1 = binding();
  await setupD1(d1);
  const store = d1Bucket(d1);
  await store.put("k", "prior");
  db.exec(
    "CREATE TRIGGER broken BEFORE INSERT ON atlas_parts WHEN NEW.part=3 BEGIN SELECT RAISE(ABORT,'Disk full'); END",
  );
  await assert.rejects(
    () => store.put("k", new Uint8Array(3000001)),
    /Disk full/,
  );
  assert.equal(await (await store.get("k")).text(), "prior");
  assert.equal(db.prepare("SELECT count(*) n FROM atlas_parts").get().n, 1);
  db.exec("DELETE FROM atlas_parts");
  await assert.rejects(() => store.get("k"), /Incomplete/);
});

test("Media boundary accepts 25 MB and rejects oversized transfers without publishing", async (t) => {
  const { db, binding } = sqlite(t);
  const d1 = binding();
  await setupD1(d1);
  const store = d1Bucket(d1);
  const data = new Uint8Array(25000001);
  data[24999999] = 3;
  await store.put("upload", data.subarray(0, 25000000));
  const read = new Uint8Array(await (await store.get("upload")).arrayBuffer());
  assert.equal(read.length, 25000000);
  assert.equal(read[24999999], 3);
  await store.delete("upload");
  await assert.rejects(() => store.put("excess", data), /too large/);
  assert.equal(await store.get("excess"), null);
  assert.equal(db.prepare("SELECT count(*) n FROM atlas_parts").get().n, 0);
});

test("The real Atlas handler creates, saves, reads history and gates private uploads on D1", async (t) => {
  const { binding } = sqlite(t);
  const DB = binding();
  await setupD1(DB);
  const env = { DB, BUCKET: d1Bucket(DB) };
  async function send(actor, path, data, headers = {}) {
    const req = new Request("https://atlas.test/" + path, {
      ...(data === undefined
        ? {}
        : {
            method: "POST",
            body: typeof data === "string" ? data : JSON.stringify(data),
          }),
      headers: {
        "content-type": "application/json",
        ...headers,
      },
    });
    return atlas(req, {
      ...env,
      principal: actor
        ? { uid: actor, name: actor, email: actor + "@test.invalid" }
        : undefined,
    });
  }
  async function api(action, args = {}) {
    const response = await send("tester", "api/" + action, args);
    const json = await response.json();
    assert.equal(response.status, 200, JSON.stringify(json).slice(0, 180));
    return json;
  }
  await api("me");
  const { id } = await api("create", {
    name: "Demo",
    icon: "page",
    data: { pages: [{ id: "p", title: "First", html: "<p>First</p>" }] },
  });
  const state = await api("load", { id });
  state.data.pages[0].title = "Second";
  await api("save", { id, version: state.version, data: state.data });
  assert.equal((await api("load", { id })).data.pages[0].title, "Second");
  const history = await api("history", { id, pageId: "p" });
  assert.equal(history.entries.length, 1);
  const previous = await api("history", {
    id,
    pageId: "p",
    version: history.entries[0].version,
  });
  assert.equal(previous.previous.title, "First");
  const uploaded = await send(
    "tester",
    "api/upload?id=" + id + "&pid=p&name=test.txt",
    "hello",
    {
      "content-type": "text/plain",
      "X-Atlas-Upload": "1",
      "content-length": "5",
    },
  );
  assert.equal(uploaded.status, 200);
  const file = await uploaded.json();
  assert.equal((await send("other", "media/" + file.id)).status, 404);
  assert.equal(
    await (await send("tester", "media/" + file.id)).text(),
    "hello",
  );
});

test("putRaw stores the original gzip bytes and resolves a snapshot in one read", async (t) => {
  const { gzipSync } = await import("node:zlib");
  const { db, binding } = sqlite(t);
  const d1 = binding();
  await setupD1(d1);
  let queries = 0;
  const counted = {
    prepare(sql) {
      const stmt = d1.prepare(sql);
      return {
        bind(...args) {
          const bound = stmt.bind(...args);
          return {
            ...bound,
            all() {
              queries++;
              return bound.all();
            },
            first() {
              queries++;
              return bound.first();
            },
          };
        },
      };
    },
    batch(statements) {
      queries++;
      return d1.batch(statements);
    },
  };
  const bucket = d1Bucket(counted);
  const testData = { text: "abcë".repeat(220000) };
  const compressed = gzipSync(JSON.stringify(testData));
  await bucket.putRaw("snapshot", compressed, true);
  assert.equal(queries, 1);
  assert.equal(
    db.prepare("SELECT payload FROM atlas_parts").get().payload,
    compressed.toString("base64"),
  );
  assert.deepEqual(await (await bucket.get("snapshot")).json(), testData);
  assert.equal(queries, 2);
  const upload = randomBytes(2300000);
  await bucket.putRaw("upload", upload, 0);
  assert.deepEqual(
    Buffer.from(await (await bucket.get("upload")).arrayBuffer()),
    upload,
  );
  await assert.rejects(
    bucket.putRaw("snapshot", "string", false),
    /Expected bytes/,
  );
  await assert.rejects(
    bucket.putRaw("snapshot", new Uint8Array(0), true),
    /gzip archive/,
  );
  await assert.rejects(
    bucket.putRaw("snapshot", compressed, "false"),
    /gzip flag/,
  );
  assert.deepEqual(await (await bucket.get("snapshot")).json(), testData);
});
