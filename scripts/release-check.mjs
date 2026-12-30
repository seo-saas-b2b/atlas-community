// Check publishable sources, including git-tracked files which an ignore rule could hide.
import { readFileSync, readdirSync, lstatSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";
import { release } from "../worker/agent_contract.mjs";

const ignored = new Set([
  ".git",
  ".wrangler",
  ".atlas",
  "dist",
  "node_modules",
  "coverage",
]);
const forbidden =
  /(?:^|\/)(?:\.env(?:\..*)?|\.dev\.vars.*|(?:activation|atlas-(?:recovery|activation|invitation).*|secrets?|seed|records|patch|layout-assets|record-assets)\.(?:json|txt)|wrangler\.(?:toml|jsonc?)|.*\.(?:sqlite3?|snapshot|db|bak|pem|key|log|zip|tgz))$/i;
const unsafe =
  /(?:-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{40,}|gh[pousr]_[a-zA-Z0-9]{30,}|AIza[A-Za-z0-9_-]{35}|sk-[A-Za-z0-9_-]{35,}|(?:ATLAS_KEY|ATLAS_ACTIVATION_CODE)["']?\s*[:=]\s*["']?[A-Za-z0-9/+=]{42,}|amt_[a-f0-9-]{72}|Bearer [a-zA-Z0-9_-]{40,})/;
const files = [];
function collect(dir = "") {
  for (const name of readdirSync(dir || ".")) {
    if (name === ".DS_Store" || (!dir && ignored.has(name))) continue;
    const file = dir ? dir + "/" + name : name;
    const st = lstatSync(file);
    assert.ok(!st.isSymbolicLink(), "Symlink: " + file);
    if (st.isDirectory()) collect(file);
    else files.push(file);
  }
}
collect();
if (existsSync(".git")) {
  const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
    .split("\0")
    .filter(Boolean);
  for (const file of tracked)
    assert.ok(files.includes(file), "Unexpected tracked file: " + file);
}
for (const file of files) {
  assert.ok(!forbidden.test(file), "Private or generated path: " + file);
  assert.match(
    file,
    /^(?:Dockerfile|\.dockerignore|docker-compose\.yml|\.github\/.*(?:md|yml)|\.gitignore|\.nvmrc|LICENSE|[A-Z_]+\.md|package(?:-lock)?\.json|(?:cloudflare|scripts|worker)\/[a-z0-9_./-]+\.(?:js|mjs|css|html)|scripts\/fixtures\/\d{4}\.sql|docs\/[a-z0-9_-]+\.(?:svg|md))$/,
  );
  const value = readFileSync(file, "utf8");
  assert.ok(
    !value.includes("\0") && !unsafe.test(value),
    "Review possible secret or binary in " + file,
  );
  if (file.endsWith(".sql"))
    assert.doesNotMatch(value, /\b(?:insert|update|delete|replace)\b/i);
  if (file.endsWith(".md")) {
    for (const [, target] of value.matchAll(/\]\(([^) ]+)\)/g)) {
      if (/^(?:https?:|#)/.test(target)) continue;
      assert.ok(
        existsSync(new URL(target, new URL("../" + file, import.meta.url))),
        "Broken link: " + file + " → " + target,
      );
    }
  }
}
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(pkg.version, release);
assert.equal(pkg.private, true);
for (const [name, info] of Object.entries(
  JSON.parse(readFileSync("package-lock.json", "utf8")).packages,
)) {
  if (!name) continue;
  assert.ok(
    info.integrity &&
      new URL(info.resolved).origin === "https://registry.npmjs.org",
    "Check package source: " + name,
  );
}
assert.ok(
  readFileSync("worker/ui/icons.js", "utf8").includes(
    "Lucide Icons and Contributors",
  ),
);
console.log(
  "OK · " +
    files.length +
    " source files, package origins, document links, license notice and credential patterns",
);
