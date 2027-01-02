import assert from "node:assert/strict";
import test from "node:test";
import { exportJWK, generateKeyPair, generateSecret, SignJWT } from "jose";
import { oauthProvider, verifyOAuth } from "./mcp-oauth.mjs";

const origin = "https://atlas.example.test";
const resource = origin + "/v1/mcp";
const issuer = "https://issuer.example.test/tenant";
const now = 1_800_000_000;
const claims = {
  iss: issuer,
  aud: resource,
  sub: "opaque-subject",
  client_id: "fixture-client",
  jti: "synthetic-id",
  iat: now - 10,
  exp: now + 120,
  scope: "atlas.read",
};

async function issuerKey(alg, kid) {
  const { publicKey, privateKey } = await generateKeyPair(alg);
  const jwk = { ...(await exportJWK(publicKey)), kid };
  return { privateKey, publicKey: jwk, alg, kid };
}
const [ec, rsa] = await Promise.all([
  issuerKey("ES256", "ec-key"),
  issuerKey("RS256", "rsa-key"),
]);
const env = (keys = [ec.publicKey, rsa.publicKey], issuerUrl = issuer) => ({
  ATLAS_MCP_OAUTH: JSON.stringify({ issuer: issuerUrl, jwks: { keys } }),
});
const sign = (values = {}, header = {}, key = ec) =>
  new SignJWT({ ...claims, ...values })
    .setProtectedHeader({
      typ: "at+jwt",
      alg: key.alg,
      kid: key.kid,
      ...header,
    })
    .sign(key.privateKey);

test("OAuth is opt-in and advertises only the canonical MCP resource", async () => {
  assert.equal(oauthProvider({}, origin), null);
  assert.equal(oauthProvider({ ATLAS_MCP_OAUTH: null }, origin), null);
  assert.equal(oauthProvider({ ATLAS_MCP_OAUTH: "not JSON" }, origin), null);
  assert.equal(
    oauthProvider({ ATLAS_MCP_OAUTH: " ".repeat(65_537) }, origin),
    null,
  );
  assert.equal(oauthProvider(env(), "https://atlas.example.test/path"), null);
  assert.equal(oauthProvider(env(), "http://atlas.example.test"), null);
  assert.equal(oauthProvider(env(), undefined), null);
  assert.equal(await verifyOAuth(null, "not a token"), null);

  const provider = oauthProvider(env(), origin);
  assert.deepEqual(provider, {
    issuer,
    resource,
    metadata: {
      resource,
      authorization_servers: [issuer],
      scopes_supported: ["atlas.read"],
      bearer_methods_supported: ["header"],
    },
    challenge: `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/v1/mcp", scope="atlas.read"`,
  });
  assert.equal(await verifyOAuth({ ...provider }, await sign()), null);
});

test("Misconfigured issuers and unusable or ambiguous keys disable OAuth", () => {
  for (const value of [
    "http://issuer.example.test",
    "https://user:password@issuer.example.test",
    "https://@issuer.example.test",
    "https://issuer.example.test?",
    "https://issuer.example.test/#",
    "https://issuer.example.test/with whitespace",
    "https://issuer.example.test\\elsewhere",
    "issuer.example.test",
  ])
    assert.equal(oauthProvider(env(undefined, value), origin), null);
  const { kid, ...withoutKid } = ec.publicKey;
  for (const keys of [
    [],
    [null],
    [withoutKid],
    [{ ...ec.publicKey, kid: "\tcontrol" }],
    [ec.publicKey, { ...rsa.publicKey, kid }],
    [{ ...ec.publicKey, d: "unusable-private-value" }],
    [{ ...rsa.publicKey, p: null }],
    [{ kid, kty: "oct", k: "synthetic-secret" }],
    [{ ...ec.publicKey, alg: "RS256" }],
    [{ ...ec.publicKey, crv: "P-384" }],
    [{ ...ec.publicKey, x: "AQAB" }],
    [{ ...rsa.publicKey, n: "AQAB" }],
    [{ ...rsa.publicKey, e: "AQ" }],
    [{ ...rsa.publicKey, e: "Ag" }],
    [{ ...rsa.publicKey, use: "enc" }],
    [{ ...rsa.publicKey, key_ops: ["sign"] }],
    Array.from({ length: 33 }, (_, index) => ({
      ...ec.publicKey,
      kid: `key-${index}`,
    })),
  ])
    assert.equal(oauthProvider(env(keys), origin), null);
});

