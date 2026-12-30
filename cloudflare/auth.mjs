// One private owner per D1 installation. No identity bindings from request headers.
const recoverySchema =
  "CREATE TABLE IF NOT EXISTS atlas_recovery (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL, expires INTEGER NOT NULL)";
export const authSchema = [
  recoverySchema,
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

function response(status, extra = {}, data = {}) {
  return Response.json(
    { ok: status === 200, ...data },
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

export async function cookieHash(request) {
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
  if (
    !securityRoutes.has(path) &&
    !["/_atlas/login", "/_atlas/activate", "/_atlas/logout"].includes(path)
  )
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
  if (securityRoutes.has(path)) return securityAction(request, db, url, data);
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
  // A concurrent password rotation may have invalidated this login after
  // verification. Recheck the verifier in the session-issuing transaction.
  const [, issued] = await db.batch([
    db
      .prepare("DELETE FROM atlas_sessions WHERE expires<=? OR hash=?")
      .bind(now, prior),
    db
      .prepare(
        "INSERT INTO atlas_sessions(hash,expires) SELECT ?,? FROM atlas_owner WHERE id=1 AND activation IS NULL AND verifier=? AND server_salt=? RETURNING expires",
      )
      .bind(
        await digest(token),
        now + 1000 * lifetime,
        verifier,
        owner.server_salt,
      ),
  ]);
  if (!issued.results?.length) return response(401);
  return response(200, cookie(url, token, lifetime));
}

const securityRoutes = new Set([
  "/_atlas/sessions",
  "/_atlas/revoke-sessions",
  "/_atlas/password",
  "/_atlas/recovery-code",
  "/_atlas/revoke-recovery",
  "/_atlas/recover",
]);
const recoveryLifetime = 180 * 86400 * 1000;
const validDigest = (v) => typeof v === "string" && digestFormat.test(v);
const liveSession =
  "EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)";

// No user agent, raw IP, session token or credential digest reaches the client.
// Existing installations use fixed 14-day sessions, so their issuance times
// can be inferred without rebuilding the session table.
async function describeSessions(db, hash, now) {
  const [owner, active] = await db.batch([
    db
      .prepare(
        "SELECT public_salt, (SELECT expires FROM atlas_recovery WHERE id=1 AND expires>?) AS recoveryExpires FROM atlas_owner WHERE id=1 AND activation IS NULL AND " +
          liveSession,
      )
      .bind(now, hash, now),
    db
      .prepare(
        "SELECT hash=? AS current,expires FROM atlas_sessions WHERE expires>? AND " +
          liveSession +
          " ORDER BY current DESC, expires DESC",
      )
      .bind(hash, now, hash, now),
  ]);
  const row = owner.results[0];
  if (!row) return response(401);
  return response(
    200,
    {},
    {
      salt: row.public_salt,
      recoveryExpires: row.recoveryExpires,
      sessions: active.results.map((s) => ({
        current: !!s.current,
        created: s.expires - 1000 * lifetime,
        expires: s.expires,
      })),
    },
  );
}

async function clearSessions(db, hash, url, scope, now) {
  if (scope !== "all" && scope !== "others") return response(400);
  const all = scope === "all";
  const [active, others] = await db.batch([
    db
      .prepare("SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?")
      .bind(hash, now),
    db
      .prepare(
        "DELETE FROM atlas_sessions WHERE hash<>? AND expires>? AND " +
          liveSession +
          " RETURNING expires",
      )
      .bind(hash, now, hash, now),
    ...(all
      ? [db.prepare("DELETE FROM atlas_sessions WHERE hash=?").bind(hash)]
      : []),
  ]);
  if (!active.results.length) return response(401);
  return response(200, all ? cookie(url, "", 0) : {}, {
    revoked: others.results.length + Number(all),
  });
}

// A password change and a code redemption use the same atomic rotation.
// Only the transaction that sets this fresh server salt may invalidate
// credentials. A failure at any point rolls back the complete operation.
async function rotateCredential(
  db,
  url,
  data,
  session,
  current,
  recovery,
  now,
) {
  const fresh = random();
  const next = await digest(
    "atlas-verifier:v1:" + fresh + ":" + data.newPassword,
  );
  // Import tables are created lazily. If the first import starts during
  // discovery, fail closed and let the owner retry with the unconsumed code.
  const imports =
    "SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_import_jobs'";
  const hasImports = recovery && (await db.prepare(imports).first());
  const condition = recovery
    ? "EXISTS (SELECT 1 FROM atlas_recovery WHERE id=1 AND code_hash=? AND expires>?)" +
      (hasImports ? "" : " AND NOT EXISTS (" + imports + ")")
    : "verifier=? AND " + liveSession;
  const args = recovery
    ? [await digest(data.code), now]
    : [current, session, now];
  const winner =
    "EXISTS (SELECT 1 FROM atlas_owner WHERE id=1 AND server_salt=?)";
  const changes = [
    db
      .prepare(
        "UPDATE atlas_owner SET verifier=?,server_salt=? WHERE id=1 AND activation IS NULL AND verifier IS NOT NULL AND " +
          condition +
          " RETURNING id",
      )
      .bind(next, fresh, ...args),
    db.prepare("DELETE FROM atlas_recovery WHERE " + winner).bind(fresh),
    db.prepare("DELETE FROM atlas_sessions WHERE " + winner).bind(fresh),
  ];
  if (recovery) {
    // The revision check makes an approved preview stale even after
    // an operator has issued a new import token.
    changes.push(
      db
        .prepare("DELETE FROM grants WHERE kind='agent' AND " + winner)
        .bind(fresh),
    );
    if (hasImports)
      changes.push(
        db
          .prepare(
            "UPDATE atlas_import_jobs SET secret=NULL,expires=0,tag=NULL,rev=rev+1 WHERE kind='mcp' AND " +
              winner,
          )
          .bind(fresh),
      );
  }
  const [changed] = await db.batch(changes);
  return changed.results.length
    ? response(200, cookie(url, "", 0))
    : response(401);
}

async function securityAction(request, db, url, data) {
  const path = url.pathname;
  const recovery = path === "/_atlas/recover";
  if (request.headers.has("authorization")) return response(403);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return response(400);
  const session = recovery ? null : await cookieHash(request);
  if (!recovery) {
    if (!session || !(await signedIn(request, db))) return response(401);
    // New installs already contain these tables. This also handles older
    // installations without changing their owner or workspace records.
    await setupAuth(db);
  }
  if (path === "/_atlas/sessions")
    return describeSessions(db, session, Date.now());
  if (path === "/_atlas/revoke-sessions")
    return clearSessions(db, session, url, data.scope, Date.now());
  if (recovery ? !validDigest(data.code) : !validDigest(data.password))
    return response(400);
  if (
    (recovery || path === "/_atlas/password") &&
    (!validDigest(data.newPassword) || data.newPassword === data.password)
  )
    return response(400);
  const limited = await throttle(request, db, Date.now());
  if (limited) return limited;
  if (recovery) {
    // An unauthenticated recovery attempt must not provision anything.
    const exists = await db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_recovery'",
      )
      .first();
    if (!exists) return response(401);
    return rotateCredential(db, url, data, null, null, true, Date.now());
  }
  const owner = await db
    .prepare(
      "SELECT server_salt FROM atlas_owner WHERE id=1 AND activation IS NULL",
    )
    .first();
  if (!owner) return response(401);
  const current = await digest(
    "atlas-verifier:v1:" + owner.server_salt + ":" + data.password,
  );
  if (path === "/_atlas/password")
    return rotateCredential(db, url, data, session, current, false, Date.now());
  const proof = "id=1 AND activation IS NULL AND verifier=? AND " + liveSession;
  if (path === "/_atlas/revoke-recovery") {
    const deleted = await db
      .prepare(
        "DELETE FROM atlas_recovery WHERE id=1 AND EXISTS(SELECT 1 FROM atlas_owner WHERE " +
          proof +
          ") RETURNING id",
      )
      .bind(current, session, Date.now())
      .first();
    return response(deleted ? 200 : 401);
  }
  const code = random();
  const expires = Date.now() + recoveryLifetime;
  const installed = await db
    .prepare(
      "INSERT INTO atlas_recovery(id,code_hash,expires) SELECT 1,?,? FROM atlas_owner WHERE " +
        proof +
        " ON CONFLICT(id) DO UPDATE SET code_hash=excluded.code_hash,expires=excluded.expires RETURNING id",
    )
    .bind(await digest(code), expires, current, session, Date.now())
    .first();
  if (!installed) return response(401);
  return response(200, {}, { code, expires });
}
