import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { compile } from "../cloudflare/build.mjs";
import { openSQLite } from "./sqlite.mjs";

const origin = "https://atlas-oauth.example.test";
const issuer = "https://issuer.example.invalid/tenant";
const mcp = "/v1/mcp";
const resource = origin + mcp;
const metadata = "/.well-known/oauth-protected-resource" + mcp;
const identity = {
  clientId: "fictional-reading-client",
  subject: "fictional-subject",
};
const random = () => randomBytes(32).toString("hex");
const seconds = () => Math.floor(Date.now() / 1000);
const readTools = [
  "search",
  "fetch",
  "list_pages",
  "get_page",
  "get_schema",
  "list_rows",
];
const pages = [
  { id: "parent", title: "Hidden ancestor" },
  {
    id: "shared",
    parent: "parent",
    title: "Consented report",
    html: "<p>Synthetic status report</p>",
  },
  { id: "child", parent: "shared", title: "Hidden child" },
  { id: "other", title: "Unrelated private notes" },
  { id: "database", title: "Synthetic database", db: { rows: [{ id: "row1", title: "Secret title", status: "Open" }] } },
];

async function database(t, adapter) {
  if (adapter === "SQLite") {
    const db = openSQLite(":memory:");
    t.after(() => db.close());
    return db;
  }
  const { Miniflare, convertV4MiniflareOptions } = await import("miniflare");
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      host: "127.0.0.1",
      modules: true,
      script: "export default {fetch(){return new Response()}}",
      d1Databases: ["DB"],
      compatibilityDate: "2026-01-01",
    }),
  );
  t.after(() => mf.dispose());
  return mf.getD1Database("DB");
}

async function signer(alg, kid = "fixture-" + alg) {
  const { publicKey, privateKey } = await generateKeyPair(alg);
  const key = { ...(await exportJWK(publicKey)), alg, kid, use: "sig" };
  return {
    key,
    sign(claims = {}, header = {}) {
      const iat = seconds();
      return new SignJWT({
        iss: issuer,
        aud: resource,
        sub: identity.subject,
        client_id: identity.clientId,
        jti: crypto.randomUUID(),
        iat,
        exp: iat + 600,
        scope: "atlas.read",
        ...claims,
      })
        .setProtectedHeader({ alg, typ: "at+jwt", kid, ...header })
        .sign(privateKey);
    },
  };
}

function server(worker, env) {
  return (path, { body, cookie, token, headers = {} } = {}) =>
    worker.fetch(
      new Request(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          ...(body !== undefined && {
            origin,
            "Content-Type": "application/json",
          }),
          ...(cookie && { cookie }),
          ...(token && { Authorization: "Bearer " + token }),
          ...headers,
        },
        ...(body !== undefined && { body: JSON.stringify(body) }),
      }),
      env,
    );
}

async function session(response) {
  assert.equal(response.status, 200, "Fictional account could not sign in");
  return response.headers.get("set-cookie").split(";")[0];
}

async function json(response, expected = 200) {
  assert.equal(response.status, expected);
  return response.json();
}

function challenge(response) {
  assert.equal(response.status, 401);
  const header = response.headers.get("www-authenticate");
  assert.match(header ?? "", /^Bearer\b/i);
  assert.ok(header.includes('resource_metadata="' + origin + metadata + '"'));
  assert.match(response.headers.get("cache-control"), /no-store/);
}

function omits(data, fragments) {
  const text = typeof data === "string" ? data : JSON.stringify(data);
  for (const fragment of fragments)
    assert.ok(
      !text.includes(fragment),
      "Response exposed OAuth configuration or credential material",
    );
}

