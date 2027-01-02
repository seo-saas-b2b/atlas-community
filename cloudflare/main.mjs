import { vault } from "./vault.mjs";
import { oauthProvider, verifyOAuth } from "./mcp-oauth.mjs";
import { memberAuth, memberLogout, memberPrincipal } from "./members.mjs";
import { imagePrivacy, imagesAllowed } from "./image-privacy.mjs";
import { legacyProfile, legacyMedia } from "./legacy.mjs";
import { decodeBase64 } from "../worker/base64.mjs";
import { brandAsset } from "./brand-assets.mjs";
import { atlas } from "../worker/atlas.mjs";
import { openAPI, release } from "../worker/agent_contract.mjs";
import {
  auth,
  cookieHash,
  documentContext,
  loginState,
  secureOrigin,
  signedIn,
} from "./auth.mjs";
import { d1Bucket } from "./d1-bucket.mjs";
import { bootstrap, ownerProfile } from "./bootstrap.mjs";
import { recoveryStatus } from "./recovery-status.mjs";
import { publicBrand, assets, validators, login } from "atlas:release";

const deny = (status = 401) =>
  Response.json(
    { error: status === 401 ? "Sign in required" : "Unavailable" },
    { status },
  );
const type = (path) =>
  path.endsWith(".js")
    ? "text/javascript"
    : path.endsWith(".css")
      ? "text/css"
      : "text/html";
const denyActions = new Set([
  "invite",
  "join",
  "public",
  "share",
  "publicStatus",
  "requestAccess",
  "reviewRequest",
]);
const revalidate = "private, no-cache, must-revalidate";
const editorPolicy = (allowImages) =>
  "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; object-src 'none'; frame-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; connect-src 'self'; img-src 'self' blob: data:" +
  (allowImages ? " https:" : "");
