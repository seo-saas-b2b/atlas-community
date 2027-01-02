// Local synthetic D1 export/import drill. Never targets a Cloudflare account.
import assert from "node:assert/strict";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import { appSchema } from "../cloudflare/d1-bucket.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
const temp = await mkdtemp(join(tmpdir(), "atlas-d1-drill-"));
const source = join(temp, "source");
const destination = join(temp, "destination");
const config = join(source, "wrangler.json");
const dump = join(temp, "synthetic-export.sql");
const env = { PATH: process.env.PATH, HOME: join(temp, "home"), WRANGLER_SEND_METRICS: "false", CI: "true", NO_COLOR: "1" };
try {
  await mkdir(source, { recursive: true });
  await mkdir(destination, { recursive: true });
  await mkdir(env.HOME, { recursive: true });
  await writeFile(config, JSON.stringify({ name: "atlas-synthetic-drill", compatibility_date: "2026-01-01", d1_databases: [{ binding: "DB", database_name: "synthetic-drill", database_id: "00000000-0000-4000-8000-000000000001" }] }));
  const run = (...args) => {
    const result = spawnSync(process.execPath, [wrangler, "d1", ...args, "--config", config], { cwd: source, env, encoding: "utf8" });
    if (result.status !== 0) throw new Error(`Wrangler failed (${args[0]}): ${result.stderr || result.stdout || result.error}`);
    return result.stdout;
  };
  const execute = (state, ...args) => run("execute", "DB", "--local", "--persist-to", state, ...args);
  const sourceState = join(source, ".wrangler/state");
  const targetState = join(destination, "state");
  const seed = [
    ...appSchema,
    "INSERT INTO spaces(id,name,icon,version,ref) VALUES ('synthetic-space','Example space','',1,'synthetic-object')",
    "INSERT INTO atlas_objects(name,generation,parts,bytes,gzip) VALUES ('synthetic-object','synthetic-generation',1,12,0)",
    "INSERT INTO atlas_parts(generation,part,payload) VALUES ('synthetic-generation',0,'fixture-only')",
    "INSERT INTO grants(hash,wid,kind,role,expires,label) VALUES ('synthetic-hash','synthetic-space','agent','viewer',2000000000000,'Example grant')",
  ].join(";\n") + ";";
  await writeFile(join(temp, "seed.sql"), seed);
  execute(sourceState, "--file", join(temp, "seed.sql"));
  // Wrangler export uses the config directory's default .wrangler/state.
  run("export", "DB", "--local", "--output", dump);
  const query = (state, sql) => JSON.parse(execute(state, "--command", sql, "--json"))[0].results;
  assert.deepEqual(query(targetState, "SELECT name FROM sqlite_master WHERE type='table' AND name='spaces'"), []);
  execute(targetState, "--file", dump);
  const sql = "SELECT s.name, s.ref, g.label, o.parts, p.payload FROM spaces s JOIN grants g ON g.wid=s.id JOIN atlas_objects o ON o.name=s.ref JOIN atlas_parts p ON p.generation=o.generation ORDER BY s.id";
  const expected = [{ name: "Example space", ref: "synthetic-object", label: "Example grant", parts: 1, payload: "fixture-only" }];
  assert.deepEqual(query(sourceState, sql), expected);
  assert.deepEqual(query(targetState, sql), expected);
  console.log("Local D1 export and independent restore passed: synthetic workspace, grant and object read back.");
} finally {
  await rm(temp, { recursive: true, force: true });
}
