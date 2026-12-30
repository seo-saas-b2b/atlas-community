import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { prepareRelease } from "./release.mjs";

const version = "0.2.0";
const tag = "v" + version;
const worker =
  "// Atlas Community " + version + " | Workers + D1\nexport default {};\n";
const changelog =
  "# Changelog\n\n## Unreleased\n\nLater work.\n\n## [0.2.0] - 2026-02-01\n\nNew workspace views.\n\n### Compatibility\n\nNo schema changes.\n\n## 0.1.0\n\nInitial version.\n";
function repository(t) {
  const cwd = mkdtempSync(join(tmpdir(), "atlas-release-test-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const write = (file, data) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), data);
  };
  const commit = (subject = "feat(editor): add workspace views") => {
    git("add", "--all");
    git("commit", "-m", subject, "-m", "Body omitted from public notes.");
  };
  git("init", "-b", "main");
  for (const [k, v] of Object.entries({
    "user.name": "Example Maintainer",
    "user.email": "author@example.invalid",
    "commit.gpgsign": "false",
    "tag.gpgsign": "false",
    "core.hooksPath": join(cwd, ".git", "empty-hooks"),
    "core.autocrlf": "false",
  }))
    git("config", "--local", k, v);
  write(".gitignore", "dist/\n.atlas/\n");
  write("package.json", JSON.stringify({ version, private: true }));
  write(
    "package-lock.json",
    JSON.stringify({ version, packages: { "": { version } } }),
  );
  write(
    "worker/agent_contract.mjs",
    'export const release = "' + version + '";\n',
  );
  write("CHANGELOG.md", changelog);
  write("dist/worker.mjs", worker);
  write(".atlas/local-only.txt", "Synthetic local file.");
  return { cwd, git, write, commit };
}

test("first release works in a standalone checkout and packages only tracked sources plus the separate Worker", (t) => {
  const { cwd, git, commit } = repository(t);
  commit();
  git("tag", "-a", tag, "-m", "Annotated tag text.");
  const output = prepareRelease(tag, { cwd });
  const read = (file) => readFileSync(join(output, file));
  const zip = "atlas-community-" + tag + ".zip";
  assert.deepEqual(
    readdirSync(output).sort(),
    ["SHA256SUMS", zip, "atlas-worker.mjs", "release-notes.md"].sort(),
  );
  assert.equal(read("atlas-worker.mjs").toString(), worker);
  const bytes = read(zip);
  assert.equal(bytes.readUInt32LE(0), 0x04034b50);
  assert.ok(
    bytes.includes("atlas-community-" + tag + "/worker/agent_contract.mjs"),
  );
  assert.ok(!bytes.includes("local-only.txt"));
  assert.ok(!bytes.includes("/dist/"));
  const sha = (file) => createHash("sha256").update(read(file)).digest("hex");
  assert.equal(
    read("SHA256SUMS").toString(),
    sha(zip) +
      "  " +
      zip +
      "\n" +
      sha("atlas-worker.mjs") +
      "  atlas-worker.mjs\n",
  );
  const notes = read("release-notes.md").toString();
  assert.match(notes, /New workspace views\.\n\n### Compatibility/);
  assert.match(notes, /Feature \(editor\) — Add workspace views/);
  assert.doesNotMatch(
    notes,
    /Later work|Initial version|Annotated tag|Maintainer|example\.invalid|Body omitted/,
  );
  assert.throws(() => prepareRelease(tag, { cwd }), /EEXIST/);
});

test("CLI in CI checks origin/main and includes only commits since the highest reachable lower stable tag", (t) => {
  const { cwd, git, write, commit } = repository(t);
  commit("chore: initial setup");
  git("tag", "v0.1.0");
  git("tag", "v0.1.9");
  write("README.md", "First change.");
  commit("fix(api)!: reject ambiguous input");
  git("tag", "v0.2.0-rc.1");
  git("tag", "v1.0.0");
  write("README.md", "Second change.");
  commit("docs: contact person@example.invalid");
  write("README.md", "Third change.");
  commit("Document workspace views");
  git("tag", tag);
  git("update-ref", "refs/remotes/origin/main", "HEAD");
  const sha = git("rev-parse", "HEAD");
  assert.throws(
    () =>
      prepareRelease(tag, { cwd, ci: true, expectedCommit: "0".repeat(40) }),
    /push event/,
  );
  execFileSync(
    process.execPath,
    [fileURLToPath(new URL("release.mjs", import.meta.url)), tag],
    {
      cwd,
      env: { ...process.env, GITHUB_ACTIONS: "true", GITHUB_SHA: sha },
    },
  );
  const notes = readFileSync(
    join(cwd, "dist", "releases", tag, "release-notes.md"),
    "utf8",
  );
  assert.match(notes, /Changes since v0\.1\.9/);
  assert.match(notes, /Breaking change · Fix \(api\) — Reject ambiguous input/);
  assert.match(notes, /subject omitted/);
  assert.match(notes, /Document workspace views/);
  assert.doesNotMatch(notes, /initial setup|example\.invalid|Body omitted/);
});

test("rejects malformed or prerelease tags without invoking Git", () => {
  for (const name of [
    "0.2.0",
    "v0.2",
    "v0.02.0",
    "v0.2.0-rc.1",
    "v1.0.0+build",
    "v1.2.3/../",
    "--help",
    "v1.2.3\n",
  ])
    assert.throws(() => prepareRelease(name), /stable tag/);
});

test("refuses an off-main release, a dirty checkout or a checkout other than the tag", (t) => {
  const { cwd, git, write, commit } = repository(t);
  commit();
  git("switch", "-c", "draft");
  write("README.md", "Draft.");
  commit();
  git("tag", tag);
  assert.throws(() => prepareRelease(tag, { cwd }), /must be on main/);
  git("switch", "main");
  assert.throws(() => prepareRelease(tag, { cwd }), /tagged commit/);
  git("merge", "--ff-only", "draft");
  write("README.md", "Unreviewed.");
  assert.throws(() => prepareRelease(tag, { cwd }), /checkout must be clean/);
});

for (const [file, content, message] of [
  ["package.json", '{"version":"0.1.0"}', /package\.json version mismatch/],
  ["package-lock.json", '{"version":"0.1.0"}', /lock\.json version mismatch/],
  [
    "worker/agent_contract.mjs",
    'export const release = "0.1.0";',
    /constant mismatch/,
  ],
  [
    "dist/worker.mjs",
    worker.replace("0.2.0", "0.1.0"),
    /build version mismatch/,
  ],
  ["CHANGELOG.md", "## 0.2.01\n\nWrong release.\n", /exactly one/],
  ["CHANGELOG.md", changelog + "\n## 0.2.0\n\nDuplicate.\n", /exactly one/],
  [
    "CHANGELOG.md",
    "## 0.2.0\n\n## 0.1.0\n\nPrior release.\n",
    /Empty CHANGELOG/,
  ],
  [
    ".atlas/unexpected.txt",
    "Fictional local data.",
    /Private or generated path/,
  ],
]) {
  test("release refuses " + file + " with " + message.source, (t) => {
    const { cwd, git, write, commit } = repository(t);
    write(file, content);
    if (file.startsWith(".atlas/")) git("add", "-f", file);
    commit();
    git("tag", tag);
    assert.throws(() => prepareRelease(tag, { cwd }), message);
    assert.deepEqual(readdirSync(join(cwd, "dist")), ["worker.mjs"]);
  });
}
