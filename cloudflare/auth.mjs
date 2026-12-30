// One private owner per D1 installation. No identity bindings from request headers.
export const authSchema = [
  "CREATE TABLE IF NOT EXISTS atlas_owner (id INTEGER PRIMARY KEY CHECK(id=1), activation TEXT, public_salt TEXT NOT NULL, server_salt TEXT NOT NULL, verifier TEXT, CHECK((activation IS NULL) <> (verifier IS NULL)))",
  "CREATE TABLE IF NOT EXISTS atlas_sessions (hash TEXT PRIMARY KEY NOT NULL, expires INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS atlas_attempts (id TEXT PRIMARY KEY NOT NULL, attempts INTEGER NOT NULL, expires INTEGER NOT NULL)",
];
const ready = new WeakSet();
const lifetime = 14 * 86400;
// Limit the insecure HTTP cookie variant to explicit loopback development.
const cookieName = (url) =>
  url.protocol === "https:"
    ? "__Host-atlas"
    : "atlas-local-" + (url.port || "80");
const encoder = new TextEncoder();
const digestFormat = /^[0-9a-f]{64}$/;
const hex = (data) =>
  Array.from(data, (b) => b.toString(16).padStart(2, "0")).join("");
const random = () => hex(crypto.getRandomValues(new Uint8Array(32)));
export async function digest(text) {
  return hex(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
  );
}

export async function setupAuth(db) {
  if (ready.has(db)) return;
  await db.batch(authSchema.map((sql) => db.prepare(sql)));
  ready.add(db);
}

// Use once in the same atomic batch as provisioning the workspace.
// Never accept a second setup request as a password or account reset.
export function setupOwner(db, activationHash, publicSalt) {
  if (
    typeof activationHash !== "string" ||
    !digestFormat.test(activationHash) ||
    typeof publicSalt !== "string" ||
    !/^[A-Za-z0-9_+/=-]{16,128}$/.test(publicSalt)
  )
    throw Error("Invalid Atlas activation parameters");
  return db
    .prepare(
      "INSERT INTO atlas_owner (id,activation,public_salt,server_salt) VALUES(1,?,?,?)",
    )
    .bind(activationHash, publicSalt, random());
}

export async function loginState(db) {
  return db
    .prepare(
      "SELECT public_salt, verifier IS NULL AS activating FROM atlas_owner WHERE id=1",
    )
    .first();
}

export async function publicSalt(db) {
  return (
    (await db.prepare("SELECT public_salt FROM atlas_owner WHERE id=1").first())
      ?.public_salt ?? null
  );
}

export function secureOrigin(url) {
  return (
    url.protocol === "https:" ||
    (url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}

function response(status, extra = {}) {
  return Response.json(
    { ok: status === 200 },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        ...extra,
      },
    },
  );
}

function cookie(url, value, seconds) {
  return {
    "Set-Cookie":
      cookieName(url) +
      "=" +
      value +
      "; Path=/; " +
      (url.protocol === "https:" ? "Secure; " : "") +
      "HttpOnly; SameSite=Lax; Max-Age=" +
      seconds,
  };
}

async function cookieHash(request) {
  const name = cookieName(new URL(request.url));
  const tokens = (request.headers.get("cookie") || "")
    .split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(name + "="));
  if (tokens.length !== 1) return null;
  const token = tokens[0].slice(name.length + 1);
  return digestFormat.test(token) ? digest(token) : null;
}

export async function signedIn(request, db) {
  if (!secureOrigin(new URL(request.url))) return false;
  const hash = await cookieHash(request);
  return !!(
    hash &&
    (await db
      .prepare("SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?")
      .bind(hash, Date.now())
      .first())
  );
}

// Fixed windows, enforced atomically in D1 across Worker isolates.
// Use only the Cloudflare-controlled connecting address. No raw IPs in storage.
async function throttle(request, db, now) {
  const ip = await digest(
    "atlas-ip:" + (request.headers.get("cf-connecting-ip") || "unknown"),
  );
  const limit = (id, seconds, max) =>
    db
      .prepare(
        "INSERT INTO atlas_attempts(id,attempts,expires) VALUES(?,1,?) " +
          "ON CONFLICT(id) DO UPDATE SET attempts=attempts+1 WHERE attempts<? " +
          "RETURNING attempts",
      )
      .bind(id, now + 1000 * seconds, max);
  const [, global, source] = await db.batch([
    db.prepare("DELETE FROM atlas_attempts WHERE expires<=?").bind(now),
    limit("account", 60, 60),
    limit(ip, 300, 10),
  ]);
  if (!global.results?.length || !source.results?.length) {
    return response(429, {
      "Retry-After": !global.results?.length ? "60" : "300",
    });
  }
  return null;
}

// Bound memory for both standard and chunked requests.
async function parseBody(request) {
  const max = 8192;
  if (!request.body || Number(request.headers.get("content-length")) > max)
    return null;
  const reader = request.body.getReader();
  const buf = new Uint8Array(max);
  let length = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (length + value.length > max) {
        await reader.cancel();
        return null;
      }
      buf.set(value, length);
      length += value.length;
    }
    return JSON.parse(new TextDecoder().decode(buf.subarray(0, length)));
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

export async function auth(request, db) {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!["/_atlas/login", "/_atlas/activate", "/_atlas/logout"].includes(path))
    return response(404);
  if (request.method !== "POST") return response(405, { Allow: "POST" });
  if (
    !secureOrigin(url) ||
    request.headers.get("origin") !== url.origin ||
    (request.headers.has("sec-fetch-site") &&
      request.headers.get("sec-fetch-site") !== "same-origin")
  )
    return response(403);
  if (path === "/_atlas/logout") {
    const hash = await cookieHash(request);
    if (hash)
      await db
        .prepare("DELETE FROM atlas_sessions WHERE hash=?")
        .bind(hash)
        .run();
    return response(200, cookie(url, "", 0));
  }
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  )
    return response(415);
  const data = await parseBody(request);
  if (typeof data?.password !== "string" || !digestFormat.test(data.password))
    return response(400);
  const activating = path === "/_atlas/activate";
  if (
    activating &&
    (typeof data.code !== "string" || !data.code || data.code.length > 4096)
  )
    return response(400);

  const now = Date.now();
  const limited = await throttle(request, db, now);
  if (limited) return limited;

  const owner = await db
    .prepare("SELECT server_salt FROM atlas_owner WHERE id=1")
    .first();
  if (!owner) return response(401);
  // Client PBKDF2 output is password-equivalent. Never persist or log it.
  const verifier = await digest(
    "atlas-verifier:v1:" + owner.server_salt + ":" + data.password,
  );
  // Consume the one-time code only if this UPDATE won the race.
  const success = activating
    ? await db
        .prepare(
          "UPDATE atlas_owner SET verifier=?, activation=NULL WHERE id=1 AND activation=? AND verifier IS NULL RETURNING id",
        )
        .bind(verifier, await digest(data.code))
        .first()
    : await db
        .prepare(
          "SELECT id FROM atlas_owner WHERE id=1 AND verifier=? AND activation IS NULL",
        )
        .bind(verifier)
        .first();
  if (!success) return response(401);

  const token = random();
  const prior = await cookieHash(request);
  await db.batch([
    db
      .prepare("DELETE FROM atlas_sessions WHERE expires<=? OR hash=?")
      .bind(now, prior),
    db
      .prepare("INSERT INTO atlas_sessions(hash,expires) VALUES(?,?)")
      .bind(await digest(token), now + 1000 * lifetime),
  ]);
  return response(200, cookie(url, token, lifetime));
}
