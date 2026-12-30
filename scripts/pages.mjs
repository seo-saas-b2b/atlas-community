// Explicit allowlist for a Direct Upload project. Credentials never enter the ZIP.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { archiveEntries, exampleArchive } from "./notion-fixture.mjs";
import { release } from "../worker/agent_contract.mjs";

const sha = (b) => createHash("sha256").update(b).digest("hex");
export function pagesBundle({ publishSource = false } = {}) {
  const worker = readFileSync("dist/worker.mjs");
  if (
    !worker
      .toString("utf8", 0, 96)
      .startsWith("// Atlas Community " + release + " |")
  )
    throw Error("Build version mismatch");
  const entries = [
    ["_worker.js", worker],
    ["404.html", "<title>Atlas</title>Page unavailable."],
  ];
  if (publishSource) {
    const root = "dist/releases/v" + release + "/";
    const zip = "atlas-community-v" + release + ".zip";
    const checksums = readFileSync(root + "SHA256SUMS", "utf8");
    const source = readFileSync(root + zip);
    for (const [name, data] of [
      [zip, source],
      ["atlas-worker.mjs", worker],
    ]) {
      if (!checksums.split("\n").includes(sha(data) + "  " + name))
        throw Error("Reviewed build mismatch");
    }
    const site = readFileSync("cloudflare/community.html", "utf8")
      .replaceAll("%%VERSION%%", release)
      .replaceAll("%%DIGEST%%", sha(source));
    const review = readFileSync("docs/security-review.md", "utf8").replace(
      /\[([^\]]+)\]\((\.\.?\/[^)]+|[a-z-]+\.md)\)/g,
      "$1 ($2)",
    );
    entries.push(
      [
        "_routes.json",
        JSON.stringify({
          version: 1,
          include: ["/*"],
          exclude: ["/community/*", "/community"],
        }),
      ],
      [
        "_headers",
        "/community/*\n  X-Content-Type-Options: nosniff\n  Content-Security-Policy: default-src 'none'; style-src 'unsafe-inline'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'\n  Referrer-Policy: no-referrer\n  X-Frame-Options: DENY\n",
      ],
      ["community/index.html", site],
      ["community/" + zip, source],
      ["community/studio.zip", exampleArchive()],
      ["community/license.txt", readFileSync("LICENSE")],
      ["community/security.txt", review],
    );
  }
  return archiveEntries(entries);
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  const flags = process.argv.slice(2);
  if (flags.some((v) => !["--with-source", "--init"].includes(v)))
    throw Error("Expected --init or --with-source");
  const publishSource = flags.includes("--with-source");
  const bytes = pagesBundle({ publishSource });
  const file =
    "dist/atlas-pages-v" + release + (publishSource ? "-public" : "") + ".zip";
  const dir = ".atlas/pages-private";
  if (flags.includes("--init")) {
    mkdirSync(".atlas", { recursive: true, mode: 0o700 });
    if (existsSync(dir))
      throw Error("Private configuration exists. Omit --init to update.");
    mkdirSync(dir, { mode: 0o700 });
    for (const [name, value] of [
      ["atlas.key", randomBytes(32).toString("base64")],
      ["activation.txt", randomBytes(32).toString("hex")],
    ])
      writeFileSync(dir + "/" + name, value + "\n", {
        mode: 0o600,
        flag: "wx",
        flush: true,
      });
  }
  writeFileSync(file, bytes);
  console.log(
    "Prepared",
    file,
    publishSource ? "with the reviewed public source." : "for private use.",
  );
  if (flags.includes("--init"))
    console.log(
      "Keep .atlas/pages-private offline. See docs/pages.md before uploading.",
    );
}
