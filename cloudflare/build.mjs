import { release as version } from "../worker/agent_contract.mjs";
import { makeBrand } from "./branding.mjs";
import { mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { frontend } from "./frontend.mjs";
import { readFileSync as read, writeFileSync as write } from "node:fs";
import { gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { build, transform } from "esbuild";
import { annotateBundledJose } from "./type-hints.mjs";

export async function compile(
  origin = "http://127.0.0.1:8787",
  out = "dist/worker.mjs",
  typeCheck = false,
) {
  const url = new URL(origin);
  if (url.origin !== origin || !["http:", "https:"].includes(url.protocol))
    throw new Error("Expected an origin without a path");
  // The release is portable. Resolve the canonical origin only after the
  // request origin matches the deployment binding.
  const brand = await makeBrand("https://atlas-origin.invalid");
  const assets = {};
  const validators = {};
  for (const [name, raw] of Object.entries(frontend())) {
    const text =
      name === "/index.html"
        ? brand
            .inject(raw)
            .replace(
              '<html lang="en">',
              '<html lang="en" data-cloud="direct" data-version="' +
                version +
                '">',
            )
        : raw;
    if (!text) throw new Error("Empty asset " + name);
    // Only deployment-wide code is reusable. HTML includes session state.
    if (/\.(?:js|css)$/.test(name))
      validators[name] =
        'W/"' + createHash("sha256").update(text).digest("hex") + '"';
    assets[name] = gzipSync(Buffer.from(text), { level: 9 }).toString("base64");
  }
  const release = {
    publicBrand: brand.files,
    validators,
    assets,
    login: brand.inject(read("cloudflare/login.html", "utf8")),
  };
  const r = await build({
    entryPoints: ["cloudflare/main.mjs"],
    // Use the dependency's published declarations in both TypeScript checks.
    // Deployable builds always inline the implementation, including its license.
    external: typeCheck ? ["jose"] : [],
    bundle: true,
    format: "esm",
    platform: "browser",
    // Shared UI helpers run in the Worker global scope. The browser assets
    // are already packed separately and keep their original window bindings.
    define: { window: "undefined" },
    target: "es2022",
    minify: true,
    charset: "ascii",
    legalComments: "none",
    write: false,
    plugins: [
      {
        name: "release",
        setup(b) {
          b.onResolve({ filter: /^atlas:release$/ }, () => ({
            path: "release",
            namespace: "atlas",
          }));
          b.onLoad({ filter: /.*/, namespace: "atlas" }, () => ({
            contents: Object.entries(release)
              .map(
                ([k, v]) => "export const " + k + "=" + JSON.stringify(v) + ";",
              )
              .join("\n"),
          }));
        },
      },
    ],
  });

  let body = r.outputFiles[0].text.trim();
  if (!typeCheck) {
    const annotated = annotateBundledJose(body);
    const normalized = async (code) =>
      (
        await transform(code, {
          minify: true,
          format: "esm",
          target: "es2022",
          charset: "ascii",
          legalComments: "none",
        })
      ).code;
    if ((await normalized(body)) !== (await normalized(annotated)))
      throw Error("Type documentation changed the compiled Worker");
    body = annotated;
  }

  const js =
    "// Atlas Community " +
    version +
    " | Workers + D1\n" +
    "/*!\n" +
    read("node_modules/jose/LICENSE.md", "utf8") +
    "*/\n" +
    body +
    "\n";
  mkdirSync(dirname(out), { recursive: true });
  write(out, js);
  console.log(
    "Atlas Community",
    out,
    gzipSync(js).length,
    "compressed bytes",
    createHash("sha256").update(js).digest("hex"),
  );
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
)
  await (process.argv.includes("--types")
    ? compile(undefined, "dist/worker.types.mjs", true)
    : compile());
