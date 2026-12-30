// Prepare reviewable assets from a clean, tagged checkout. No network or deploy.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const stable = /^v(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const kinds = new Map(
  Object.entries({
    feat: "Feature",
    fix: "Fix",
    perf: "Performance",
    docs: "Documentation",
    test: "Tests",
    refactor: "Refactor",
    style: "Style",
    build: "Build",
    ci: "CI",
    chore: "Maintenance",
    revert: "Revert",
  }),
);

function changelogSection(text, version) {
  const sections = text
    .replace(/\r\n/g, "\n")
    .split(/^##[ \t]+/m)
    .slice(1);
  const matches = sections.filter((section) => {
    const heading = section
      .split("\n", 1)[0]
      .trim()
      .replace(/\s+-\s+\d{4}-\d{2}-\d{2}$/, "");
    return heading === version || heading === "[" + version + "]";
  });
  assert.equal(
    matches.length,
    1,
    "Expected exactly one CHANGELOG.md section for " + version,
  );
  const notes = matches[0].split("\n").slice(1).join("\n").trim();
  assert.ok(notes, "Empty CHANGELOG.md section for " + version);
  return notes;
}

// Commit metadata, bodies, remote URLs and tag messages have no place in the notes.
function describeCommit(line) {
  const [sha, subject] = line.split("\0");
  assert.match(sha, /^[a-f0-9]{40,64}$/);
  const prefix = "- `" + sha.slice(0, 10) + "` ";
  // Require manual review for any sensitive-looking subject. Never echo it in CI.
  if (
    !subject ||
    /@|:\/\/|www\.|[\p{Cc}\p{Cf}]|(?:password|token|key|secret)\s*[:=]\s*\S{6,}|[\w-]{40,}/iu.test(
      subject,
    )
  )
    return prefix + "Update (subject omitted)";
  const conventional = /^([a-z]+)(?:\(([a-zA-Z0-9_./-]+)\))?(!)?:\s+(.+)$/.exec(
    subject,
  );
  let title = subject;
  if (conventional) {
    const [, kind, scope, breaking, description] = conventional;
    const label = kinds.get(kind) || "Update";
    title =
      (breaking ? "Breaking change · " : "") +
      label +
      (scope ? " (" + scope + ")" : "") +
      " — " +
      description[0].toUpperCase() +
      description.slice(1);
  }
  return prefix + title.replace(/[\\`*_~[\]<>#!|]/g, "\\$&");
}

function compareVersions(a, b) {
  const left = a.slice(1).split("."),
    right = b.slice(1).split(".");
  for (let i = 0; i < 3; i++) {
    const delta = BigInt(left[i]) - BigInt(right[i]);
    if (delta) return delta < 0n ? -1 : 1;
  }
  return 0;
}

function releaseNotes(git, tag, sha, section) {
  const previous = git("tag", "--merged", sha, "--list", "v*")
    .split("\n")
    .filter((other) => stable.test(other) && compareVersions(other, tag) < 0)
    .sort(compareVersions)
    .at(-1);
  const range = previous ? "refs/tags/" + previous + ".." + sha : sha;
  const lines = git(
    "log",
    "--no-merges",
    "--reverse",
    "--format=%H%x00%s",
    range,
    "--",
  )
    .split("\n")
    .filter(Boolean)
    .map(describeCommit);
  const header = "## Changes" + (previous ? " since " + previous : "");
  const notes =
    [section, header, lines.join("\n") || "No additional commits."].join(
      "\n\n",
    ) + "\n";
  assert.ok(
    Buffer.byteLength(notes) < 120000,
    "Release notes too long for publication",
  );
  return notes;
}

export function prepareRelease(
  tag,
  { cwd = process.cwd(), ci = false, expectedCommit } = {},
) {
  assert.ok(
    typeof tag === "string" && stable.test(tag),
    "Expected a stable tag like v1.2.3",
  );
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      maxBuffer: 16 * 1024 * 1024,
    }).trimEnd();
  assert.equal(
    git("rev-parse", "--is-shallow-repository"),
    "false",
    "Fetch complete Git history and tags",
  );
  assert.equal(
    git("rev-parse", "--show-prefix"),
    "",
    "Run from the root of the repository",
  );
  const commit = git("rev-parse", "--verify", "refs/tags/" + tag + "^{commit}");
  assert.equal(
    git("rev-parse", "HEAD"),
    commit,
    "Check out the tagged commit before preparing a release",
  );
  if (ci)
    assert.ok(
      expectedCommit === commit ||
        expectedCommit === git("rev-parse", "refs/tags/" + tag),
      "Tag does not match the push event",
    );
  const mainRef =
    ci || git("remote").split("\n").includes("origin")
      ? "refs/remotes/origin/main"
      : "refs/heads/main";
  const merged = git("merge-base", commit, mainRef);
  assert.equal(merged, commit, "Tagged commit must be on main");
  assert.ok(
    !git("status", "--porcelain=v1", "--untracked-files=normal"),
    "Release checkout must be clean",
  );
  const tree = git("ls-tree", "-r", "-z", commit).split("\0").filter(Boolean);
  for (const entry of tree) {
    const [mode, path] = entry.split("\t");
    assert.ok(
      /^100(?:644|755) blob /.test(mode) && path,
      "Unsupported entry in release tree",
    );
    assert.doesNotMatch(
      path,
      /(?:^|\/)(?:\.atlas|\.wrangler|\.env(?:\..*)?|\.dev\.vars.*|node_modules|coverage|dist|wrangler\.(?:toml|jsonc?))(?:$|\/)/i,
      "Private or generated path in release tree",
    );
  }

  const source = (path) => git("show", commit + ":" + path);
  const version = tag.slice(1);
  const manifest = JSON.parse(source("package.json"));
  const lock = JSON.parse(source("package-lock.json"));
  assert.equal(manifest.version, version, "package.json version mismatch");
  assert.equal(lock.version, version, "package-lock.json version mismatch");
  assert.equal(
    lock.packages?.[""]?.version,
    version,
    "Lockfile root package version mismatch",
  );
  const api = source("worker/agent_contract.mjs").match(
    /^export const release\s*=\s*["']([^"']+)["'];?\s*$/m,
  );
  assert.equal(api?.[1], version, "Worker release constant mismatch");
  const notes = releaseNotes(
    git,
    tag,
    commit,
    changelogSection(source("CHANGELOG.md"), version),
  );
  const dist = join(cwd, "dist");
  const worker = join(dist, "worker.mjs");
  assert.ok(
    existsSync(worker) &&
      lstatSync(dist).isDirectory() &&
      lstatSync(worker).isFile(),
    "Run npm run check to build the Worker",
  );
  const bytes = readFileSync(worker);
  assert.ok(
    bytes
      .subarray(0, 120)
      .toString()
      .startsWith("// Atlas Community " + version + " | Workers + D1\n"),
    "Worker build version mismatch",
  );
  const parent = join(dist, "releases");
  mkdirSync(parent, { recursive: true });
  assert.ok(lstatSync(parent).isDirectory(), "Unexpected releases directory");
  const output = join(parent, tag);
  mkdirSync(output); // No overwrites, even on a second invocation in the same checkout.
  const base = "atlas-community-" + tag;
  const zip = base + ".zip";
  try {
    git(
      "archive",
      "--format=zip",
      "--prefix=" + base + "/",
      "--output=" + join(output, zip),
      commit,
    );
    writeFileSync(join(output, "atlas-worker.mjs"), bytes);
    const checksums = [zip, "atlas-worker.mjs"]
      .map((name) => {
        const sha = createHash("sha256")
          .update(readFileSync(join(output, name)))
          .digest("hex");
        return sha + "  " + name + "\n";
      })
      .join("");
    writeFileSync(join(output, "SHA256SUMS"), checksums);
    writeFileSync(join(output, "release-notes.md"), notes);
    return output;
  } catch (error) {
    rmSync(output, { recursive: true, force: true });
    throw error;
  }
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  assert.equal(
    process.argv.length,
    3,
    "Usage: node scripts/release.mjs vX.Y.Z",
  );
  const path = prepareRelease(process.argv[2], {
    ci: process.env.GITHUB_ACTIONS === "true",
    expectedCommit: process.env.GITHUB_SHA,
  });
  console.log("Review release assets in", path);
}
