import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  unlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { deployment, initialize } from "./atlas.mjs";

const example = {
  name: "atlas-demo",
  origin: "https://atlas-demo.example.workers.dev",
  database: "workspace-test",
  "database-id": "11111111-2222-4333-8444-555555555555",
};
test("Worker host, D1 binding and strict origin are consistent", () => {
  assert.equal(deployment(example).id, example["database-id"]);
  for (const origin of [
    "http://atlas-demo.example.workers.dev",
    "https://other.example.workers.dev",
    example.origin + "/path",
    "https://user@atlas-demo.example.workers.dev",
    "https://atlas-demo.example.workers.dev.evil.invalid",
  ]) {
    assert.throws(() => deployment({ ...example, origin }));
  }
  assert.throws(() => deployment({ ...example, "database-id": "abc" }));
  assert.throws(() => deployment({ ...example, name: "../app" }));
});
test("Install secrets are distinct, excluded from configuration and stable across upgrades", (t) => {
  const root = mkdtempSync(join(tmpdir(), "atlas-config-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const settings = deployment(example);
  const p = initialize("production", settings, root);
  const vars = JSON.parse(readFileSync(p.secrets, "utf8"));
  const conf = readFileSync(p.config, "utf8");
  assert.equal(Buffer.from(vars.ATLAS_KEY, "base64").length, 32);
  assert.equal(readFileSync(p.code, "utf8").trim(), vars.ATLAS_ACTIVATION_CODE);
  assert.ok(
    !conf.includes(vars.ATLAS_KEY) &&
      !conf.includes(vars.ATLAS_ACTIVATION_CODE),
  );
  if (process.platform !== "win32")
    assert.equal(statSync(p.secrets).mode & 0o077, 0);
  const next = initialize("production", settings, root);
  assert.equal(next.created, false);
  assert.deepEqual(JSON.parse(readFileSync(p.secrets, "utf8")), vars);
  const dev = initialize("local", settings, root);
  assert.ok(!readFileSync(dev.secrets, "utf8").includes(vars.ATLAS_KEY));
  assert.throws(() =>
    initialize("production", { ...settings, name: "another" }, root),
  );
  unlinkSync(p.secrets);
  assert.throws(() => initialize("production", settings, root));
});
