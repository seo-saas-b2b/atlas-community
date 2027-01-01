import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { Readable, Writable } from "node:stream";
import { fileURLToPath } from "node:url";
import { agents } from "../worker/agents.mjs";
import { atlasTransport, runStdio } from "./mcp-stdio.mjs";

const origin = "https://atlas.test";
const protocol = "2026-07-28";
const script = fileURLToPath(new URL("mcp-stdio.mjs", import.meta.url));
const token = "synthetic-token-for-stdio-only";
const msg = (id, method, params = {}) => ({
  jsonrpc: "2.0",
  id,
  method,
  params,
});
const frame = (...args) => JSON.stringify(msg(...args)) + "\n";
const meta = {
  "io.modelcontextprotocol/protocolVersion": protocol,
  "io.modelcontextprotocol/clientCapabilities": {},
};
async function run(chunks, transport) {
  const result = [];
  const output = new Writable({
    write(chunk, encoding, done) {
      const line = chunk.toString();
      assert.ok(!line.includes(token));
      assert.equal(line.split("\n").length, 2);
      result.push(JSON.parse(line));
      done();
    },
  });
  await runStdio(
    Readable.from(chunks.map((x) => Buffer.from(x))),
    output,
    atlasTransport(origin, token, transport),
  );
  return result;
}

test("Node subprocess talks to the real handler over loopback with only JSON-RPC on stdout", async (t) => {
  const seen = [];
  let url;
  const server = createServer(async (req, res) => {
    const data = [];
    for await (const chunk of req) data.push(chunk);
    seen.push([
      req.method,
      req.url,
      req.headers.authorization,
      req.headers["mcp-method"],
      req.headers["mcp-name"],
    ]);
    const reply = await agents(
      new Request(url + req.url, {
        method: req.method,
        headers: req.headers,
        body: Buffer.concat(data),
      }),
      {
        role: "viewer",
        load: async () => ({
          data: { pages: [{ id: "p", title: "Synthetic" }] },
        }),
      },
    );
    res.writeHead(reply.status, Object.fromEntries(reply.headers));
    res.end(await reply.text());
  });
  server.listen(0, "127.0.0.1");
  t.after(() => server.close());
  await once(server, "listening");
  url = "http://127.0.0.1:" + server.address().port;
  const child = spawn(process.execPath, [script], {
    env: { ATLAS_URL: url, ATLAS_TOKEN: token },
    timeout: 10000,
  });
  let stdout = "",
    stderr = "";
  child.stdout.on("data", (chunk) => (stdout += chunk));
  child.stderr.on("data", (chunk) => (stderr += chunk));
  const closed = once(child, "close");
  child.stdin.end(
    frame(1, "initialize", { protocolVersion: "2025-11-25" }) +
      frame(undefined, "notifications/initialized") +
      frame(2, "tools/list", { _meta: meta }) +
      frame(3, "tools/call", { name: "list_pages", _meta: meta }),
  );
  const [code] = await closed;
  assert.equal(code, 0);
  assert.equal(stderr, "");
  assert.ok(!stdout.includes(token));
  const results = stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line))
    .sort((a, b) => a.id - b.id);
  assert.deepEqual(
    results.map((x) => x.id),
    [1, 2, 3],
  );
  assert.equal(results[0].result.protocolVersion, "2025-11-25");
  assert.equal(results[1].result.tools.length, 6);
  assert.equal(
    JSON.parse(results[2].result.content[0].text)[0].title,
    "Synthetic",
  );
  assert.equal(seen.length, 3);
  assert.ok(
    seen.every(
      ([method, path, auth]) =>
        method === "POST" && path === "/v1/mcp" && auth === "Bearer " + token,
    ),
  );
  assert.ok(
    seen.some((row) => row[3] === "tools/call" && row[4] === "list_pages"),
  );
});

test("Stdio refuses incomplete, oversized and invalid frames, then resumes at the next newline", async () => {
  const good = Buffer.from(frame("Café", "ping"));
  const at = good.indexOf(195) + 1;
  const called = [];
  const replies = await run(
    [
      "x".repeat(90000),
      "y".repeat(10001) + "\n",
      "{\n",
      Buffer.from([255, 10]),
      frame(undefined, "tools/call", { name: "create_page" }),
      good.subarray(0, at),
      good.subarray(at),
      frame(2, "tools/call", { name: "create_page" }).trim(),
    ],
    async (url, options) => {
      const { id } = JSON.parse(options.body);
      called.push(id);
      return Response.json({ jsonrpc: "2.0", id, result: {} });
    },
  );
  assert.deepEqual(called, ["Café"]);
  assert.deepEqual(
    replies.map((r) => r.error?.code ?? r.id),
    [-32600, -32700, -32700, -32600, "Café"],
  );
});

test("Cancellation aborts the request and a repeated ID or ninth operation cannot reach the server", async () => {
  const requested = [],
    cancelled = [];
  const transport = (url, { signal, body }) =>
    new Promise((resolve, reject) => {
      const id = JSON.parse(body).id;
      requested.push(id);
      signal.addEventListener(
        "abort",
        () => {
          cancelled.push(id);
          reject(Error("cancelled"));
        },
        { once: true },
      );
    });
  const frames = Array.from({ length: 9 }, (_, id) => frame(id, "ping"));
  frames.push(frame(1, "ping"));
  for (let id = 0; id < 8; id++)
    frames.push(frame(undefined, "notifications/cancelled", { requestId: id }));
  const replies = await run(frames, transport);
  assert.deepEqual(requested, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.deepEqual(cancelled, requested);
  assert.deepEqual(
    replies.map((r) => r.error.code),
    [-32600, -32600],
  );
});

test("Redirects, protocol mismatches, private error bodies and large responses are never forwarded", async () => {
  for (const create of [
    () => Response.redirect(origin, 302),
    () => new Response(token, { status: 401 }),
    () => Response.json({ jsonrpc: "2.0", id: 9, result: {} }),
    () => Response.json({ jsonrpc: "2.0", id: 1, result: { token } }),
    () =>
      Response.json({
        jsonrpc: "2.0",
        id: 1,
        result: { data: "a".repeat(4194304) },
      }),
    () => new Response("{}", { headers: { "Content-Length": "5000000" } }),
    () => {
      throw Error(token);
    },
  ]) {
    const [reply] = await run([frame(1, "ping")], async (url, options) => {
      assert.equal(url, origin + "/v1/mcp");
      assert.equal(options.redirect, "error");
      assert.equal(options.credentials, "omit");
      assert.ok(options.signal instanceof AbortSignal);
      return create();
    });
    assert.equal(reply.error.code, -32603);
  }
});

test("Credentials never go on the command line or into an arbitrary upstream", () => {
  for (const url of [
    "https://service.test/route",
    "http://atlas.test",
    "https://user@atlas.test",
    origin + "/",
    origin + "?token=redacted",
  ])
    assert.throws(() => atlasTransport(url, token));
  for (const url of [
    "http://localhost:8788",
    "http://127.0.0.1:8787",
    "http://[::1]:8787",
    origin,
  ])
    assert.equal(atlasTransport(url, token).maxInput, 100000);
  assert.equal(atlasTransport(origin, "amt_" + token).maxInput, 850000);
  for (const args of [[], ["--unexpected"]]) {
    const child = spawnSync(process.execPath, [script, ...args], {
      env: {
        ATLAS_URL: args.length ? origin : "http://atlas.test",
        ATLAS_TOKEN: token,
      },
      encoding: "utf8",
    });
    assert.equal(child.status, 1);
    assert.equal(child.stdout, "");
    assert.ok(!child.stderr.includes(token));
  }
});
