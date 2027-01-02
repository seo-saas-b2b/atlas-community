// Local synthetic D1 export/import drill. Never targets a Cloudflare account.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { appSchema, d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { bootstrap } from "../cloudflare/bootstrap.mjs";
import { openSQLite } from "./sqlite.mjs";
import { exportEncrypted, restoreEncrypted } from "./d1-export.mjs";

process.umask(0o077);
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
const temp = await mkdtemp(join(tmpdir(), "atlas-d1-drill-"));
const source = join(temp, "source");
const destination = join(temp, "destination");
const config = join(source, "wrangler.json");
const dump = join(temp, "synthetic-restore.sql");
const encrypted = join(temp, "synthetic-export.enc");
const keyPath = join(temp, "synthetic.key");
const pageKey = randomBytes(32),
  sealedRecords = new Map();
const pageContent = JSON.stringify({
  title: "Synthetic sealed title",
  html: "<p>Synthetic sealed body</p>",
});
const sealedSchema = `CREATE TABLE atlas_sealed_pages (
  wid TEXT NOT NULL, pid TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  nonce TEXT NOT NULL, ciphertext TEXT NOT NULL, PRIMARY KEY (wid,pid)
)`;
const aad = (wid) =>
  Buffer.from(JSON.stringify(["atlas.sealed-page.v1", wid, "sealed", 1]));