test("Compiled Workers enforce opt-in, one-page read consent and OAuth token scope", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-oauth-resource-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "worker.mjs");
  await compile(origin, file);
  const { default: worker } = await import(pathToFileURL(file));
  const [rsa, ec, untrusted] = await Promise.all([
    signer("RS256"),
    signer("ES256"),
    signer("ES256"),
  ]);
  const keys = [rsa.key, ec.key];
  const publicMaterial = keys.flatMap(({ kid, n, x, y }) =>
    [kid, n, x, y].filter(Boolean),
  );
  const config = JSON.stringify({ issuer, jwks: { keys } });
  const fetchLocal = globalThis.fetch;
  const outbound = [];
  t.mock.method(globalThis, "fetch", (input, init) => {
    const { hostname } = new URL(input.url ?? input);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(hostname)) {
      outbound.push(hostname);
      throw Error("Unexpected external request in OAuth fixture");
    }
    return fetchLocal(input, init);
  });
  t.after(() => assert.deepEqual(outbound, []));

  for (const adapter of ["SQLite", "D1"]) {
    await t.test(adapter, async (t) => {
      const db = await database(t, adapter);
      const clock = t.mock.timers;
      clock.enable({
        apis: ["Date"],
        now: seconds() * 1000 + (adapter === "D1" ? 0 : 123),
      });
      const env = {
        DB: db,
        ATLAS_ORIGIN: origin,
        ATLAS_KEY: randomBytes(32).toString("base64"),
        ATLAS_ACTIVATION_CODE: random(),
      };
      const request = server(worker, env);
      const owner = await session(
        await request("/_atlas/activate", {
          body: { password: random(), code: env.ATLAS_ACTIVATION_CODE },
        }),
      );
      const { id } = await json(
        await request("/api/create", {
          cookie: owner,
          body: { data: { pages } },
        }),
      );
      const call = (route, body = {}, cookie = owner) =>
        request("/api/" + route, { cookie, body: { id, ...body } });
      const rpc = (token, method = "tools/list", params = {}, path = mcp) =>
        request(path, {
          token,
          body: { jsonrpc: "2.0", id: 1, method, params },
        });
      const tool = async (token, name, args = {}) =>
        json(await rpc(token, "tools/call", { name, arguments: args }));
      const grant = (overrides, cookie = owner) =>
        call(
          "oauthGrant",
          {
            issuer,
            resource,
            ...identity,
            pageId: "shared",
            label: "Synthetic report reader",
            days: 1,
            ...overrides,
          },
          cookie,
        );
      const beforeConsent = await rsa.sign();
      const email = "collaborator@example.invalid";
      const invitation = await json(
        await request("/_atlas/member-invite", {
          cookie: owner,
          body: { id, email, role: "editor" },
        }),
      );
      const member = await session(
        await request("/_atlas/member-claim", {
          body: {
            code: invitation.code,
            email,
            name: "Taylor",
            password: random(),
          },
        }),
      );
      assert.equal((await call("load", {}, member)).status, 200);

      assert.deepEqual(await json(await call("oauthInfo")), { enabled: false });
      assert.equal((await request(metadata)).status, 404);
      const disabled = await rpc(beforeConsent);
      assert.equal(disabled.status, 401);
      assert.ok(
        !disabled.headers
          .get("www-authenticate")
          ?.includes("resource_metadata="),
      );

      env.ATLAS_MCP_OAUTH = JSON.stringify({
        issuer,
        jwks: { keys: [{ ...ec.key, d: "synthetic-private-parameter" }] },
      });
      assert.deepEqual(await json(await call("oauthInfo")), { enabled: false });
      assert.equal((await request(metadata)).status, 404);
      env.ATLAS_MCP_OAUTH = config;
      env.ATLAS_LOCAL_ONLY = "1";
      assert.deepEqual(await json(await call("oauthInfo")), { enabled: false });
      assert.equal((await request(metadata)).status, 404);
      delete env.ATLAS_LOCAL_ONLY;
      const discovery = await json(await request(metadata));
      assert.equal(discovery.resource, resource);
      assert.deepEqual(discovery.authorization_servers, [issuer]);
      assert.deepEqual(discovery.scopes_supported, ["atlas.read"]);
      assert.deepEqual(discovery.bearer_methods_supported, ["header"]);
      omits(discovery, [
        ...publicMaterial,
        identity.clientId,
        identity.subject,
        beforeConsent,
      ]);
      assert.equal(
        (
          await request("/.well-known/oauth-protected-resource/mcp", {
            cookie: owner,
          })
        ).status,
        404,
      );
      const activeInfo = await json(await call("oauthInfo"));
      assert.deepEqual(activeInfo, { issuer, resource });
      assert.equal((await call("oauthInfo", {}, "")).status, 401);
      assert.equal((await call("oauthInfo", {}, member)).status, 403);
      assert.equal((await grant({}, "")).status, 401);
      assert.equal((await grant({}, member)).status, 403);
      challenge(await rpc());
      challenge(await rpc("not.a.jwt"));
      challenge(await rpc(beforeConsent));

      assert.equal((await grant({ issuer: issuer + "/old" })).status, 409);
      assert.equal((await grant({ resource: origin + "/mcp" })).status, 409);
      for (const override of [
        { pageId: "" },
        { clientId: "" },
        { subject: "" },
        { days: 0 },
        { role: "editor" },
      ])
        assert.equal((await grant(override)).status, 400);
      assert.deepEqual(await json(await call("keys")), []);
      assert.deepEqual(await json(await grant()), { ok: true });
      assert.equal((await grant({ pageId: "other" })).status, 409);
      challenge(await rpc(beforeConsent));
      challenge(await rpc(await ec.sign()));

      clock.tick(1000);
      const tokens = await Promise.all([
        rsa.sign(),
        ec.sign({ aud: [resource], exp: seconds() + 3600 }),
      ]);
      for (const token of tokens) {
        const { result } = await json(await rpc(token));
        assert.deepEqual(
          result.tools.map(({ name }) => name),
          readTools,
        );
        assert.ok(
          result.tools.every(({ annotations }) => annotations.readOnlyHint),
        );
        omits(result, [
          ...publicMaterial,
          identity.clientId,
          identity.subject,
          ...tokens,
        ]);
      }
      const token = tokens[1];
      const { result } = await tool(token, "list_pages");
      assert.deepEqual(
        JSON.parse(result.content[0].text).map(({ id }) => id),
        ["shared"],
      );
      const selected = await tool(token, "get_page", { id: "shared" });
      assert.equal(selected.result.isError, undefined);
      assert.match(selected.result.content[0].text, /Synthetic status report/);
      for (const id of ["parent", "child", "other"]) {
        const response = await tool(token, "get_page", { id });
        assert.ok(response.result?.isError || response.error);
      }
      const write = await tool(token, "update_page", {
        id: "shared",
        title: "Unauthorized update",
      });
      assert.ok(write.result?.isError || write.error);
      assert.equal((await rpc(token, "tools/list", {}, "/mcp")).status, 401);
      assert.equal(
        (await request("/v1/list_pages", { token, body: {} })).status,
        401,
      );
      assert.equal(
        (await request("/api/load", { token, body: { id } })).status,
        401,
      );

      const cases = [
        ["another issuer", rsa.sign({ iss: issuer + "/different" })],
        ["another resource", rsa.sign({ aud: origin + "/mcp" })],
        ["multiple audiences", rsa.sign({ aud: [resource, origin + "/mcp"] })],
        ["another subject", rsa.sign({ sub: "another-subject" })],
        ["another client", rsa.sign({ client_id: "another-client" })],
        ["wrong scope", rsa.sign({ scope: "atlas.write" })],
        ["oversized lifetime", rsa.sign({ exp: seconds() + 3601 })],
        ["issued in the future", rsa.sign({ iat: seconds() + 300 })],
        ["missing token ID", rsa.sign({ jti: undefined })],
        ["missing issued time", rsa.sign({ iat: undefined })],
        ["missing expiry", rsa.sign({ exp: undefined })],
        ["missing scope", rsa.sign({ scope: undefined })],
        ["missing key ID", rsa.sign({}, { kid: undefined })],
        ["wrong token type", rsa.sign({}, { typ: "JWT" })],
        ["untrusted key", untrusted.sign({}, { kid: ec.key.kid })],
      ];
      for (const [name, pending] of cases) {
        const rejected = await pending;
        const response = await rpc(rejected);
        assert.equal(response.status, 401, name);
        omits(await response.text(), [
          ...publicMaterial,
          identity.clientId,
          identity.subject,
          rejected,
        ]);
        omits(response.headers.get("www-authenticate") ?? "", [
          rejected,
          ...publicMaterial,
        ]);
      }
      clock.tick(601000);
      challenge(await rpc(tokens[0]));
      assert.equal((await rpc(token)).status, 200);

      const rows = await json(await call("keys"));
      assert.equal(rows.length, 1);
      const [key] = rows;
      assert.equal(key.oauth, true);
      assert.equal(key.role, "viewer");
      assert.equal(key.pid, "shared");
      assert.equal(key.label, "Synthetic report reader");
      assert.equal(typeof key.hash, "string");
      omits(rows, [
        ...publicMaterial,
        identity.clientId,
        identity.subject,
        ...tokens,
      ]);
      assert.equal(
        (await call("unkey", { hash: key.hash }, member)).status,
        403,
      );
      assert.equal((await rpc(token)).status, 200);
      const revoked = await json(await call("unkey", { hash: key.hash }));
      assert.equal(revoked.revoked, 1);
      assert.deepEqual(await json(await call("keys")), []);
      challenge(await rpc(token));

      const narrow = (extra = {}, cookie = owner) => call("oauthColumnGrant", {
        issuer, resource, ...identity, pageId: "database", label: "Column reader", days: 1,
        scope: "database-columns", readFields: ["status"], ...extra,
      }, cookie);
      for (const extra of [{ scope: "database" }, { readFields: [] }, { readFields: ["unknown"] }, { readFields: ["status", "status"] }, { role: "editor" }, { writeFields: ["status"] }])
        assert.equal((await narrow(extra)).status, 400);
      assert.equal((await narrow({}, member)).status, 403);
      assert.equal((await grant({ pageId: "database", scope: "database-columns", readFields: ["status"] })).status, 400);
      assert.deepEqual(await json(await narrow()), { ok: true });
      assert.equal((await grant()).status, 409);
      clock.tick(1000);
      const limitedToken = await ec.sign();
      const listing = await json(await call("keys"));
      assert.equal(listing.length, 1);
      assert.equal(listing[0].oauth, true);
      assert.deepEqual(listing[0].readFields, ["status"]);
      const schema = await tool(limitedToken, "get_schema", { id: "database" });
      assert.deepEqual(JSON.parse(schema.result.content[0].text).readFields, ["status"]);
      const rowsResponse = await tool(limitedToken, "list_rows", { id: "database" });
      assert.match(rowsResponse.result.content[0].text, /Open/);
      assert.doesNotMatch(rowsResponse.result.content[0].text, /Secret title/);
      const deniedWrite = await tool(limitedToken, "update_row", { id: "database", rowId: "row1", status: "Closed" });
      assert.ok(deniedWrite.result?.isError || deniedWrite.error);
      assert.equal((await rpc(listing[0].hash)).status, 401);
      await db.prepare("UPDATE grants SET readFields=? WHERE hash=?").bind("invalid", listing[0].hash).run();
      challenge(await rpc(limitedToken));
      assert.equal((await json(await call("unkey", { hash: listing[0].hash }))).revoked, 1);
      challenge(await rpc(limitedToken));

      assert.deepEqual(await json(await grant()), { ok: true });
      clock.tick(1000);
      challenge(await rpc(token));
      assert.equal((await rpc(await ec.sign())).status, 200);
      clock.tick(86400000);
      challenge(await rpc(await ec.sign()));

      const opaque = await json(
        await call("agent", {
          scope: "page",
          pageId: "shared",
          role: "viewer",
          days: 1,
        }),
      );
      assert.equal((await rpc(opaque.token)).status, 200);
      assert.equal(
        (await rpc(opaque.token, "tools/list", {}, "/mcp")).status,
        200,
      );
      assert.equal(
        (await request("/v1/list_pages", { token: opaque.token, body: {} }))
          .status,
        200,
      );
    });
  }
});
