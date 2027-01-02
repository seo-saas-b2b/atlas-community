import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { appSchema } from "../cloudflare/d1-bucket.mjs";
import { gzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { bootstrap } from "../cloudflare/bootstrap.mjs";
import { d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { openSQLite } from "./sqlite.mjs";

const cli = new URL("./d1-restore-check.mjs", import.meta.url).pathname;
test("A bootstrapped installation retains database rows and referenced history", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-d1-real-schema-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "restored.sqlite");
  const db = openSQLite(path);
  try {
    await bootstrap(db, {
      ATLAS_KEY: randomBytes(32).toString("base64"),
      ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
    });
    const bucket = d1Bucket(db);
    const key = "revisions/workspace/fictional";
    await bucket.put(key, JSON.stringify([{ title: "Earlier title" }]));
    const snapshot = await db
      .prepare("SELECT ref FROM spaces WHERE id='workspace'")
      .first("ref");
    await bucket.put(
      snapshot,
      JSON.stringify({
        pages: [
          {
            id: "page",
            title: "Projects",
            db: { rows: [{ id: "task", title: "Example" }] },
          },
        ],
        __atlasRevisions: [{ key, items: [] }],
      }),
    );
  } finally {
    db.close();
  }
  const good = run(path);
  assert.equal(good.status, 0, good.stderr + good.stdout);
  const { current } = JSON.parse(good.stdout);
  assert.deepEqual(
    [current.pages, current.records, current.revision_objects],
    [1, 1, 1],
  );
  const copy = new DatabaseSync(path);
  copy.exec("DELETE FROM atlas_objects WHERE name LIKE 'revisions/%'");
  copy.close();
  const bad = run(path);
  assert.equal(bad.status, 1);
  assert.equal(JSON.parse(bad.stdout).current.missing_revisions, 1);
});
function fixture(path) {
  const db = new DatabaseSync(path);
  // Restore a fictional SQL export into a disposable database for this test only.
  const exportStatements = [...appSchema];
  const put = (name, value, gzip = false) => {
    let body = Buffer.from(value);
    if (gzip) body = gzipSync(body);
    exportStatements.push(
      `INSERT INTO atlas_objects VALUES('${name}','${name}',1,${body.length},${Number(gzip)})`,
    );
    exportStatements.push(
      `INSERT INTO atlas_parts VALUES('${name}',0,'${body.toString("base64")}')`,
    );
  };
  put(
    "snap/private-snapshot",
    JSON.stringify({ pages: [{ id: "secret-page", title: "Private title" }] }),
    true,
  );
  put("media/secret-media", "fictional bytes");
  const acl = JSON.stringify({
    pages: {
      "secret-page": {
        mode: "restricted",
        grants: [{ type: "user", id: "secret-person", role: "viewer" }],
      },
    },
    teams: [],
  });
  exportStatements.push(
    `INSERT INTO spaces VALUES('secret-workspace','private name','icon',1,'snap/private-snapshot','${acl}',0)`,
  );
  exportStatements.push(
    "INSERT INTO people VALUES('secret-person','Private Name','private@example.test',NULL,'en')",
    "INSERT INTO members VALUES('secret-workspace','secret-person','owner')",
    "INSERT INTO uploads VALUES('secret-media','secret-workspace','secret-page','private.png','image/png')",
  );
  db.exec(exportStatements.join(";"));
  db.close();
}
const run = (...args) =>
  spawnSync(
    process.execPath,
    ["--disable-warning=ExperimentalWarning", cli, ...args],
    { encoding: "utf8" },
  );

test("aggregate checks, baseline, corruptions and redaction", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-restore-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const good = join(dir, "good.sqlite"),
    bad = join(dir, "bad.sqlite");
  fixture(good);
  fixture(bad);
  let out = run(good, "--baseline", good);
  assert.equal(out.status, 0);
  let report = JSON.parse(out.stdout);
  assert.equal(report.current.workspaces, 1);
  assert.equal(report.current.uploads, 1);
  assert.equal(report.delta.objects, 0);
  const db = new DatabaseSync(bad);
  db.exec(
    "UPDATE atlas_parts SET payload='broken!' WHERE generation='media/secret-media'; UPDATE spaces SET acl='{broken'; INSERT INTO members VALUES('missing','nobody','unknown'); INSERT INTO atlas_parts VALUES('orphan',0,'');",
  );
  db.close();
  out = run(bad, "--baseline", good);
  assert.equal(out.status, 1);
  report = JSON.parse(out.stdout);
  assert.equal(report.current.invalid_objects, 1);
  assert.equal(report.current.missing_media, 1);
  assert.equal(report.current.invalid_permissions, 1);
  assert.equal(report.current.invalid_memberships, 1);
  assert.equal(report.current.orphan_parts, 1);
  assert.doesNotMatch(
    out.stdout + out.stderr,
    /secret|private|fictional|example\.test/i,
  );
  const broken = join(dir, "broken.sqlite");
  writeFileSync(broken, "not a database");
  out = run(broken);
  assert.equal(out.status, 2);
  assert.equal(out.stdout, "");
  assert.doesNotMatch(out.stderr, /broken\.sqlite/);
  writeFileSync(good + "-wal", "fictional");
  assert.equal(run(good).status, 2);
});

