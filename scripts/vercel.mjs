// Only deploy .atlas/vercel-app. Its sibling .atlas/vercel-private is operator-only.
import { build } from "esbuild";
import { randomBytes } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
const project = ".atlas/vercel-app",
  keys = ".atlas/vercel-private";
mkdirSync(project + "/api", { recursive: true, mode: 0o700 });
if (!existsSync(keys)) {
  mkdirSync(keys, { mode: 0o700 });
  const code = randomBytes(32).toString("hex");
  writeFileSync(keys + "/activation.txt", code + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  writeFileSync(
    keys + "/atlas.key",
    randomBytes(32).toString("base64") + "\n",
    { flag: "wx", mode: 0o600 },
  );
}
const code = readFileSync(keys + "/activation.txt", "utf8").trim();
const key = readFileSync(keys + "/atlas.key", "utf8").trim();
if (!/^[a-f0-9]{64}$/.test(code) || !/^[a-zA-Z0-9+/]{43}=$/.test(key))
  throw Error(
    "Invalid Vercel secrets. Restore the original installation files.",
  );
await build({
  entryPoints: ["scripts/vercel-entry.mjs"],
  outfile: project + "/api/entry.mjs",
  bundle: true,
  format: "esm",
  platform: "node",
  banner: {js: 'import {createRequire as atlasRequire} from "node:module";const require=atlasRequire(import.meta.url);'},
  target: "node24",
  legalComments: "eof",
  minify: true,
});
// Load the artifact in a clean ESM context. A build alone cannot detect
// CommonJS dependencies that require Node builtins when the function starts.
const handler=(await import("../.atlas/vercel-app/api/entry.mjs")).default;
if(typeof handler.fetch!=="function") throw Error("Vercel handler did not load");
const save = (name, data) =>
  writeFileSync(project + "/" + name, JSON.stringify(data, null, 2) + "\n");
save("package.json", {
  name: "atlas-server",
  private: true,
  type: "module",
  engines: { node: "24.x" },
});
save("vercel.json", {
  $schema: "https://openapi.vercel.sh/vercel.json",
  framework: null,
  rewrites: [
    { source: "/", destination: "/api/entry?atlas_route=" },
    { source: "/:rest+", destination: "/api/entry?atlas_route=:rest" },
  ],
});
writeFileSync(
  project + "/.vercelignore",
  "*\n!api/\n!api/entry.mjs\n!package.json\n!vercel.json\n",
);
for (const file of ["api/entry.mjs", "vercel.json", "package.json"]) {
  const text = readFileSync(project + "/" + file, "utf8");
  if (text.includes(code) || text.includes(key))
    throw Error("Unexpected credential in project.");
}
console.log(
  "Prepared .atlas/vercel-app. Keep .atlas/vercel-private local. Follow docs/vercel.md to set the five Production variables.",
);
