import { syntheticVault, testLegacy } from "./legacy-smoke.mjs";
import { testVercel } from "./libsql-smoke.mjs";
import { checkArchiveImport } from "./archive-smoke.mjs";
import { checkMcpImport } from "./mcp-import-smoke.mjs";
import { readPages, checkConnection } from "./read-pages.mjs";
// Run the actual compiled Worker against disposable D1 storage, with no external requests.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, cpSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomBytes, pbkdf2Sync } from "node:crypto";
import { Script } from "node:vm";
import { runtime } from "./local.mjs";
import { frontend } from "../cloudflare/frontend.mjs";
import { release } from "../worker/agent_contract.mjs";
import { JSDOM } from "jsdom";

const origin = "https://atlas.test",
  code = randomBytes(32).toString("hex");
const credentials = {
  ATLAS_ORIGIN: origin,
  ATLAS_KEY: randomBytes(32).toString("base64"),
  ATLAS_ACTIVATION_CODE: code,
};
const sandbox = mkdtempSync(join(tmpdir(), "atlas-smoke-"));
const start = (folder = "db", bindings = credentials) =>
  runtime({
    file: "dist/worker.mjs",
    bindings,
    persist: join(sandbox, folder),
  });
let mf = start();
async function request(path, body, headers = {}, expected = 200) {
  const post = body !== undefined;
  const res = await mf.dispatchFetch(origin + path, {
    method: post ? "POST" : "GET",
    headers: {
      ...(post ? { origin, "content-type": "application/json" } : {}),
      ...headers,
    },
    body: post
      ? typeof body === "string"
        ? body
        : JSON.stringify(body)
      : undefined,
  });
  assert.equal(res.status, expected, path + " returned " + res.status);
  assert.equal(res.headers.get("x-atlas-release"), release);
  return res;
}
const json = async (...args) => (await request(...args)).json();
const session = (res) => {
  const cookie = res.headers.get("set-cookie");
  assert.ok(cookie?.includes("Secure") && cookie.includes("HttpOnly"));
  return { cookie: cookie.split(";")[0] };
};
const id = "workspace";
let auth;
const api = (action, body = {}, status = 200) =>
  json("/api/" + action, { id, ...body }, auth, status);