function sealed(wid) {
  if (sealedRecords.has(wid)) return sealedRecords.get(wid);
  const pageNonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", pageKey, pageNonce);
  cipher.setAAD(aad(wid));
  const record = {
    wid,
    pid: "sealed",
    revision: 1,
    nonce: pageNonce.toString("base64"),
    ciphertext: Buffer.concat([
      cipher.update(pageContent),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString("base64"),
  };
  sealedRecords.set(wid, record);
  return record;
}
function verifySealed(row, expected) {
  assert.deepEqual(row, expected);
  const bytes = Buffer.from(row.ciphertext, "base64");
  const decipher = createDecipheriv(
    "aes-256-gcm",
    pageKey,
    Buffer.from(row.nonce, "base64"),
  );
  decipher.setAAD(aad(row.wid));
  decipher.setAuthTag(bytes.subarray(-16));
  assert.equal(
    Buffer.concat([
      decipher.update(bytes.subarray(0, -16)),
      decipher.final(),
    ]).toString(),
    pageContent,
  );
}
const env = {
  PATH: process.env.PATH,
  HOME: join(temp, "home"),
  WRANGLER_SEND_METRICS: "false",
  CI: "true",
  NO_COLOR: "1",
};
try {
  await mkdir(source, { recursive: true });
  await mkdir(destination, { recursive: true });
  await mkdir(env.HOME, { recursive: true });
  await writeFile(
    config,
    JSON.stringify({
      name: "atlas-synthetic-drill",
      compatibility_date: "2026-01-01",
      d1_databases: [
        {
          binding: "DB",
          database_name: "synthetic-drill",
          database_id: "00000000-0000-4000-8000-000000000001",
        },
      ],
    }),
  );
  const run = (...args) => {
    const result = spawnSync(
      process.execPath,
      [wrangler, "d1", ...args, "--config", config],
      { cwd: source, env, encoding: "utf8" },
    );
    if (result.status !== 0)
      throw new Error(
        `Wrangler failed (${args[0]}): ${result.stderr || result.stdout || result.error}`,
      );
    return result.stdout;
  };
  const execute = (state, ...args) =>
    run("execute", "DB", "--local", "--persist-to", state, ...args);
  const sourceState = join(source, ".wrangler/state");
  const targetState = join(destination, "state");
  const seed =
    [
      ...appSchema,
      sealedSchema,
      `INSERT INTO atlas_sealed_pages VALUES ('synthetic-space','sealed',1,'${sealed("synthetic-space").nonce}','${sealed("synthetic-space").ciphertext}')`,
      "INSERT INTO spaces(id,name,icon,version,ref) VALUES ('synthetic-space','Example space','',1,'synthetic-object')",
      "INSERT INTO atlas_objects(name,generation,parts,bytes,gzip) VALUES ('synthetic-object','synthetic-generation',1,12,0)",
      "INSERT INTO atlas_parts(generation,part,payload) VALUES ('synthetic-generation',0,'fixture-only')",
      "INSERT INTO grants(hash,wid,kind,role,expires,label) VALUES ('synthetic-hash','synthetic-space','agent','viewer',2000000000000,'Example grant')",
    ].join(";\n") + ";";
  await writeFile(join(temp, "seed.sql"), seed);
  execute(sourceState, "--file", join(temp, "seed.sql"));
  await writeFile(keyPath, randomBytes(32), { mode: 0o600 });
  // The injected exporter is fixed to local state and the synthetic binding.
  // Wrangler export uses the config directory's default .wrangler/state.
  await exportEncrypted({
    config,
    database: "synthetic-drill",
    keyPath,
    output: encrypted,
    exporter: async ({ config: suppliedConfig, database, output }) => {
      assert.equal(suppliedConfig, config);
      assert.equal(database, "synthetic-drill");
      run("export", "DB", "--local", "--output", output);
    },
  });
  assert.ok(!(await readFile(encrypted)).includes(Buffer.from("fixture-only")));
  await restoreEncrypted({ input: encrypted, keyPath, output: dump });
  const query = (state, sql) =>
    JSON.parse(execute(state, "--command", sql, "--json"))[0].results;
  assert.deepEqual(
    query(
      targetState,
      "SELECT name FROM sqlite_master WHERE type='table' AND name='spaces'",
    ),
    [],
  );
  execute(targetState, "--file", dump);
  const sql =
    "SELECT s.name, s.ref, g.label, o.parts, p.payload FROM spaces s JOIN grants g ON g.wid=s.id JOIN atlas_objects o ON o.name=s.ref JOIN atlas_parts p ON p.generation=o.generation ORDER BY s.id";
  const expected = [
    {
      name: "Example space",
      ref: "synthetic-object",
      label: "Example grant",
      parts: 1,
      payload: "fixture-only",
    },
  ];
  assert.deepEqual(query(sourceState, sql), expected);
  assert.deepEqual(query(targetState, sql), expected);
  const sealedQuery =
    "SELECT wid,pid,revision,nonce,ciphertext FROM atlas_sealed_pages";
  verifySealed(query(sourceState, sealedQuery)[0], sealed("synthetic-space"));
  verifySealed(query(targetState, sealedQuery)[0], sealed("synthetic-space"));

  // Independently exercise the Node SQLite backup CLI with a real encrypted
  // page table and a valid synthetic installation and workspace snapshot.
  const sqliteDir = join(temp, "sqlite-app"),
    sqliteBackup = join(temp, "sqlite-backup"),
    sqliteRestore = join(temp, "sqlite-restored");
  await mkdir(sqliteDir, { mode: 0o700 });
  const installationKey = randomBytes(32).toString("base64");
  const sqlitePath = join(sqliteDir, "atlas.sqlite"),
    sqliteKey = join(sqliteDir, "atlas.key");
  await writeFile(sqliteKey, installationKey + "\n", { mode: 0o600 });
  await writeFile(sqlitePath, "", { mode: 0o600 });
  const db = openSQLite(sqlitePath);
  try {
    await bootstrap(db, {
      ATLAS_KEY: installationKey,
      ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
    });
    await db
      .prepare("UPDATE atlas_owner SET verifier=?,activation=NULL")
      .bind(createHash("sha256").update("synthetic-owner").digest("hex"))
      .run();
    const ref = await db
      .prepare("SELECT ref FROM spaces WHERE id='workspace'")
      .first("ref");
    await d1Bucket(db).put(
      ref,
      JSON.stringify({
        pages: [{ id: "sealed", title: "Encrypted page", atlasSealed: 1 }],
      }),
    );
    await db.prepare(sealedSchema).run();
    const record = sealed("workspace");
    await db
      .prepare("INSERT INTO atlas_sealed_pages VALUES (?,?,?,?,?)")
      .bind(
        record.wid,
        record.pid,
        record.revision,
        record.nonce,
        record.ciphertext,
      )
      .run();
  } finally {
    db.close();
  }
  const cli = (script, ...args) => {
    const result = spawnSync(
      process.execPath,
      [join(root, "scripts", script), ...args],
      { cwd: temp, env, encoding: "utf8" },
    );
    assert.equal(result.status, 0, `${script} failed: ${result.stderr}`);
  };
  cli("backup.mjs", "create", "--data", sqliteDir, "--out", sqliteBackup);
  cli("backup.mjs", "verify", "--from", sqliteBackup, "--key", sqliteKey);
  cli(
    "backup.mjs",
    "restore",
    "--from",
    sqliteBackup,
    "--out",
    sqliteRestore,
    "--key",
    sqliteKey,
  );
  cli("d1-restore-check.mjs", join(sqliteRestore, "atlas.sqlite"));
  const restored = openSQLite(join(sqliteRestore, "atlas.sqlite"));
  try {
    verifySealed(
      await restored.prepare(sealedQuery).first(),
      sealed("workspace"),
    );
  } finally {
    restored.close();
  }
  console.log(
    "Local encrypted D1 and SQLite backup/restore passed: synthetic encrypted page decrypted after restoration.",
  );
} finally {
  await rm(temp, { recursive: true, force: true });
}