test("large parts, empty restore, missing owners and baseline reductions", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-restore-large-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const full = join(dir, "full.sqlite"),
    reduced = join(dir, "reduced.sqlite"),
    empty = join(dir, "empty.sqlite");
  fixture(full);
  fixture(reduced);
  let db = new DatabaseSync(full);
  // The D1 bucket encodes 750,000-byte parts into 1,000,000 base64 characters.
  const media = Buffer.alloc(750_000, 42);
  db.prepare("UPDATE atlas_parts SET payload=? WHERE generation=?").run(
    media.toString("base64"),
    "media/secret-media",
  );
  db.prepare("UPDATE atlas_objects SET bytes=? WHERE generation=?").run(
    media.length,
    "media/secret-media",
  );
  // Snapshot includes a media URL; the verifier must not print its content.
  const snapshot = gzipSync(
    Buffer.from(
      JSON.stringify({
        pages: [{ id: "secret-page", html: '<img src="/media/secret-media">' }],
      }),
    ),
  );
  db.prepare("UPDATE atlas_parts SET payload=? WHERE generation=?").run(
    snapshot.toString("base64"),
    "snap/private-snapshot",
  );
  db.prepare("UPDATE atlas_objects SET bytes=? WHERE generation=?").run(
    snapshot.length,
    "snap/private-snapshot",
  );
  db.close();
  assert.equal(run(full).status, 0);
  db = new DatabaseSync(reduced);
  db.exec(
    "DELETE FROM uploads; DELETE FROM atlas_parts WHERE generation='media/secret-media'; DELETE FROM atlas_objects WHERE name='media/secret-media'; UPDATE members SET role='admin'",
  );
  db.close();
  let out = run(reduced, "--baseline", full),
    report = JSON.parse(out.stdout);
  assert.equal(out.status, 1);
  assert.equal(report.current.missing_owners, 1);
  assert.equal(report.baseline_reductions.owners, 1);
  assert.equal(report.baseline_reductions.uploads, 1);
  assert.equal(report.baseline_reductions.stored_media, 1);
  db = new DatabaseSync(empty);
  db.exec(appSchema.join(";"));
  db.close();
  out = run(empty, "--baseline", full);
  report = JSON.parse(out.stdout);
  assert.equal(out.status, 1);
  assert.equal(report.current.empty_restore, 1);
  assert.equal(report.baseline_reductions.workspaces, 1);
  assert.doesNotMatch(out.stdout + out.stderr, /secret|private|example\.test/i);
});

test("offline recovery checks encrypted records without a key or disclosing values", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "atlas-sealed-restore-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "copy.sqlite");
  const baseline = join(dir, "before.sqlite");
  const ct = Buffer.alloc(48, 7).toString("base64");
  for (const file of [path, baseline]) {
    fixture(file);
    const db = new DatabaseSync(file);
    const bytes = gzipSync(
      JSON.stringify({
        pages: [{ id: "secret-page", title: "Encrypted page", atlasSealed: 1 }],
      }),
    );
    db.prepare(
      "UPDATE atlas_objects SET bytes=? WHERE name='snap/private-snapshot'",
    ).run(bytes.length);
    db.prepare(
      "UPDATE atlas_parts SET payload=? WHERE generation='snap/private-snapshot'",
    ).run(bytes.toString("base64"));
    db.exec(
      "CREATE TABLE atlas_sealed_pages(wid TEXT,pid TEXT,revision INTEGER,nonce TEXT,ciphertext TEXT,PRIMARY KEY(wid,pid))",
    );
    db.prepare(
      "INSERT INTO atlas_sealed_pages VALUES('secret-workspace','secret-page',1,?,?)",
    ).run(Buffer.alloc(12, 3).toString("base64"), ct);
    db.close();
  }
  const good = run(path);
  assert.equal(good.status, 0);
  assert.equal(JSON.parse(good.stdout).current.encrypted_records, 1);
  assert.ok(!good.stdout.includes(ct) && !good.stdout.includes("secret-page"));
  const alter = (sql) => {
    const db = new DatabaseSync(path);
    db.exec(sql);
    db.close();
  };
  alter("UPDATE atlas_sealed_pages SET nonce='bad'");
  const broken = run(path);
  assert.equal(broken.status, 1);
  assert.equal(JSON.parse(broken.stdout).current.invalid_encrypted_records, 1);
  alter("DROP TABLE atlas_sealed_pages");
  assert.equal(run(path).status, 0);
  const lost = run(path, "--baseline", baseline);
  assert.equal(lost.status, 1);
  assert.equal(
    JSON.parse(lost.stdout).baseline_reductions.encrypted_records,
    1,
  );
});