test("jose ES256 and RS256 access tokens return only the bound identity and lifetime", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const provider = oauthProvider(env(), origin);
  const expected = {
    issuer,
    resource,
    clientId: claims.client_id,
    subject: claims.sub,
    issuedAt: claims.iat * 1000,
    expires: claims.exp * 1000,
  };
  assert.deepEqual(await verifyOAuth(provider, await sign()), expected);
  const token = await sign(
    { aud: [resource], scope: "profile atlas.read", name: "Irrelevant claim" },
    { typ: "application/at+jwt" },
    rsa,
  );
  assert.deepEqual(await verifyOAuth(provider, token), expected);
  const lastSecond = await sign({ iat: now, exp: now + 3600 });
  assert.equal(
    (await verifyOAuth(provider, lastSecond)).expires,
    (now + 3600) * 1000,
  );
  t.mock.timers.tick(3600 * 1000);
  assert.equal(await verifyOAuth(provider, lastSecond), null);
});

test("Signed tokens must satisfy the exact issuer, audience, identity, scope and time policy", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const provider = oauthProvider(env(), origin);
  for (const changes of [
    { iss: undefined },
    { iss: issuer + "/" },
    { aud: undefined },
    { aud: origin + "/mcp" },
    { aud: [resource, origin + "/other"] },
    { aud: [resource, resource] },
    { aud: [null] },
    { client_id: undefined },
    { client_id: 9 },
    { client_id: "x".repeat(256) },
    { client_id: "leading " },
    { sub: undefined },
    { sub: "" },
    { sub: "x".repeat(256) },
    { sub: "before\0after" },
    { jti: undefined },
    { jti: " " },
    { scope: undefined },
    { scope: ["atlas.read"] },
    { scope: "atlas.reader" },
    { scope: "atlas.read\tprofile" },
    { scope: "atlas.read profile\n" },
    { scope: "atlas.read profile\\value" },
    { iat: undefined },
    { iat: String(now - 1) },
    { iat: now - 0.5 },
    { iat: now + 1 },
    { iat: now - 4000 },
    { exp: undefined },
    { exp: now + 0.5 },
    { exp: now },
    { exp: claims.iat + 3601 },
    { nbf: now + 1 },
  ]) {
    assert.equal(
      await verifyOAuth(provider, await sign(changes)),
      null,
      JSON.stringify(changes),
    );
  }
});

test("Verification accepts only the configured keys and never follows a JOSE key reference", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: now * 1000 });
  const fetch = t.mock.method(globalThis, "fetch", () =>
    assert.fail("Unexpected network request"),
  );
  const provider = oauthProvider(env(), origin);
  for (const header of [
    { kid: undefined },
    { kid: "unknown" },
    { kid: rsa.kid },
    { typ: undefined },
    { typ: "JWT" },
    { jku: "https://unreachable.example.test/jwks" },
    { x5u: "https://unreachable.example.test/trust" },
    { jwk: ec.publicKey },
  ])
    assert.equal(await verifyOAuth(provider, await sign({}, header)), null);

  const another = await issuerKey("ES256", ec.kid);
  const replacement = await sign({}, {}, another);
  assert.equal(await verifyOAuth(provider, replacement), null);
  const rotated = oauthProvider(env([another.publicKey]), origin);
  assert.ok(await verifyOAuth(rotated, replacement));
  assert.equal(await verifyOAuth(rotated, await sign()), null);

  const symmetric = await sign(
    {},
    {},
    {
      kid: ec.kid,
      alg: "HS256",
      privateKey: await generateSecret("HS256"),
    },
  );
  assert.equal(await verifyOAuth(provider, symmetric), null);
  const token = await sign();
  const [header, payload, signature] = token.split(".");
  const badSignature =
    (signature.startsWith("A") ? "B" : "A") + signature.slice(1);
  for (const invalid of [
    null,
    ` ${token}`,
    `${token}\n`,
    `${header}.${payload}.${badSignature}`,
    "A".repeat(16_385),
  ])
    assert.equal(await verifyOAuth(provider, invalid), null);
  assert.equal(fetch.mock.callCount(), 0);
});
