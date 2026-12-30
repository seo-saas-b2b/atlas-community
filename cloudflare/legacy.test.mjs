import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { appSchema } from "./d1-bucket.mjs";
import { authSchema } from "./auth.mjs";
import { legacyProfile, legacyMedia } from "./legacy.mjs";

const env = { ATLAS_PROFILE: "legacy-v18" };
const key = () => randomBytes(32).toString("base64");

function fixture(t, changes = "") {
  const raw = new DatabaseSync(":memory:");
  t.after(() => raw.close());
  for (const sql of [...appSchema, ...authSchema]) raw.exec(sql);
  raw.exec(`
    CREATE TABLE atlas_private(
      id INTEGER PRIMARY KEY, uid TEXT NOT NULL, ownerEmail TEXT NOT NULL,
      ownerName TEXT NOT NULL, storageKey TEXT NOT NULL, version INTEGER NOT NULL,
      verified INTEGER NOT NULL
    );
    CREATE TABLE atlas_imports(name TEXT PRIMARY KEY, objectName TEXT NOT NULL);
    INSERT INTO people(id,name,email) VALUES('sample-owner','Demo','demo@example.invalid');
    INSERT INTO members VALUES('sample','sample-owner','owner');
    INSERT INTO spaces(id,name,icon,version,ref) VALUES('sample','Example','layers',42,'snap/example');
    INSERT INTO atlas_imports VALUES('atlas-src12','import/7'),('atlas-src34','import/1'),('atlas-src15','snap/example');
  `);
  const defaultKey = key();
  raw
    .prepare(
      "INSERT INTO atlas_private VALUES(1,'sample-owner','demo@example.invalid','Demo',?,3,1)",
    )
    .run(defaultKey);
  raw
    .prepare("INSERT INTO atlas_owner VALUES(1,NULL,?,?,?)")
    .run(
      key(),
      randomBytes(32).toString("hex"),
      randomBytes(32).toString("hex"),
    );
  const snapshot = Buffer.from('{"pages":[]}');
  raw
    .prepare("INSERT INTO atlas_objects VALUES('snap/example','v1',1,?,0)")
    .run(snapshot.length);
  raw
    .prepare("INSERT INTO atlas_parts VALUES('v1',0,?)")
    .run(snapshot.toString("base64"));
  if (changes) raw.exec(changes);
  raw.exec("PRAGMA query_only=ON");
  const db = {
    prepare(sql) {
      assert.match(sql, /^\s*SELECT\b/);
      const statement = raw.prepare(sql);
      return {
        first: async () => statement.get(),
        bind: (...values) => ({ first: async () => statement.get(...values) }),
      };
    },
  };
  return { db, defaultKey };
}

test("v18 requires explicit opt-in before touching D1", async () => {
  let reads = 0;
  const db = {
    prepare() {
      reads++;
      throw Error("unexpected query");
    },
  };
  for (const config of [undefined, {}, { ATLAS_PROFILE: "community" }]) {
    await assert.rejects(legacyProfile(db, config), /not enabled/);
  }
  assert.equal(reads, 0);
});

test("v18 uses the activated owner and original workspace despite later revisions or spaces", async (t) => {
  const { db, defaultKey } = fixture(
    t,
    `
    INSERT INTO spaces(id,name,icon,version,ref) VALUES('extra','Additional','layers',1,'snap/extra');
    INSERT INTO members VALUES('extra','sample-owner','owner');
  `,
  );
  const profile = await legacyProfile(db, env);
  assert.deepEqual(profile, {
    principal: {
      uid: "sample-owner",
      email: "demo@example.invalid",
      name: "Demo",
    },
    workspaceId: "sample",
    key: defaultKey,
  });
  const override = key();
  assert.deepEqual(await legacyProfile(db, { ...env, ATLAS_KEY: override }), {
    ...profile,
    key: override,
  });
  await assert.rejects(
    legacyProfile(db, { ...env, ATLAS_KEY: "invalid" }),
    /could not be verified/,
  );
});

