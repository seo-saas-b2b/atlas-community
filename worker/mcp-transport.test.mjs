import test from "node:test";
import assert from "node:assert/strict";
import { agents } from "./agents.mjs";
import { protocols, release } from "./agent_contract.mjs";
import { notionTools } from "./notion-mcp.mjs";
import { checkConnection, readPages } from "../scripts/read-pages.mjs";

const origin = "https://atlas.example.test";
const protocol = "2026-07-28";
const prefix = "io.modelcontextprotocol/";
const marker = "fictional-client-name";
const serverInfo = { name: "atlas", version: release };
const token = "fictional-test-credential";
const fixture = () => {
  const calls = [];
  const ctx = {
    role: "viewer",
    async load() {
      calls.push("load");
      return { data: { pages: [{ id: "p", title: "Test page" }] }, version: 3 };
    },
    async save() {
      calls.push("save");
      return 4;
    },
  };
  return { ctx, calls };
};
const message = (method, params = {}) => ({
  jsonrpc: "2.0",
  method,
  id: "req-1",
  params,
});
function modern(method, params = {}) {
  return {
    body: message(method, {
      _meta: {
        [prefix + "protocolVersion"]: protocol,
        [prefix + "clientCapabilities"]: {},
        [prefix + "clientInfo"]: { name: marker, version: "1" },
      },
      ...params,
    }),
    headers: {
      "Mcp-Method": method,
      "MCP-Protocol-Version": protocol,
      ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}),
    },
  };
}
async function send(ctx, { body, headers }, status = 200, path = "/v1/mcp") {
  const response = await agents(
    new Request(origin + path, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    ctx,
  );
  assert.equal(response.status, status);
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.equal(response.headers.get("mcp-session-id"), null);
  const text = await response.text();
  assert.ok(!text.includes(marker));
  if (status === 202) return assert.equal(text, "");
  const reply = JSON.parse(text);
  if (status === 403) return reply;
  assert.equal(reply.jsonrpc, "2.0");
  if (typeof body?.id === "string" || Number.isSafeInteger(body?.id))
    assert.equal(reply.id, body.id);
  return reply;
}

for (const path of ["/v1/mcp", "/mcp"]) {
  test(
    path +
      " supports modern discovery, tools and ping without a protocol session",
    async () => {
      const { ctx, calls } = fixture();
      for (const method of ["server/discover", "tools/list", "ping"]) {
        const { result } = await send(ctx, modern(method), 200, path);
        assert.equal(result.resultType, "complete");
        assert.deepEqual(result._meta[prefix + "serverInfo"], serverInfo);
        if (method === "server/discover") {
          assert.deepEqual(result.supportedVersions, protocols);
          assert.deepEqual(result.capabilities, { tools: {} });
          assert.match(result.instructions, /read-only/);
        }
        if (method === "tools/list") {
          assert.equal(result.tools.length, 6);
          assert.ok(result.tools.every((t) => t.annotations.readOnlyHint));
        }
      }
      const missing = await send(ctx, modern("resources/list"), 404, path);
      assert.equal(missing.error.code, -32601);
      const notAllowed = await send(
        ctx,
        modern("tools/call", {
          name: "update_page",
          arguments: { id: "p", title: "New" },
        }),
        200,
        path,
      );
      assert.equal(notAllowed.error.code, -32602);
      assert.deepEqual(calls, []);
      const request = modern("tools/call", { name: "list_pages" });
      request.headers["Mcp-Name"] = "=?base64?" + btoa("list_pages") + "?=";
      request.body.id = 0;
      delete request.body.params._meta[prefix + "clientInfo"];
      const { result } = await send(ctx, request, 200, path);
      assert.equal(result.resultType, "complete");
      assert.equal(JSON.parse(result.content[0].text)[0].title, "Test page");
      assert.deepEqual(calls, ["load"]);
    },
  );

  test(
    path +
      " keeps handshake clients, empty notifications and stateless GET behavior",
    async () => {
      const { ctx, calls } = fixture();
      for (const protocolVersion of protocols.slice(1)) {
        const init = await send(
          ctx,
          { body: message("initialize", { protocolVersion }) },
          200,
          path,
        );
        assert.deepEqual(init.result.serverInfo, serverInfo);
        assert.equal(init.result.protocolVersion, protocolVersion);
        const headers = { "MCP-Protocol-Version": protocolVersion };
        await send(
          ctx,
          {
            headers,
            body: { jsonrpc: "2.0", method: "notifications/initialized" },
          },
          202,
          path,
        );
        const ping = await send(
          ctx,
          { headers, body: message("ping") },
          200,
          path,
        );
        assert.deepEqual(ping.result, {});
      }
      const fallback = await send(
        ctx,
        { body: message("initialize", { protocolVersion: "2024-11-05" }) },
        200,
        path,
      );
      assert.equal(fallback.result.protocolVersion, "2025-11-25");
      const result = await agents(new Request(origin + path), ctx);
      assert.equal(result.status, 405);
      assert.equal(result.headers.get("allow"), "POST");
      assert.deepEqual(calls, []);
    },
  );
}

test("Negotiation failures include supported dates and no untrusted metadata", async () => {
  const { ctx, calls } = fixture();
  const next = modern("tools/list");
  next.headers["MCP-Protocol-Version"] = "2030-01-01";
  next.body.params._meta[prefix + "protocolVersion"] = "2030-01-01";
  const { error } = await send(ctx, next, 400);
  assert.equal(error.code, -32022);
  assert.deepEqual(error.data, {
    supported: protocols,
    requested: "2030-01-01",
  });
  const missing = modern("tools/list");
  delete missing.body.params._meta[prefix + "clientCapabilities"];
  assert.equal((await send(ctx, missing, 400)).error.code, -32602);
  const legacy = {
    body: message("ping"),
    headers: { "MCP-Protocol-Version": marker },
  };
  assert.equal((await send(ctx, legacy, 400)).error.code, -32020);
  assert.deepEqual(calls, []);
});

test("Encoded MCP names preserve exact UTF-8 text", async () => {
  const { ctx, calls } = fixture();
  for (const prefixBytes of [[0xef, 0xbb, 0xbf], [0xff]]) {
    const encoded = btoa(String.fromCharCode(...prefixBytes) + "list_pages");
    const req = modern("tools/call", { name: "list_pages" });
    req.headers["Mcp-Name"] = "=?base64?" + encoded + "?=";
    assert.equal((await send(ctx, req, 400)).error.code, -32020);
  }
  assert.deepEqual(calls, []);
});

test("Inconsistent transport metadata is rejected before workspace or import processing", async () => {
  const { ctx, calls } = fixture();
  ctx.role = "editor";
  const sample = modern("tools/call", {
    name: "create_page",
    arguments: { title: "Sample" },
  });
  for (const key of ["MCP-Protocol-Version", "Mcp-Method", "Mcp-Name"]) {
    for (const value of [undefined, marker]) {
      const request = structuredClone(sample);
      if (value) request.headers[key] = value;
      else delete request.headers[key];
      assert.equal((await send(ctx, request, 400)).error.code, -32020);
    }
  }
  const mismatched = structuredClone(sample);
  mismatched.headers["Mcp-Name"] = "=?base64?~?=";
  assert.equal((await send(ctx, mismatched, 400)).error.code, -32020);
  const originCheck = structuredClone(sample);
  originCheck.headers.Origin = "https://other.example.test";
  await send(ctx, originCheck, 403);
  ctx.migration = { tools: notionTools, call: () => calls.push("import") };
  const staged = modern("tools/call", { name: "notion_stage" });
  staged.headers["Mcp-Method"] = "ping";
  assert.equal((await send(ctx, staged, 400)).error.code, -32020);
  assert.deepEqual(calls, []);
});

test("Only valid request IDs and parameters can invoke tools", async () => {
  const { ctx, calls } = fixture();
  ctx.role = "editor";
  const request = modern("tools/call", {
    name: "create_page",
    arguments: { title: "Synthetic" },
  });
  for (const id of [null, undefined, true, {}, 1.5, []]) {
    const attempt = structuredClone(request);
    attempt.body.id = id;
    const { error } = await send(ctx, attempt, 400);
    assert.equal(error.code, -32600);
  }
  for (const params of [null, [], { _meta: "wrong" }]) {
    const { error } = await send(
      ctx,
      { body: message("tools/list", params) },
      400,
    );
    assert.equal(error.code, -32602);
  }
  assert.equal((await send(ctx, { body: "{" }, 400)).error.code, -32700);
  assert.equal(
    (await send(ctx, { body: message("notifications/initialized") }, 400)).error
      .code,
    -32600,
  );
  assert.deepEqual(calls, []);
  const result = await send(ctx, request);
  assert.equal(JSON.parse(result.result.content[0].text).version, 4);
  assert.deepEqual(calls, ["load", "save"]);
});

test("Execution errors remain distinguishable from redacted infrastructure failures", async () => {
  const { ctx } = fixture();
  const request = modern("tools/call", {
    name: "get_page",
    arguments: { id: "absent" },
  });
  const unavailable = await send(ctx, request);
  assert.equal(unavailable.result.isError, true);
  assert.equal(unavailable.result.resultType, "complete");
  ctx.load = async () => {
    throw Object.assign(new Error(marker), { status: 503 });
  };
  const internal = await send(ctx, request);
  assert.equal(internal.error.code, -32603);
  const rest = await agents(
    new Request(origin + "/v1/list_pages", { method: "POST", body: "{}" }),
    ctx,
  );
  assert.equal(rest.status, 503);
  assert.deepEqual(await rest.json(), { error: "Internal error." });
});

test("Connection check displays bounded metadata for each grant without fetching a single page", async () => {
  const { ctx, calls } = fixture();
  const checked = [];
  const transport = (url, opts) => {
    const req = new Request(url, opts);
    assert.equal(req.url, origin + "/v1/mcp");
    assert.equal(req.headers.get("authorization"), "Bearer " + token);
    assert.equal(req.redirect, "error");
    checked.push(req.headers.get("Mcp-Method"));
    return agents(req, ctx);
  };
  for (const [role, readTools, writeTools] of [
    ["viewer", 6, 0],
    ["editor", 6, 6],
    ["import", 2, 2],
  ]) {
    ctx.role = role;
    if (role === "import")
      ctx.migration = { tools: notionTools, call: () => calls.push("import") };
    const summary = await checkConnection(origin, token, transport);
    assert.deepEqual(summary, {
      version: release,
      protocol,
      readTools,
      writeTools,
    });
    assert.deepEqual(checked.splice(0), [
      "server/discover",
      "ping",
      "tools/list",
    ]);
  }
  await assert.rejects(readPages(origin, token, transport), /unavailable/);
  assert.deepEqual(calls, []);
  delete ctx.migration;
  ctx.role = "viewer";
  assert.equal((await readPages(origin, token, transport))[0].id, "p");
  assert.deepEqual(calls, ["load"]);
});

test("Connection check refuses redirects, incoherent replies and unknown endpoints", async () => {
  for (const unsafe of [
    "http://atlas.example.test",
    origin + "/app",
    "https://user@atlas.example.test",
  ])
    await assert.rejects(
      checkConnection(unsafe, token, () => assert.fail()),
      /exact HTTPS origin/,
    );
  await assert.rejects(
    checkConnection(origin, token, async () => Response.redirect(origin, 302)),
    /HTTP 302/,
  );
  await assert.rejects(
    checkConnection(origin, token, async () =>
      Response.json({ jsonrpc: "2.0", id: 9, result: {} }),
    ),
    /rejected server\/discover/,
  );
});

test("Page lists avoid row inspection and searches stop at fifty matching pages", async () => {
  const { ctx } = fixture();
  const pages = Array.from({ length: 50 }, (_, i) => ({
    id: String(i),
    title: "Match",
  }));
  pages.push({
    id: "db",
    title: "Other",
    get db() {
      throw Error("Unexpected row materialization");
    },
  });
  ctx.load = async () => ({ data: { pages } });
  const request = modern("tools/call", { name: "list_pages" });
  const listed = await send(ctx, request);
  assert.equal(JSON.parse(listed.result.content[0].text).length, 51);
  pages.pop();
  pages.push({
    id: "last",
    title: "Other",
    get html() {
      throw Error("Unexpected page read");
    },
  });
  const found = await send(
    ctx,
    modern("tools/call", { name: "search", arguments: { query: "match" } }),
  );
  assert.equal(JSON.parse(found.result.content[0].text).length, 50);
});
