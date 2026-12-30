import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";

export function runtime({ file, bindings, persist, port, offline = true }) {
  return new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: readFileSync(file, "utf8"),
      compatibilityDate: "2026-03-01",
      d1Databases: { DB: "atlas-local" },
      host: "127.0.0.1",
      ...(port ? { port } : {}),
      ...(persist ? { resourcePersistencePath: persist } : {}),
      ...(offline
        ? {
            outboundService: () => {
              throw Error("External services disabled in tests");
            },
          }
        : {}),
      bindings,
    }),
  );
}
export async function serve(dir, origin) {
  const bindings = {
    ...parseEnv(readFileSync(dir + "/.dev.vars", "utf8")),
    ATLAS_ORIGIN: origin,
  };
  const mf = runtime({
    file: "dist/local.mjs",
    bindings,
    persist: dir + "/state",
    port: 8787,
    offline: false,
  });
  try {
    await mf.ready;
  } catch (err) {
    await mf.dispose();
    throw err;
  }
  console.log("Atlas is ready at " + origin + " · Ctrl+C to stop.");
  const stop = async () => {
    await mf.dispose();
    process.exitCode = 0;
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}