test("v18 refuses incomplete, inactive, inconsistent and mixed installations", async (t) => {
  for (const changes of [
    "DROP TABLE atlas_private",
    "UPDATE atlas_private SET verified=0",
    "UPDATE atlas_private SET storageKey='broken'",
    "UPDATE atlas_owner SET verifier=NULL, activation='pending'",
    "UPDATE atlas_owner SET public_salt=''",
    "UPDATE atlas_owner SET verifier=''",
    "DELETE FROM atlas_owner",
    "UPDATE people SET email='other@example.invalid'",
    "UPDATE members SET role='viewer'",
    "DELETE FROM members",
    "DELETE FROM spaces",
    "UPDATE spaces SET ref='snap/missing'",
    "DELETE FROM atlas_objects",
    "UPDATE atlas_objects SET bytes=0",
    "UPDATE atlas_objects SET parts=2",
    "UPDATE atlas_parts SET part=1",
    "DELETE FROM atlas_parts",
    "DROP TABLE atlas_parts",
    "CREATE TABLE atlas_installation(id INTEGER)",
  ]) {
    const { db } = fixture(t, changes);
    await assert.rejects(
      legacyProfile(db, env),
      { message: "The existing Atlas installation could not be verified." },
      changes,
    );
  }
});

function stream(bytes) {
  return new Response(
    new ReadableStream({
      start(controller) {
        for (let i = 0; i < bytes.length; i += 3)
          controller.enqueue(bytes.subarray(i, i + 3));
        controller.close();
      },
    }),
  );
}

test("v18 streams mapped WebP files without consuming the prefix", async (t) => {
  const { db } = fixture(t);
  const bytes = Buffer.concat([
    Buffer.from("RIFF"),
    Buffer.from([8, 0, 0, 0]),
    Buffer.from("WEBPmore"),
  ]);
  const bucket = {
    get: async (name) => {
      assert.equal(name, "import/7");
      return stream(bytes);
    },
  };
  const response = await legacyMedia(db, bucket, "/media/atlas-src12");
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "image/webp");
  assert.equal(response.headers.get("content-disposition"), "inline");
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(response.headers.get("cache-control"), /no-store/);
  assert.deepEqual(Buffer.from(await response.arrayBuffer()), bytes);
});

test("v18 serves other content as sandboxed, generic attachments", async (t) => {
  const { db } = fixture(t);
  for (const body of [
    "RIFF",
    "RIFFabcdWAVE",
    "abcdabcdWEBP",
    "<html>example</html>",
  ]) {
    const bucket = { get: async () => stream(Buffer.from(body)) };
    const response = await legacyMedia(db, bucket, "/media/atlas-src34");
    assert.equal(
      response.headers.get("content-type"),
      "application/octet-stream",
    );
    assert.match(response.headers.get("content-disposition"), /^attachment;/);
    assert.match(response.headers.get("content-security-policy"), /sandbox/);
    assert.equal(
      response.headers.get("cross-origin-resource-policy"),
      "same-origin",
    );
    assert.equal(await response.text(), body);
  }
});

test("v18 serves only existing names mapped to imported media", async (t) => {
  const { db } = fixture(t);
  const requests = [];
  const bucket = {
    get: async (name) => {
      requests.push(name);
      return null;
    },
  };
  for (const path of [
    "/media/file",
    "/media/atlas-srcx",
    "/media/atlas-src12/more",
  ]) {
    assert.equal(await legacyMedia(db, bucket, path), null);
  }
  for (const path of [
    "/media/atlas-src15",
    "/media/atlas-src404",
    "/media/atlas-src34",
  ]) {
    assert.equal((await legacyMedia(db, bucket, path)).status, 404);
  }
  assert.deepEqual(requests, ["import/1"]);
});
