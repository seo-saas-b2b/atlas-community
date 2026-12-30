import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  existsSync,
} from "node:fs";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { randomBytes } from "node:crypto";
import { compile } from "../cloudflare/build.mjs";
import { openSQLite } from "./sqlite.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";

test("SQLite executes lazy D1 statements, RETURNING and atomic batches", async (t) => {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  const insert = db.prepare(
    "INSERT INTO sample(id,name) VALUES(?,?) RETURNING id",
  );
  const [create, first, query] = await db.batch([
    db.prepare("CREATE TABLE sample(id INTEGER PRIMARY KEY, name TEXT)"),
    insert.bind(1, "First"),
    db.prepare("SELECT name FROM sample"),
  ]);
  assert.equal(create.meta.changes, 0);
  assert.deepEqual(first.results, [{ id: 1 }]);
  assert.equal(first.meta.changes, 1);
  assert.deepEqual(query.results, [{ name: "First" }]);
  assert.equal(query.meta.changes, 0);
  await assert.rejects(
    db.batch([insert.bind(2, "Second"), insert.bind(1, "Conflict")]),
  );
  assert.equal(
    await db.prepare("SELECT * FROM sample WHERE id=?").bind(2).first(),
    null,
  );
  const rename = await db
    .prepare("UPDATE sample SET name=? WHERE id=?")
    .bind("Final", 1)
    .run();
  assert.equal(rename.meta.changes, 1);
  assert.equal(await db.prepare("SELECT * FROM sample").first("name"), "Final");
  assert.deepEqual((await db.prepare("SELECT * FROM sample").all()).results, [
    { id: 1, name: "Final" },
  ]);
});

test("HTTP is loopback-only, container mode requires an explicit HTTPS origin", () => {
  assert.equal(serverConfig({}).bind, "127.0.0.1");
  assert.equal(
    serverConfig({ ATLAS_PORT: "9123" }).origin,
    "http://127.0.0.1:9123",
  );
  assert.equal(
    serverConfig({ ATLAS_CONTAINER: "1", ATLAS_ORIGIN: "https://atlas.test" })
      .bind,
    "0.0.0.0",
  );
  assert.throws(() => serverConfig({ ATLAS_CONTAINER: "1" }));
  assert.throws(() => serverConfig({ ATLAS_PORT: "65536" }));
  for (const origin of [
    "http://localhost:8000",
    "http://atlas.test",
    "https://atlas.test/",
    "https://atlas.test/page",
    "https://name@atlas.test",
    "null",
  ]) {
    assert.throws(() => serverConfig({ ATLAS_ORIGIN: origin }));
  }
});

async function start(config, worker) {
  const { server, activation } = await atlasServer(config, worker);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  const close = () => new Promise((resolve) => server.close(resolve));
  async function send(path, body, extra = {}, expected = 200) {
    const post = body !== undefined;
    const headers = {
      host: config.host,
      ...(config.proxy ? { "x-forwarded-proto": "https" } : {}),
      ...(post
        ? { "content-type": "application/json", origin: config.origin }
        : {}),
      ...extra,
    };
    const data = await new Promise((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port,
          path,
          method: post ? "POST" : "GET",
          headers,
        },
        (res) => {
          const chunks = [];
          res.on("data", (c) => chunks.push(c));
          res.on("end", () =>
            resolve({
              status: res.statusCode,
              headers: res.headers,
              bytes: Buffer.concat(chunks),
            }),
          );
          res.on("error", reject);
        },
      );
      req.on("error", reject);
      if (post) req.write(Buffer.isBuffer(body) ? body : JSON.stringify(body)); // Exercise chunked transport.
      req.end();
    });
    assert.equal(data.status, expected, path + " returned " + data.status);
    return data;
  }
  const json = async (...args) =>
    JSON.parse((await send(...args)).bytes.toString());
  return { send, json, activation, close };
}

