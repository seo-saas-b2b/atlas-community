import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportEncrypted, restoreEncrypted } from "./d1-export.mjs";

test("synthetic export authenticates before publishing and never overwrites", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-export-test-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const keyPath = join(dir, "key"),
    wrong = join(dir, "wrong"),
    config = join(dir, "wrangler.json");
  const encrypted = join(dir, "backup.enc"),
    restored = join(dir, "restore.sql");
  await writeFile(keyPath, randomBytes(32), { mode: 0o600 });
  await writeFile(wrong, randomBytes(32), { mode: 0o600 });
  await writeFile(config, "{}", { mode: 0o600 });
  const sql =
    "CREATE TABLE example(value TEXT); INSERT INTO example VALUES ('synthetic-only');\n";
  let called = 0;
  const exporter = async ({ output, database }) => {
    called++;
    assert.equal(database, "test-db");
    await writeFile(output, sql, { mode: 0o600 });
  };
  await exportEncrypted({
    config,
    database: "test-db",
    keyPath,
    output: encrypted,
    exporter,
  });
  const bytes = await readFile(encrypted);
  assert.ok(!bytes.includes(Buffer.from("synthetic-only")));
  await restoreEncrypted({ input: encrypted, keyPath, output: restored });
  assert.equal(await readFile(restored, "utf8"), sql);
  await assert.rejects(
    restoreEncrypted({
      input: encrypted,
      keyPath: wrong,
      output: join(dir, "wrong.sql"),
    }),
  );
  const tampered = Buffer.from(bytes);
  tampered[21] ^= 1;
  const altered = join(dir, "tampered.enc");
  await writeFile(altered, tampered, { mode: 0o600 });
  await assert.rejects(
    restoreEncrypted({
      input: altered,
      keyPath,
      output: join(dir, "tampered.sql"),
    }),
  );
  await assert.rejects(
    restoreEncrypted({ input: encrypted, keyPath, output: restored }),
    { code: "EEXIST" },
  );
  await assert.rejects(
    exportEncrypted({
      config,
      database: "test-db",
      keyPath,
      output: encrypted,
      exporter,
    }),
    { code: "EEXIST" },
  );
  assert.equal(await readFile(restored, "utf8"), sql);
  assert.deepEqual(await readFile(encrypted), bytes);
  const names = await readdir(dir);
  assert.ok(!names.includes("wrong.sql") && !names.includes("tampered.sql"));
  assert.ok(!names.some((name) => name.startsWith(".atlas-")));
  assert.equal(called, 1);
});
