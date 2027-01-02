import { base64url, createLocalJWKSet, jwtVerify } from "jose";

const scope = "atlas.read";
const algorithms = ["ES256", "RS256"];
const maxLifetime = 3600;
const privateParameters = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"];
const keyReferences = ["jku", "jwk", "x5u", "x5c"];
const object = (value) =>
  value && typeof value === "object" && !Array.isArray(value);
const identifier = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= 255 &&
  value === value.trim() &&
  !/[\x00-\x1f\x7f]/.test(value);
const base64urlText = /^[A-Za-z0-9_-]+$/;
const resolvers = new WeakMap();
let currentProvider;

function httpsURL(value) {
  // Reject credentials and query or fragment delimiters, including empty ones.
  if (
    typeof value !== "string" ||
    value.length > 2048 ||
    !/^https:\/\/[^/@\\?#]+(?:\/[^\\?#]*)?$/.test(value) ||
    /[\x00-\x20\x7f]/.test(value)
  )
    return null;
  return new URL(value);
}

function keyBytes(value, min, max) {
  if (
    typeof value !== "string" ||
    value.length > Math.ceil((max * 4) / 3) ||
    !base64urlText.test(value)
  )
    return null;
  const bytes = base64url.decode(value);
  return bytes.length >= min &&
    bytes.length <= max &&
    base64url.encode(bytes) === value
    ? bytes
    : null;
}

function publicKey(key) {
  if (
    !object(key) ||
    !identifier(key.kid) ||
    privateParameters.some((name) => Object.hasOwn(key, name)) ||
    (key.use !== undefined && key.use !== "sig") ||
    (key.key_ops !== undefined &&
      !(
        Array.isArray(key.key_ops) &&
        key.key_ops.length === 1 &&
        key.key_ops[0] === "verify"
      ))
  )
    return null;

  const { kid, kty, alg, crv, x, y, n, e } = key;
  if (kty === "EC" && crv === "P-256" && (alg === undefined || alg === "ES256"))
    return keyBytes(x, 32, 32) && keyBytes(y, 32, 32)
      ? { kid, kty, alg: "ES256", crv, x, y }
      : null;
  if (kty === "RSA" && (alg === undefined || alg === "RS256")) {
    const modulus = keyBytes(n, 256, 1024);
    const exponent = keyBytes(e, 1, 8);
    // Require a canonical Base64urlUInt and at least a 2048-bit RSA key.
    if (
      !modulus?.[0] ||
      (modulus.length === 256 && modulus[0] < 128) ||
      !(modulus.at(-1) & 1) ||
      !exponent?.[0] ||
      (exponent.length === 1 && exponent[0] < 3) ||
      !(exponent.at(-1) & 1)
    )
      return null;
    return { kid, kty, alg: "RS256", n, e };
  }
  return null;
}

export function oauthProvider(env, origin) {
  const config = env?.ATLAS_MCP_OAUTH;
  if (typeof config !== "string" || !config.length || config.length > 65536)
    return null;
  if (currentProvider?.config === config && currentProvider.origin === origin)
    return currentProvider.provider;
  try {
    const atlasURL = httpsURL(origin);
    if (!atlasURL || atlasURL.origin !== origin) return null;
    const { issuer, jwks } = JSON.parse(config);
    if (
      !httpsURL(issuer) ||
      !Array.isArray(jwks?.keys) ||
      !jwks.keys.length ||
      jwks.keys.length > 32
    )
      return null;
    const keys = jwks.keys.map(publicKey);
    if (
      keys.some((key) => !key) ||
      new Set(keys.map((key) => key.kid)).size !== keys.length
    )
      return null;

    const resource = origin + "/v1/mcp";
    const metadataURL = origin + "/.well-known/oauth-protected-resource/v1/mcp";
    const metadata = Object.freeze({
      resource,
      authorization_servers: Object.freeze([issuer]),
      scopes_supported: Object.freeze([scope]),
      bearer_methods_supported: Object.freeze(["header"]),
    });
    const challenge = `Bearer resource_metadata="${metadataURL}", scope="${scope}"`;
    const provider = Object.freeze({ issuer, resource, metadata, challenge });
    // Cache only the active public-key configuration. A new binding value
    // builds a new resolver, including the verified key import cache in jose.
    resolvers.set(provider, createLocalJWKSet({ keys }));
    currentProvider = { config, origin, provider };
    return provider;
  } catch {
    return null;
  }
}

function allowsRead(value) {
  if (typeof value !== "string" || value.length > 2048) return false;
  const scopes = value.split(" ");
  return (
    scopes.includes(scope) &&
    scopes.every(
      (part) => part.length && !/[^\x21\x23-\x5b\x5d-\x7e]/.test(part),
    )
  );
}

export async function verifyOAuth(provider, rawJwt) {
  const resolveKey = resolvers.get(provider);
  if (
    !resolveKey ||
    typeof rawJwt !== "string" ||
    rawJwt.length > 16384 ||
    rawJwt !== rawJwt.trim() ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(rawJwt)
  )
    return null;

  try {
    const { payload } = await jwtVerify(
      rawJwt,
      (header, token) => {
        if (
          !identifier(header.kid) ||
          keyReferences.some((name) => Object.hasOwn(header, name))
        )
          throw new Error("Invalid access token key reference");
        return resolveKey(header, token);
      },
      {
        algorithms,
        typ: "at+jwt",
        issuer: provider.issuer,
        audience: provider.resource,
        maxTokenAge: maxLifetime,
        requiredClaims: ["client_id", "sub", "jti", "iat", "exp", "scope"],
      },
    );
    const { aud, client_id: clientId, sub: subject, jti, iat, exp } = payload;
    if (
      (aud !== provider.resource &&
        !(
          Array.isArray(aud) &&
          aud.length === 1 &&
          aud[0] === provider.resource
        )) ||
      !identifier(clientId) ||
      !identifier(subject) ||
      !identifier(jti) ||
      !allowsRead(payload.scope) ||
      !Number.isSafeInteger(iat) ||
      iat <= 0 ||
      !Number.isSafeInteger(exp) ||
      exp <= iat ||
      exp - iat > maxLifetime
    )
      return null;
    return {
      issuer: provider.issuer,
      resource: provider.resource,
      clientId,
      subject,
      issuedAt: iat * 1000,
      expires: exp * 1000,
    };
  } catch {
    return null;
  }
}