function secure(res, https) {
  const h = new Headers(res.headers);
  if (https) h.set("Strict-Transport-Security", "max-age=31536000");
  h.set(
    "Permissions-Policy",
    "camera=(), microphone=(), geolocation=(), payment=(), usb=(), display-capture=(), browsing-topics=()",
  );
  h.set("X-Content-Type-Options", "nosniff");
  if (
    !h.get("Cache-Control")?.startsWith("public,max-age=3600") &&
    h.get("Cache-Control") !== revalidate
  )
    h.set("Cache-Control", "private, no-store");
  h.set("Referrer-Policy", "no-referrer");
  h.set("X-DNS-Prefetch-Control", "off");
  h.set("Cross-Origin-Opener-Policy", "same-origin");
  h.set("Cross-Origin-Resource-Policy", "same-origin");
  h.set("X-Frame-Options", "DENY");
  h.set("X-Robots-Tag", "noindex, nofollow");
  h.set("X-Atlas-Release", release);
  if (!h.has("content-security-policy"))
    h.set("Content-Security-Policy", editorPolicy(false));
  return new Response(res.body, { status: res.status, headers: h });
}
const signIn = ({ public_salt, activating }, origin) => {
  if (!/^[A-Za-z0-9_+/=-]{16,128}$/.test(public_salt)) return deny(503);
  const nonce = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(20))),
  );
  return new Response(
    login
      .replaceAll("https://atlas-origin.invalid", origin)
      .replace("%%SALT%%", public_salt)
      .replace("%%ACTIVATING%%", activating ? "yes" : "no")
      .replace("<script>", '<script nonce="' + nonce + '">'),
    {
      headers: {
        "content-type": "text/html; charset=utf-8",
        "content-security-policy":
          "default-src 'none'; frame-ancestors 'none'; form-action 'self'; script-src 'nonce-" +
          nonce +
          "'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; manifest-src 'self'; base-uri 'none'",
      },
    },
  );
};
const cache = new Map();
async function asset(path, origin = "", imageMode = "off", context = "") {
  if (!cache.has(path)) {
    const compressed = decodeBase64(assets[path]);
    const text = await new Response(
      new Response(compressed).body.pipeThrough(
        new DecompressionStream("gzip"),
      ),
    ).text();
    cache.set(path, text);
  }
  const value =
    path === "/index.html"
      ? cache
          .get(path)
          .replaceAll("https://atlas-origin.invalid", origin)
          .replace("%%ATLAS_DOCUMENT%%", context)
          .replace(
            'name="atlas-remote-images" content="off"',
            'name="atlas-remote-images" content="' + imageMode + '"',
          )
      : cache.get(path);
  return new Response(value, {
    headers: {
      "Content-Type": type(path) + "; charset=utf-8",
      "Content-Security-Policy": editorPolicy(imageMode === "on"),
    },
  });
}
async function dispatch(request, env) {
  const u = new URL(request.url),
    path = u.pathname,
    db = env.DB;
  if (
    !secureOrigin(u) ||
    ![u.origin, u.origin + "/"].includes(env.ATLAS_ORIGIN)
  )
    return deny(404);
  const identity = brandAsset(request, path, publicBrand);
  if (identity) return identity;
  if (path === "/robots.txt") return new Response("User-agent: *\nDisallow: /");
  if (path === "/release.json")
    return Response.json({
      name: "Atlas Community",
      version: release,
      runtime: env.ATLAS_RUNTIME ?? "Cloudflare Workers",
    });
  const mcp = path === "/v1/mcp" || path === "/mcp";
  const localOnly = String(env.ATLAS_LOCAL_ONLY ?? "0") !== "0";
  const canonicalMcp = path === "/v1/mcp";
  const discovery = path === "/.well-known/oauth-protected-resource/v1/mcp";
  const provider =
    !localOnly &&
    env.ATLAS_MCP_OAUTH &&
    (canonicalMcp ||
      discovery ||
      path === "/api/oauthInfo" ||
      path === "/api/oauthGrant" ||
      path === "/api/oauthColumnGrant" ||
      path === "/api/me")
      ? oauthProvider(env, u.origin)
      : null;
  if (discovery) {
    if (!provider) return deny(404);
    if (request.method !== "GET") return deny(405);
    return Response.json(provider.metadata);
  }
  if (mcp && request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (!db) return deny(503);
  const post = request.method === "POST",
    get = request.method === "GET",
    origin = request.headers.get("origin");
  if (!get && !post) return deny(405);
  if (post && origin && origin !== u.origin) return deny(403);
  if (path === "/openapi.json" && get) return Response.json(openAPI(u.origin));
  const agent = path.startsWith("/v1/") || path === "/mcp";
  const site = request.headers.get("sec-fetch-site");
  if (
    post &&
    !agent &&
    (origin !== u.origin || (site !== null && site !== "same-origin"))
  )
    return deny(403);
  if (
    get &&
    path.startsWith("/media/") &&
    site &&
    !["none", "same-origin"].includes(site)
  )
    return deny(403);
  // Reject invalid agent envelopes before reading a profile or provisioning storage.
  const apiKey = request.headers.get("Authorization");
  const challenge = () => {
    const res = deny();
    if (provider && canonicalMcp)
      res.headers.set("WWW-Authenticate", provider.challenge);
    return res;
  };
  let oauthIdentity = null;
  if (agent) {
    if (!post) return challenge();
    if (provider && canonicalMcp && apiKey?.includes(".")) {
      if (apiKey.length > 8200 || !/^Bearer \S+$/i.test(apiKey))
        return challenge();
      oauthIdentity = await verifyOAuth(provider, apiKey.slice(7));
      if (!oauthIdentity) return challenge();
    } else if (!/^Bearer [^\s]{24,256}$/i.test(apiKey || ""))
      return challenge();
  }
  const isAgent = agent;
  const idle = env.ATLAS_SESSION_IDLE_MINUTES;
  // Only authenticated UI clients send this optional precondition. A stale
  // document must not perform an action with a newer tab's cookie.
  if (
    post &&
    !agent &&
    request.headers.has("x-atlas-document") &&
    request.headers.get("x-atlas-document") !== (await documentContext(request))
  )
    return deny();
  if (localOnly && path === "/api/calm") return deny(403);
  if (env.ATLAS_PROFILE && env.ATLAS_PROFILE !== "legacy-v18") return deny(503);
  const legacy =
    env.ATLAS_PROFILE === "legacy-v18" ? await legacyProfile(db, env) : null;
  if (!legacy) await bootstrap(db, env);
  const bucket = d1Bucket(db);
  if (path.startsWith("/_atlas/member-"))
    return memberAuth(
      request,
      db,
      legacy?.principal ?? ownerProfile(env),
      legacy?.key ?? env.ATLAS_KEY,
      idle,
    );
  if (path === "/_atlas/recovery-status")
    return recoveryStatus(request, db, idle);
  if (path.startsWith("/_atlas/")) {
    if (path === "/_atlas/logout") await memberLogout(request, db);
    return auth(request, db, legacy?.key ?? env.ATLAS_KEY, idle);
  }
  const owner = !isAgent && (await signedIn(request, db, idle));
  const collaborator =
    !owner && !isAgent ? await memberPrincipal(request, db, idle) : null;
  const signed = owner || !!collaborator;
  if (!signed && !isAgent) {
    if (get && (path === "/" || path === "/index.html")) {
      const state = await loginState(db);
      return state ? signIn(state, u.origin) : deny(503);
    }
    return deny();
  }
  const principal = owner
    ? (legacy?.principal ?? ownerProfile(env))
    : collaborator;
  if (signed && path === "/api/vault")
    return vault(request, db, principal.uid, !!collaborator);
  if (signed && post && path === "/api/session")
    return Response.json({ userId: principal.uid });
  if (signed && post && path === "/api/imagePrivacy")
    return localOnly ? deny(403) : imagePrivacy(request);
  if (signed && get) {
    if (path === "/" || path === "/index.html")
      return asset(
        "/index.html",
        u.origin,
        localOnly ? "locked" : (await imagesAllowed(request)) ? "on" : "off",
        await documentContext(request),
      );
    if (owner && legacy && path.startsWith("/media/atlas-src"))
      return (await legacyMedia(db, bucket, path)) || deny(404);
    if (Object.hasOwn(assets, path)) {
      if (!Object.hasOwn(validators, path)) return asset(path, u.origin);
      // Validate the session on every request, even with a matching tag.
      // The validators map only contains build-time scripts and styles.
      const tag = validators[path];
      const same = request.headers.get("if-none-match") === tag;
      const response = same
        ? new Response(null, { status: 304 })
        : await asset(path, u.origin);
      response.headers.set("ETag", tag);
      response.headers.set("Cache-Control", revalidate);
      return response;
    }
  }
  if (
    !agent &&
    !(
      (post && /^\/api\/[a-zA-Z]+$/.test(path)) ||
      (get && path.startsWith("/media/"))
    )
  )
    return deny(404);
  if (path.startsWith("/api/") && denyActions.has(path.slice(5)))
    return deny(403);
  // Never infer identity from user-supplied headers. Pass only the headers
  // used by the API, plus an authenticated principal separate from the body.
  const h = new Headers();
  for (const name of [
    "content-type",
    "content-length",
    "origin",
    "x-atlas-upload",
    "x-atlas-file-name",
  ]) {
    if (request.headers.has(name)) h.set(name, request.headers.get(name));
  }
  if (isAgent && !oauthIdentity) h.set("Authorization", apiKey);
  if (mcp) {
    for (const name of [
      "accept",
      "mcp-protocol-version",
      "mcp-method",
      "mcp-name",
    ]) {
      if (request.headers.has(name)) h.set(name, request.headers.get(name));
    }
  }
  const bindings = {
    DB: db,
    BUCKET: bucket,
    oauthIdentity,
    oauthProvider:
      owner && provider
        ? { issuer: provider.issuer, resource: provider.resource }
        : null,
    // Carry only a digest across the trusted server boundary. The grant
    // INSERT verifies the session again, inside the same SQL statement.
    browserSession:
      signed &&
      (path.startsWith("/media/") ||
        [
          "/api/save",
          "/api/load",
          "/api/history",
          "/api/historyRestore",
          "/api/newRestricted",
          "/api/newSealed",
          "/api/sealedRead",
          "/api/sealedWrite",
          "/api/upload",
          "/api/inbox",
          "/api/keys",
          "/api/oauthInfo",
          "/api/oauthGrant",
          "/api/oauthColumnGrant",
          "/api/columnMemberGrant",
          "/api/columnMemberRevoke",
          "/api/columnMemberInfo",
          "/api/columnMemberRead",
          "/api/columnMemberList",
        ].includes(path))
        ? await cookieHash(request)
        : null,
    ownerSession:
      owner &&
      [
        "/api/agent",
        "/api/oauthGrant",
        "/api/oauthColumnGrant",
        "/api/columnMemberGrant",
        "/api/columnMemberRevoke",
        "/api/unkey",
        "/api/importStart",
        "/api/importRotate",
        "/api/importApprove",
      ].includes(path)
        ? await cookieHash(request)
        : null,
    principal,
    isMember: !!collaborator,
    localOnly,
    imagesAllowed:
      !localOnly &&
      signed &&
      path === "/api/photos" &&
      (await imagesAllowed(request)),
    presentation:
      owner && legacy && env.ATLAS_PRESENTATION
        ? { workspaceId: legacy.workspaceId, bundle: env.ATLAS_PRESENTATION }
        : null,
    ATLAS_KEY: legacy?.key ?? env.ATLAS_KEY,
    UNSPLASH_ACCESS_KEY: env.UNSPLASH_ACCESS_KEY,
  };
  const response = await atlas(new Request(request, { headers: h }), bindings);
  if (canonicalMcp && provider && response.status === 401) return challenge();
  return response;
}
export default {
  async fetch(request, env) {
    try {
      return secure(
        await dispatch(request, env),
        request.url.startsWith("https://"),
      );
    } catch (error) {
      console.error("Atlas runtime issue", error.name);
      return secure(deny(503), request.url.startsWith("https://"));
    }
  },
};