const mcp = async (headers, name, args = {}) => {
  const response = await json(
    "/v1/mcp",
    {
      jsonrpc: "2.0",
      method: "tools/call",
      id: 2,
      params: { name, arguments: args },
    },
    headers,
  );
  assert.ok(response.result && !response.result.isError, name);
  return JSON.parse(response.result.content[0].text);
};
async function browser() {
  const source = await (await request("/", undefined, auth)).text();
  const assets = {};
  for (const path of Object.keys(frontend())) {
    const value = await (await request(path, undefined, auth)).text();
    assert.ok(value.trim());
    if (path.endsWith(".js")) new Script(value, { filename: path });
    assets[path] = value;
  }
  assert.match(source, /data-cloud="direct"/);
  const { window: w } = new JSDOM(source, {
    url: origin,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  const writes = [];
  try {
    Object.assign(w, {
      structuredClone,
      TextEncoder,
      TextDecoder,
      File,
      Blob,
      Response,
      DecompressionStream,
      ReadableStream,
    });
    Object.defineProperty(w.crypto, "subtle", { value: crypto.subtle });
    w.HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    w.HTMLDialogElement.prototype.close = function () {
      this.open = false;
    };
    w.matchMedia = () => ({ matches: false, addEventListener() {} });
    w.ResizeObserver = class {
      observe() {}
      disconnect() {}
    };
    w.HTMLElement.prototype.scrollTo = () => {};
    w.HTMLElement.prototype.scrollIntoView = () => {};
    w.fetch = async (path, options = {}) => {
      assert.match(path, /^\/api\//);
      if (path === "/api/save") writes.push(path);
      return request(path, JSON.parse(options.body), auth);
    };
    w.eval(assets["/theme.js"]);
    w.eval(assets["/atlas-ui.js"] + "\n" + assets["/app.js"]);
    for (
      let i = 0;
      i < 300 && !w.document.querySelector("#body.notion-editor");
      i++
    )
      await new Promise((r) => setTimeout(r, 15));
    assert.ok(
      w.document.querySelector("#body.notion-editor"),
      "The owner should land in an editable page",
    );
    assert.ok(
      w.document
        .querySelector("header .atlas-version")
        ?.textContent.includes(release),
    );
    assert.equal(w.document.documentElement.lang, "en");
    assert.ok(
      w.document.querySelector(".home-tips"),
      "Blank home should offer onboarding",
    );
    assert.ok(w.document.querySelector('.home-tips [data-a="agents"]'));
    assert.deepEqual(writes, []);
    await checkArchiveImport({ w, api, request, auth });
  } finally {
    w.close();
  }
}
try {
  assert.equal((await json("/release.json")).version, release);
  const spec = await json("/openapi.json");
  assert.deepEqual(spec.security, [{ BearerAuth: [] }]);
  assert.equal(spec.info.version, release);
  const landing = await (await request("/")).text();
  assert.match(landing, /name="atlas-setup" content="yes"/);
  assert.ok(
    !landing.includes(code) && !landing.includes(credentials.ATLAS_KEY),
  );
  assert.ok(
    landing.includes(origin + "/atlas-card.png") &&
      !landing.includes("atlas-origin.invalid"),
  );
  const salt = /name="atlas-salt" content="([^"]+)"/.exec(landing)[1];
  const password = pbkdf2Sync(
    randomBytes(32),
    salt,
    600000,
    32,
    "sha256",
  ).toString("hex");
  for (const route of ["/v1/mcp", "/mcp"]) {
    const unsupported = await request(route, undefined, {}, 405);
    assert.equal(unsupported.headers.get("allow"), "POST");
    assert.equal(unsupported.headers.get("cache-control"), "private, no-store");
  }
  await request("/app.js", undefined, {}, 401);
  await request("/vault.js", undefined, {}, 401);
  await request("/api/vault", { account: "owner" }, {}, 401);
  await request("/api/load", { id }, { "X-User-Id": "owner" }, 401);
  await request(
    "/_atlas/activate",
    { code, password },
    { origin: "https://other.invalid" },
    403,
  );
  auth = session(await request("/_atlas/activate", { code, password }));
  await request("/_atlas/activate", { code, password }, {}, 401);
  await request("/_atlas/logout", {}, auth);
  await request("/api/me", {}, auth, 401);
  auth = session(await request("/_atlas/login", { password }));
  const privatePage = await request("/", undefined, auth);
  assert.equal(privatePage.headers.get("etag"), null);
  for (const file of [
    "/style.css",
    "/theme.js",
    "/app.js",
    "/atlas-ui.js",
    "/vault.js",
  ]) {
    const asset = await request(file, undefined, auth);
    const tag = asset.headers.get("etag");
    assert.match(tag, /^W\/"[a-f0-9]{64}"$/);
    assert.equal(
      asset.headers.get("cache-control"),
      "private, no-cache, must-revalidate",
    );
    assert.ok((await asset.text()).length > 0);
    const validator = { "if-none-match": tag };
    const cached = await request(
      file,
      undefined,
      { ...auth, ...validator },
      304,
    );
    assert.equal(await cached.text(), "");
    assert.equal(cached.headers.get("etag"), tag);
    const denied = await request(file, undefined, validator, 401);
    assert.match(denied.headers.get("cache-control"), /no-store/);
    assert.equal(denied.headers.get("etag"), null);
    const changed = await request(file, undefined, {
      ...auth,
      "if-none-match": 'W/"previous"',
    });
    assert.equal(changed.headers.get("etag"), tag);
  }
  const policy = privatePage.headers.get("content-security-policy");
  assert.match(policy, /img-src 'self' blob: data:$/);
  assert.match(policy, /frame-src 'none'/);
  assert.match(policy, /connect-src 'self'/);
  for (const [k, v] of Object.entries({
    "cache-control": "private, no-store",
    "cross-origin-resource-policy": "same-origin",
    "cross-origin-opener-policy": "same-origin",
    "referrer-policy": "no-referrer",
    "x-dns-prefetch-control": "off",
  }))
    assert.equal(privatePage.headers.get(k), v);
  assert.equal((await api("session")).userId, (await api("me")).user.id);
  await request("/api/imagePrivacy", {}, {}, 401);
  await request("/api/imagePrivacy", {}, auth, 403);
  await request(
    "/api/version",
    { id },
    { ...auth, "sec-fetch-site": "cross-site" },
    403,
  );
  await api("photos", { query: "Fictional example" }, 403);
  await api("calm", { prompt: "summarise", text: "fictional" }, 403);
  await api("calm", { prompt: "", text: "fictional", reviewed: true }, 400);
  const consent = await request(
    "/api/imagePrivacy",
    {},
    {
      ...auth,
      "x-atlas-remote-images": "allow",
    },
    204,
  );
  const scoped = {
    cookie:
      auth.cookie + "; " + consent.headers.get("set-cookie").split(";")[0],
  };
  const opted = await request("/index.html", undefined, scoped);
  assert.match(opted.headers.get("content-security-policy"), /data: https:$/);
  assert.match(await opted.text(), /name="atlas-remote-images" content="on"/);
  const isolated = await request("/", undefined, auth);
  assert.equal(isolated.headers.get("content-security-policy"), policy);
  assert.match(
    await isolated.text(),
    /name="atlas-remote-images" content="off"/,
  );
  console.log(
    "OK · private response policy, session isolation and outbound consent",
  );
  const state = await api("load");
  assert.equal(state.role, "owner");
  assert.deepEqual(
    state.data.pages.map((p) => p.id),
    ["home"],
  );
  await browser();
  for (const action of [
    "invite",
    "join",
    "public",
    "share",
    "publicStatus",
    "requestAccess",
    "reviewRequest",
  ])
    await request("/api/" + action, { id }, auth, 403);
  console.log(
    "OK · clean D1, activation, session isolation, owner UI and private defaults",
  );
  const body = {
    id,
    version: state.version,
    accessVersion: state.accessVersion,
    data: state.data,
  };
  body.data.pages[0].html = '<p data-bg="violet"><strong>Example</strong></p>';
  body.data.pages.push({
    id: "projects",
    title: "Projects",
    db: {
      properties: [],
      rows: [{ id: "sample", title: "Prototype", fields: {} }],
    },
  });
  await api("save", body);
  await api("save", body, 409);
  const media = await json(
    "/api/upload?id=workspace&pid=home",
    "Synthetic file",
    {
      ...auth,
      "content-type": "text/plain",
      "X-Atlas-Upload": "1",
      "X-Atlas-File-Name": "R%C3%A9sum%C3%A9.txt",
    },
  );
  assert.equal(media.name, "Résumé.txt");
  await request(media.url, undefined, {}, 401);
  await request(
    media.url,
    undefined,
    { ...auth, "sec-fetch-site": "cross-site" },
    403,
  );
  assert.equal(
    await (await request(media.url, undefined, auth)).text(),
    "Synthetic file",
  );
  const after = await api("load");
  assert.equal(after.version, state.version + 1);
  const account = (await api("session")).userId;
  const empty = await request("/api/vault", { account }, auth);
  assert.equal(empty.headers.get("cache-control"), "private, no-store");
  assert.deepEqual(await empty.json(), { record: null });
  const first = await syntheticVault(account);
  await request(
    "/api/vault",
    first.write,
    { ...auth, origin: "https://other.invalid" },
    403,
  );
  await request(
    "/api/vault",
    first.write,
    { ...auth, "sec-fetch-site": "cross-site" },
    403,
  );
  await request("/api/vault", first.write, auth);
  await first.verify(await request("/api/vault", { account }, auth));
  const saved = await syntheticVault(account, 2, true);
  await request("/api/vault", saved.write, auth);
  await request("/api/vault", first.write, auth, 409);
  assert.ok(
    !JSON.stringify(await api("load")).includes(
      saved.write.record.payload.slice(0, 128),
    ),
  );
  assert.equal((await api("load")).version, after.version);
  const token = await api("agent", {
    role: "viewer",
    pageId: "projects",
    days: 7,
    label: "Smoke",
  });
  const headers = { authorization: "Bearer " + token.token };
  await request("/api/vault", { account }, headers, 401);
  await request("/api/vault", { account }, { ...auth, ...headers }, 403);
  await request("/api/vault", first.write, { ...auth, ...headers }, 403);
  const discovery = await json(
    "/v1/mcp",
    { id: 12, jsonrpc: "2.0", method: "tools/list" },
    headers,
  );
  assert.ok(
    discovery.result.tools.every((tool) => !tool.name.includes("vault")),
  );
  assert.ok(!Object.keys(spec.paths).some((path) => path.includes("vault")));
  const checkGrant = (token) =>
    checkConnection(origin, token, (url, opts) => mf.dispatchFetch(url, opts));
  assert.deepEqual(await checkGrant(token.token), {
    version: release,
    protocol: "2026-07-28",
    readTools: 6,
    writeTools: 0,
  });
  const listed = await mcp(
    { ...headers, "Mcp-Name": "=?base64?" + btoa("list_pages") + "?=" },
    "list_pages",
  );
  const example = await readPages(origin, token.token, (url, opts) =>
    mf.dispatchFetch(url, opts),
  );
  assert.deepEqual(example, listed);
  assert.deepEqual(
    listed.map((p) => p.id),
    ["projects"],
  );
  assert.equal(
    (await mcp(headers, "get_page", { id: "sample" })).title,
    "Prototype",
  );
  await request("/v1/get_page", { id: "home" }, headers, 404);
  await request(
    "/v1/update_page",
    { id: "projects", title: "Blocked" },
    headers,
    403,
  );
  await checkMcpImport({
    api,
    request,
    json,
    mcp,
    auth,
    reader: headers,
    checkGrant,
  });
  const [entry] = await api("keys");
  assert.ok(entry.lastUsed > 0 && !entry.expiringSoon);
  const narrow = await api("agent", {
    scope: "database",
    role: "editor",
    pageId: "projects",
    days: 1,
  });
  assert.equal(narrow.scope, "database");
  assert.deepEqual(await checkGrant(narrow.token), {
    version: release,
    protocol: "2026-07-28",
    readTools: 6,
    writeTools: 2,
  });
  const currentGrant = async () =>
    (await api("keys")).find((g) => g.scope === "database");
  const unopened = await currentGrant();
  assert.equal(unopened.lastUsed, null);
  assert.equal(unopened.expiringSoon, true);
  const narrowHeaders = { authorization: "Bearer " + narrow.token };
  assert.deepEqual(
    (await mcp(narrowHeaders, "list_pages")).map((p) => p.id),
    ["projects"],
  );
  assert.ok((await currentGrant()).lastUsed > 0);
  await api("unkey", { hash: unopened.hash });
  await request("/v1/list_pages", {}, narrowHeaders, 401);
  const limited = await api("agent", {
    scope: "database",
    role: "editor",
    pageId: "projects",
    writeFields: ["status"],
  });
  const limitedHeaders = { authorization: "Bearer " + limited.token };
  assert.equal((await checkGrant(limited.token)).writeTools, 1);
  assert.deepEqual((await mcp(limitedHeaders, "get_schema", { id: "projects" })).writeFields, ["status"]);
  await request("/v1/add_row", { id: "projects", row: { title: "Not approved" } }, limitedHeaders, 403);
  const restricted = await currentGrant();
  assert.deepEqual(restricted.writeFields, ["status"]);
  await api("unkey", { hash: restricted.hash });
  await request("/v1/list_pages", {}, limitedHeaders, 401);
  const reader = await api("agent", {
    scope: "database-columns",
    role: "viewer",
    pageId: "projects",
    readFields: ["status"],
  });
  const readerHeaders = { authorization: "Bearer " + reader.token };
  assert.equal((await checkGrant(reader.token)).writeTools, 0);
  const readerSchema = await mcp(readerHeaders, "get_schema", { id: "projects" });
  assert.deepEqual(readerSchema.readFields, ["status"]);
  assert.equal(readerSchema.views, undefined);
  const filteredRows = await mcp(readerHeaders, "list_rows", { id: "projects" });
  assert.ok(filteredRows.length > 0);
  for (const item of filteredRows)
    assert.ok(Object.keys(item).every((key) => key === "id" || key === "status"));
  await request("/v1/add_row", { id: "projects", row: { title: "Forbidden" } }, readerHeaders, 403);
  const issued = await currentGrant();
  assert.deepEqual(issued.readFields, ["status"]);
  await api("unkey", { hash: issued.hash });
  await request("/v1/list_pages", {}, readerHeaders, 401);
  const concurrent = await api("agent", {
    label: "Concurrent",
    role: "viewer",
  });
  const result = await api("unkey", { hashes: [entry.hash] });
  assert.equal(result.revoked, 1);
  const remaining = await api("keys");
  assert.equal(remaining.length, 1);
  assert.equal(remaining[0].label, "Concurrent");
  await request(
    "/v1/list_pages",
    {},
    { authorization: "Bearer " + concurrent.token },
  );
  await api("unkey", { hash: remaining[0].hash });
  await request("/v1/list_pages", {}, headers, 401);
  assert.equal((await api("load")).version, after.version);
  console.log(
    "OK · updates, conflict handling, uploads, MCP/REST permissions and revocation",
  );
  // Create and remove a fictional viewer only in the isolated simulator.
  const email = "vault-viewer@example.invalid";
  const ticket = await json(
    "/_atlas/member-invite",
    { id, email, role: "viewer" },
    auth,
  );
  const member = session(
    await request("/_atlas/member-claim", {
      email,
      code: ticket.code,
      name: "Fictional viewer",
      password: randomBytes(32).toString("hex"),
    }),
  );
  const memberId = (await json("/api/session", {}, member)).userId;
  assert.notEqual(memberId, account);
  assert.deepEqual(await json("/api/vault", { account: memberId }, member), {
    record: null,
  });
  const personal = await syntheticVault(memberId);
  await request("/api/vault", personal.write, member);
  await request("/api/vault", { account: memberId }, auth, 403);
  await request("/api/vault", personal.write, auth, 403);
  await request("/api/vault", { account }, member, 403);
  await request("/api/vault", first.write, member, 403);
  await personal.verify(
    await request("/api/vault", { account: memberId }, member),
  );
  await api("member", { userId: memberId, role: "remove" });
  await request("/api/vault", { account: memberId }, member, 401);
  console.log(
    "OK · personal vault isolation, revision checks, agent boundaries and revoked member",
  );
  const base = await api("load");
  const { pageId } = await api("newSealed", {
    version: base.version,
    accessVersion: base.accessVersion,
  });
  const sealed = {
    nonce: Buffer.alloc(12, 1).toString("base64"),
    ciphertext: Buffer.alloc(4000, 7).toString("base64"),
  };
  assert.deepEqual(await api("sealedRead", { pageId }), { revision: 0 });
  const packet = { pageId, revision: 0, ...sealed };
  assert.deepEqual(await api("sealedWrite", packet), { revision: 1 });
  await api("sealedWrite", packet, 409);
  const snapshot = await api("load");
  assert.equal(JSON.stringify(snapshot).includes(sealed.ciphertext), false);
  await mf.dispose();
  // Copy offline storage only after the runtime has stopped. Restore in isolation.
  cpSync(join(sandbox, "db"), join(sandbox, "copy"), { recursive: true });
  mf = start("copy", { ...credentials, ATLAS_ACTIVATION_CODE: "" });
  const next = await (await request("/")).text();
  assert.match(next, /name="atlas-setup" content="no"/);
  auth = session(await request("/_atlas/login", { password }));
  await saved.verify(await request("/api/vault", { account }, auth));
  const restored = await api("load");
  assert.deepEqual(restored.data.pages, snapshot.data.pages);
  assert.deepEqual(await api("sealedRead", { pageId }), { revision: 1, ...sealed });
  console.log("OK · separate encrypted page data after D1 restart");
  assert.equal(
    await (await request(media.url, undefined, auth)).text(),
    "Synthetic file",
  );
  console.log(
    "OK · restored owner, formatted content, database and attachment after restart",
  );
} finally {
  await mf.dispose();
  rmSync(sandbox, { recursive: true, force: true });
}

await testVercel((await import("../dist/worker.mjs")).default);
await testLegacy((await import("../dist/worker.mjs")).default);
