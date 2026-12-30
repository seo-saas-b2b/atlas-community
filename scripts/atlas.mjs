import { randomBytes } from "node:crypto";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { spawn } from "node:child_process";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { compile } from "../cloudflare/build.mjs";

const versionDate = "2026-03-01";
const local = {
  name: "atlas-local",
  origin: "http://127.0.0.1:8787",
  database: "atlas-local",
  id: "00000000-0000-4000-8000-000000000001",
};
const nameRule = /^[a-z][a-z0-9-]{0,61}[a-z0-9]$/;
export function deployment({ name, origin, database, "database-id": id }) {
  if (
    !nameRule.test(name || "") ||
    !nameRule.test(database || "") ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id || "") ||
    id === local.id
  )
    throw Error(
      "Provide --name WORKER --database D1_NAME --database-id UUID --origin https://WORKER.SUBDOMAIN.workers.dev",
    );
  const url = new URL(origin);
  if (
    url.protocol !== "https:" ||
    url.port ||
    origin !== url.origin ||
    !url.hostname.startsWith(name + ".") ||
    !/^[a-z0-9-]+\.[a-z0-9-]+\.workers\.dev$/.test(url.hostname)
  )
    throw Error(
      "The HTTPS origin must match the new Worker name, with no path or trailing slash.",
    );
  return { name, origin: url.origin, database, id };
}
const json = (value) => JSON.stringify(value, null, 2) + "\n";
const load = (p) => JSON.parse(readFileSync(p, "utf8"));
function writePrivate(path, data) {
  writeFileSync(path, data, { mode: 0o600, flag: "wx" });
}
export function initialize(target, settings, root = ".atlas") {
  const dir = resolve(root, target);
  const remote = target === "production";
  const config = dir + "/wrangler.json";
  const secrets = dir + (remote ? "/secrets.json" : "/.dev.vars");
  const code = dir + "/activation.txt";
  const opts = {
    name: settings.name,
    main: "../../dist/" + target + ".mjs",
    compatibility_date: versionDate,
    workers_dev: true,
    preview_urls: false,
    no_bundle: true,
    vars: { ATLAS_ORIGIN: settings.origin },
    d1_databases: [
      {
        binding: "DB",
        database_name: settings.database,
        database_id: settings.id,
      },
    ],
  };
  if (existsSync(dir)) {
    if (
      !existsSync(config) ||
      !existsSync(secrets) ||
      json(load(config)) !== json(opts)
    )
      throw Error(
        "An existing installation or incomplete setup was found. Its settings and secrets will not be overwritten. See docs/deploy.md.",
      );
    return { dir, config, secrets, code, created: false };
  }
  mkdirSync(root, { recursive: true, mode: 0o700 });
  mkdirSync(dir, { mode: 0o700 });
  const vars = {
    ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
    ATLAS_KEY: randomBytes(32).toString("base64"),
  };
  writePrivate(
    secrets,
    remote
      ? json(vars)
      : Object.entries(vars)
          .map(([k, v]) => k + "=" + v + "\n")
          .join(""),
  );
  writePrivate(code, vars.ATLAS_ACTIVATION_CODE + "\n");
  writePrivate(config, json(opts));
  return { dir, config, secrets, code, created: true };
}
function wrangler(args) {
  const child = spawn(
    process.execPath,
    ["node_modules/wrangler/bin/wrangler.js", ...args],
    {
      stdio: "inherit",
      env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
    },
  );
  return new Promise((ok, fail) => {
    child.once("error", fail);
    child.once("exit", (code, signal) =>
      code === 0 ? ok() : fail(Error("Wrangler stopped: " + (signal || code))),
    );
  });
}
async function cli() {
  const [cmd, ...args] = process.argv.slice(2);
  const { values } = parseArgs({
    args,
    options: Object.fromEntries(
      ["name", "database", "database-id", "origin", "confirm"].map((k) => [
        k,
        { type: "string" },
      ]),
    ),
  });
  if (cmd === "setup" || cmd === "dev") {
    const state = initialize("local", local);
    console.log(
      "Local only · " +
        local.origin +
        "\nFirst visit: select .atlas/local/activation.txt or paste its contents. Keep this file private.",
    );
    if (cmd === "setup") return;
    await compile(local.origin, "dist/local.mjs");
    const { serve } = await import("./local.mjs");
    return serve(state.dir, local.origin);
  }
  if (cmd === "configure") {
    const dest = deployment(values);
    const state = initialize("production", dest);
    console.log(
      state.created
        ? "Created private configuration."
        : "Reused existing configuration.",
    );
    console.log(
      "Target " +
        dest.origin +
        " · D1 " +
        dest.database +
        "\nBack up .atlas/production privately. Run npm run plan before deploying.",
    );
    return;
  }
  if (!["plan", "deploy"].includes(cmd))
    throw Error("Choose setup, dev, configure, plan or deploy.");
  const config = ".atlas/production/wrangler.json";
  if (!existsSync(config))
    throw Error("Run npm run configure first. See docs/deploy.md.");
  const saved = load(config),
    db = saved.d1_databases[0];
  const dest = deployment({
    name: saved.name,
    database: db.database_name,
    "database-id": db.database_id,
    origin: saved.vars.ATLAS_ORIGIN,
  });
  const state = initialize("production", dest);
  const vars = load(state.secrets);
  if (
    !/^[a-f0-9]{64}$/.test(vars.ATLAS_ACTIVATION_CODE) ||
    !/^[a-zA-Z0-9+/]{43}=$/.test(vars.ATLAS_KEY) ||
    Object.keys(vars).length !== 2
  )
    throw Error("Incomplete secrets. Restore the original installation files.");
  const dry = cmd === "plan";
  console.log(
    (dry ? "Dry run" : "Deploy") +
      " · " +
      dest.origin +
      " · database " +
      dest.database +
      " · " +
      dest.id,
  );
  if (!dry && values.confirm !== dest.name)
    throw Error(
      "Review the Cloudflare account and target. Confirm the Worker with npm run deploy -- --confirm " +
        dest.name,
    );
  await compile(dest.origin, "dist/production.mjs");
  const flags = dry ? ["--dry-run"] : ["--secrets-file", state.secrets];
  await wrangler(["deploy", "--config", state.config, ...flags]);
  if (!dry)
    console.log(
      "Open " +
        dest.origin +
        " and select .atlas/production/activation.txt on first use.",
    );
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  cli().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
  });
