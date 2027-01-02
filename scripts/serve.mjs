// HTTP transport for the exact same compiled application used on Workers.
// It has no static directory, URL forwarding or environment-derived identity.
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import {
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { openSQLite } from "./sqlite.mjs";

export function serverConfig(env = process.env) {
  const port = Number(env.ATLAS_PORT ?? 8787);
  if (!Number.isInteger(port) || port < 1 || port > 65535)
    throw Error("ATLAS_PORT must be between 1 and 65535");
  if (![undefined, "0", "1"].includes(env.ATLAS_CONTAINER))
    throw Error("Use ATLAS_CONTAINER=1 only inside an isolated container");
  const container = env.ATLAS_CONTAINER === "1";
  const local = new URL(`http://127.0.0.1:${port}`);
  const origin = env.ATLAS_ORIGIN ?? local.origin;
  const url = URL.parse(origin);
  if (
    !url ||
    origin !== url.origin ||
    !/^(?:[a-z0-9.-]+|\[[a-f0-9:]+\])$/.test(url.hostname) ||
    (url.protocol !== "https:" &&
      (container ||
        ![
          local.origin,
          local.origin.replace("127.0.0.1", "localhost"),
        ].includes(origin)))
  )
    throw Error(
      "Use a canonical HTTPS origin without a trailing slash, or HTTP on loopback with the listening port",
    );
  if (env.ATLAS_PROFILE)
    throw Error(
      "The Node server uses a dedicated installation. ATLAS_PROFILE is unsupported.",
    );
  return {
    port,
    bind: container ? "0.0.0.0" : "127.0.0.1",
    host: url.host,
    proxy: url.protocol === "https:",
    origin,
    idleMinutes: env.ATLAS_SESSION_IDLE_MINUTES,
    localOnly: env.ATLAS_LOCAL_ONLY,
    mcpOAuth: env.ATLAS_MCP_OAUTH,
    dataDir: resolve(env.ATLAS_DATA_DIR || ".atlas/server"),
    ownerName: env.ATLAS_OWNER_NAME,
    ownerEmail: env.ATLAS_OWNER_EMAIL,
    unsplash: env.UNSPLASH_ACCESS_KEY,
  };
}

function checkPath(file, directory = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (!stat) return false;
  if (
    !(directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1) ||
    (process.getuid &&
      (stat.uid !== process.getuid() || (stat.mode & 0o077) !== 0))
  )
    throw Error(
      "The Atlas data directory must be private, owned by this user, with no symlinks or shared files",
    );
  return true;
}

function installation(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  checkPath(dir, true);
  const key = join(dir, "atlas.key"),
    activation = join(dir, "activation.txt"),
    file = join(dir, "atlas.sqlite");
  if (!readdirSync(dir).length) {
    const write = (target, contents) =>
      writeFileSync(target, contents, { flag: "wx", mode: 0o600, flush: true });
    write(key, randomBytes(32).toString("base64") + "\n");
    write(activation, randomBytes(32).toString("hex") + "\n");
    write(file, "");
  }
  if (!checkPath(key) || !checkPath(file))
    throw Error(
      "Incomplete installation. Restore the matching data directory and key, or use an empty directory.",
    );
  for (const suffix of ["-wal", "-shm", "-journal"]) checkPath(file + suffix);
  const secret = readFileSync(key, "utf8").trim();
  const code = checkPath(activation)
    ? readFileSync(activation, "utf8").trim()
    : undefined;
  if (
    !/^[a-zA-Z0-9+/]{43}=$/.test(secret) ||
    (code !== undefined && !/^[0-9a-f]{64}$/.test(code))
  )
    throw Error("Invalid installation credentials");
  return { file, activation, secret, code };
}

function reject(status) {
  throw Object.assign(Error("Request refused"), { status });
}

function requestTarget(req, config) {
  const head = req.headersDistinct;
  for (const name of [
    "host",
    "origin",
    "accept",
    "mcp-protocol-version",
    "mcp-method",
    "mcp-name",
    "authorization",
    "cookie",
    "content-type",
    "x-forwarded-proto",
    "sec-fetch-site",
    "x-atlas-upload",
    "x-atlas-file-name",
    "x-atlas-activity",
    "x-atlas-document",
    "x-atlas-remote-images",
  ])
    if (head[name]?.length > 1) reject(400);
  if (req.headers.host?.toLowerCase() !== config.host) reject(421);
  if (config.proxy) {
    if (req.headers["x-forwarded-proto"] !== "https") reject(403);
  } else if (head["x-forwarded-proto"] || head.forwarded) reject(403);
  if (head.origin && req.headers.origin !== config.origin) reject(403);
  if (!["GET", "POST"].includes(req.method)) reject(405);
  if (
    !req.url.startsWith("/") ||
    req.url.startsWith("//") ||
    /[\\#\0-\x20]/.test(req.url)
  )
    reject(400);
  const url = URL.parse(req.url, config.origin);
  if (!url || url.origin !== config.origin) reject(400);
  if (
    req.headers["content-encoding"] &&
    req.headers["content-encoding"] !== "identity"
  )
    reject(415);
  if (
    req.method === "GET" &&
    (Number(req.headers["content-length"]) || head["transfer-encoding"])
  )
    reject(400);
  return url;
}

function limit(path) {
  if (path === "/api/upload" || path === "/api/importFile") return 25_000_000;
  if (path.startsWith("/api/")) return 13_000_000;
  if (path.startsWith("/v1/") || path === "/mcp") return 850_000;
  return 8192;
}

async function readBody(req, maximum) {
  // Check bytes actually received even without a Content-Length header.
  const chunks = [];
  let size = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.byteLength;
    if (size > maximum) reject(413);
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

function handler(config, worker, bindings, forgetCode) {
  let reserved = 0;
  return async (req, res) => {
    let reservation = 0;
    try {
      const url = requestTarget(req, config);
      const headers = new Headers();
      for (const name of [
        "accept",
        "if-none-match",
        "mcp-protocol-version",
        "mcp-method",
        "mcp-name",
        "authorization",
        "content-type",
        "cookie",
        "origin",
        "sec-fetch-site",
        "x-atlas-upload",
        "x-atlas-file-name",
        "x-atlas-activity",
        "x-atlas-document",
        "x-atlas-remote-images",
      ]) {
        if (req.headers[name] !== undefined)
          headers.set(name, req.headers[name]);
      }
      // Never use forwarding headers as a client address. Behind a proxy
      // callers share that proxy's login attempt budget.
      headers.set("cf-connecting-ip", req.socket.remoteAddress || "unknown");
      let body;
      if (req.method === "POST") {
        const maximum = limit(url.pathname);
        const length = Number(req.headers["content-length"] ?? maximum);
        if (!Number.isSafeInteger(length) || length < 0 || length > maximum)
          reject(413);
        if (reserved + length > 50_000_000) reject(503);
        reservation = length;
        reserved += length;
        body = await readBody(req, length);
        headers.set("content-length", String(body.length));
      }
      const response = await worker.fetch(
        new Request(url, { method: req.method, headers, body }),
        bindings,
      );
      if (url.pathname === "/_atlas/activate" && response.ok) forgetCode();
      res.statusCode = response.status;
      for (const [name, value] of response.headers) {
        if (
          ![
            "set-cookie",
            "connection",
            "transfer-encoding",
            "upgrade",
            "keep-alive",
          ].includes(name)
        )
          res.setHeader(name, value);
      }
      const cookies = response.headers.getSetCookie();
      if (cookies.length) res.setHeader("set-cookie", cookies);
      if (response.body) await pipeline(Readable.fromWeb(response.body), res);
      else res.end();
    } catch (error) {
      if (res.headersSent || res.destroyed) return res.destroy();
      req.resume();
      const status = [400, 403, 405, 413, 415, 421, 503].includes(error.status)
        ? error.status
        : 500;
      res.writeHead(status, {
        "Content-Type": "text/plain; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "close",
      });
      res.end("Request refused");
    } finally {
      reserved -= reservation;
    }
  };
}

// Returns an initialized, unbound server so tests can use an ephemeral port.
export async function atlasServer(config, worker) {
  worker ??= (await import("../dist/worker.mjs")).default;
  const { file, activation, secret, code } = installation(config.dataDir);
  const DB = openSQLite(file);
  const bindings = {
    DB,
    ATLAS_ORIGIN: config.origin,
    ATLAS_SESSION_IDLE_MINUTES: config.idleMinutes,
    ATLAS_LOCAL_ONLY: config.localOnly,
    ATLAS_MCP_OAUTH: config.mcpOAuth,
    ATLAS_RUNTIME: "Node.js + SQLite",
    ATLAS_KEY: secret,
    ATLAS_ACTIVATION_CODE: code,
    ATLAS_OWNER_NAME: config.ownerName,
    ATLAS_OWNER_EMAIL: config.ownerEmail,
    UNSPLASH_ACCESS_KEY: config.unsplash,
  };
  function forgetCode() {
    delete bindings.ATLAS_ACTIVATION_CODE;
    try {
      rmSync(activation, { force: true });
    } catch {
      console.warn(
        "Activation succeeded. Remove the expired activation.txt file manually.",
      );
    }
  }
  try {
    // Bootstrap before listening. Refuse an unrelated database or mismatched key.
    const check = await worker.fetch(
      new Request(config.origin + "/"),
      bindings,
    );
    await check.body?.cancel();
    if (!check.ok)
      throw Error(
        "Atlas startup failed. Check the owner settings, installation key and database.",
      );
    const pending = await DB.prepare(
      "SELECT activation FROM atlas_owner WHERE id=1",
    ).first("activation");
    if (
      pending &&
      (!code || createHash("sha256").update(code).digest("hex") !== pending)
    )
      throw Error(
        "Activation is pending. Restore the matching activation.txt file.",
      );
    if (!pending && code) forgetCode();
    const server = createServer(
      {
        requestTimeout: 120_000,
        headersTimeout: 15_000,
        maxHeaderSize: 16_384,
      },
      handler(config, worker, bindings, forgetCode),
    );
    server.maxConnections = 64;
    server.on("close", () => DB.close());
    return { server, activation: pending ? activation : null };
  } catch (error) {
    DB.close();
    throw error;
  }
}

async function main() {
  process.umask(0o077);
  const config = serverConfig();
  const { server, activation } = await atlasServer(config);
  server.on("error", (error) => {
    console.error("Could not start Atlas.", error.code || "Server error");
    server.close();
    process.exitCode = 1;
  });
  server.listen(config.port, config.bind, () => {
    console.log("Atlas is ready at", config.origin);
    if (activation)
      console.log("Read your one-time activation code from", activation);
    if (config.proxy)
      console.log("Only accept traffic from your trusted HTTPS reverse proxy.");
  });
  const stop = () => server.close();
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  main().catch((error) => {
    console.error(
      error.code === "ERR_MODULE_NOT_FOUND"
        ? "Run npm run build before starting Atlas."
        : error.message,
    );
    process.exitCode = 1;
  });
}