test("Node serves the compiled app privately, persists pages and files, and rejects unsafe transport", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "atlas-node-"));
  const file = join(root, "worker.mjs");
  const dir = join(root, "data");
  const config = serverConfig({
    ATLAS_DATA_DIR: dir,
    ATLAS_ORIGIN: "https://atlas.test",
  });
  let runtime;
  t.after(async () => {
    await runtime?.close();
    rmSync(root, { recursive: true, force: true });
  });
  await compile(config.origin, file);
  const worker = (await import(pathToFileURL(file))).default;
  runtime = await start(config, worker);
  const { send, json, activation } = runtime;
  const code = readFileSync(activation, "utf8").trim();
  const key = readFileSync(join(dir, "atlas.key"), "utf8");
  if (process.platform !== "win32") {
    for (const path of [
      dir,
      activation,
      join(dir, "atlas.key"),
      join(dir, "atlas.sqlite"),
    ])
      assert.equal(statSync(path).mode & 0o077, 0);
  }
  assert.match(code, /^[a-f0-9]{64}$/);
  assert.equal((await json("/release.json")).runtime, "Node.js + SQLite");
  const login = (await send("/")).bytes.toString();
  assert.ok(!login.includes(code) && !login.includes(key.trim()));
  assert.match(login, /name="atlas-setup" content="yes"/);
  await send("/", undefined, { host: "outside.test" }, 421);
  await send("/", undefined, { "x-forwarded-proto": "http" }, 403);
  await send("//outside.test/anything", undefined, {}, 400);
  await send("https://outside.test/anything", undefined, {}, 400);
  await send("/api/me", {}, { "x-user-id": "owner" }, 401);
  await send("/_atlas/activate", { large: "x".repeat(9000) }, {}, 413);
  await send("/api/load", {}, { "content-encoding": "gzip" }, 415);
  const password = randomBytes(32).toString("hex");
  await send(
    "/_atlas/activate",
    { code, password },
    { origin: "https://outside.test" },
    403,
  );
  const success = await send("/_atlas/activate", { code, password });
  assert.equal(existsSync(activation), false);
  const cookie = success.headers["set-cookie"][0];
  assert.match(cookie, /^__Host-atlas=/);
  assert.match(cookie, /Secure; HttpOnly/);
  const session = { cookie: cookie.split(";")[0] };
  assert.match(
    (await send("/", undefined, session)).bytes.toString(),
    /data-cloud="direct"/,
  );
  const id = "workspace";
  const { data, version, accessVersion } = await json(
    "/api/load",
    { id },
    session,
  );
  data.pages[0].html = "<p>" + "Synthetic example. ".repeat(512) + "</p>";
  const update = { id, version, accessVersion, data };
  await json("/api/save", update, session);
  await send("/api/save", update, session, 409);
  const fileData = Buffer.alloc(800_001, 7);
  const result = await json(
    "/api/upload?id=workspace&pid=home&name=example.bin",
    fileData,
    {
      ...session,
      "content-type": "application/octet-stream",
      "x-atlas-upload": "1",
    },
  );
  await send(result.url, undefined, {}, 401);
  const token = await json(
    "/api/agent",
    { id, role: "viewer", pageId: "home", days: 7, label: "Sample" },
    session,
  );
  await runtime.close();
  runtime = await start(config, worker);
  assert.equal(runtime.activation, null);
  assert.equal(readFileSync(join(dir, "atlas.key"), "utf8"), key);
  assert.deepEqual(
    (await runtime.json("/api/load", { id }, session)).data.pages,
    data.pages,
  );
  assert.deepEqual(
    (await runtime.send(result.url, undefined, session)).bytes,
    fileData,
  );
  const mcp = await runtime.json(
    "/v1/mcp",
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "list_pages", arguments: {} },
    },
    { authorization: "Bearer " + token.token },
  );
  assert.equal(JSON.parse(mcp.result.content[0].text)[0].id, "home");
  await runtime.send("/_atlas/logout", {}, session);
  await runtime.send("/api/me", {}, session, 401);
  // A client cannot bypass the bucket by changing forwarding headers.
  for (let n = 0; n < 10; n++) {
    await runtime.send(
      "/_atlas/login",
      { password: "0".repeat(64) },
      {
        "cf-connecting-ip": "192.0.2." + n,
        "x-forwarded-for": "192.0.2." + n,
      },
      n < 9 ? 401 : 429,
    );
  }
  await runtime.close();
  runtime = undefined;
  const local = serverConfig({ ATLAS_DATA_DIR: join(root, "local") });
  runtime = await start(local, worker);
  await runtime.send("/", undefined, { "x-forwarded-proto": "https" }, 403);
  const localCode = readFileSync(runtime.activation, "utf8").trim();
  assert.notEqual(localCode, code);
  const response = await runtime.send("/_atlas/activate", {
    code: localCode,
    password,
  });
  assert.match(response.headers["set-cookie"][0], /^atlas-local-8787=/);
  rmSync(join(dir, "atlas.key"));
  await assert.rejects(atlasServer(config, worker), /Incomplete installation/);
  assert.equal(existsSync(join(dir, "atlas.key")), false);
  writeFileSync(join(dir, "atlas.key"), key, { mode: 0o600 });
});
