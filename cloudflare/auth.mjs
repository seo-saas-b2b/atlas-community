// Installation-owner sessions stay separate from collaborator identities.
import {
  idleMilliseconds,
  idlePolicy,
  sessionPreference,
  prepareSessions,
  sessionSeconds as lifetime,
  validateSession,
} from "./session.mjs";
import { provisionTotp, verifyTotp } from "./totp.mjs";

const totpSchema =
  "CREATE TABLE IF NOT EXISTS atlas_totp (id INTEGER PRIMARY KEY CHECK(id=1), encrypted TEXT NOT NULL, session_hash TEXT, expires INTEGER NOT NULL, last_step INTEGER NOT NULL, claim TEXT)";
const recoverySchema =
  "CREATE TABLE IF NOT EXISTS atlas_recovery (id INTEGER PRIMARY KEY CHECK(id=1), code_hash TEXT NOT NULL, expires INTEGER NOT NULL)";
export const authSchema = [
  recoverySchema,
  totpSchema,
  "CREATE TABLE IF NOT EXISTS atlas_owner (id INTEGER PRIMARY KEY CHECK(id=1), activation TEXT, public_salt TEXT NOT NULL, server_salt TEXT NOT NULL, verifier TEXT, CHECK((activation IS NULL) <> (verifier IS NULL)))",
  "CREATE TABLE IF NOT EXISTS atlas_sessions (hash TEXT PRIMARY KEY NOT NULL, expires INTEGER NOT NULL, created INTEGER, touched INTEGER, idle_minutes INTEGER NOT NULL DEFAULT 0)",
  "CREATE TABLE IF NOT EXISTS atlas_attempts (id TEXT PRIMARY KEY NOT NULL, attempts INTEGER NOT NULL, expires INTEGER NOT NULL)",
];
const ready = new WeakSet();
const factorReady = new WeakSet();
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
  factorReady.add(db);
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

export function cookie(url, value, seconds) {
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

function cookieToken(request) {
  const name = cookieName(new URL(request.url));
  const tokens = (request.headers.get("cookie") || "")
    .split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(name + "="));
  if (tokens.length !== 1) return null;
  const token = tokens[0].slice(name.length + 1);
  return digestFormat.test(token) ? token : null;
}

export async function cookieHash(request) {
  const token = cookieToken(request);
  return token ? digest(token) : null;
}

// A document can outlive its cookie when another tab changes accounts. Give
// it a separate, non-authorizing precondition, never the session or DB hash.
// No extra database reads. Request authentication remains mandatory.
export async function documentContext(request) {
  const token = cookieToken(request);
  return token
    ? (await digest("atlas-document:v1:" + token)).slice(0, 32)
    : null;
}

export async function signedIn(request, db, idleMinutes) {
  if (!secureOrigin(new URL(request.url))) return false;
  const hash = await cookieHash(request);
  if (!hash) return false;
  const row = await db
    .prepare("SELECT * FROM atlas_sessions WHERE hash=? AND expires>?")
    .bind(hash, Date.now())
    .first();
  return validateSession(db, "atlas_sessions", row, request, idleMinutes);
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
export async function parseBody(request) {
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

export async function auth(request, db, installationKey, idleMinutes) {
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
  if (securityRoutes.has(path))
    return securityAction(request, db, url, data, installationKey, idleMinutes);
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

  // Older owner installations have no factor table yet. Migrate only
  // following a valid password check, never on a failed sign-in.
  if (!factorReady.has(db)) {
    await db.prepare(totpSchema).run();
    factorReady.add(db);
  }
  const factor = await authorizeFactor(
    db,
    installationKey,
    data.otp,
    verifier,
    null,
  );
  if (factor instanceof Response) return factor;
  await prepareSessions(db, "atlas_sessions", idleMinutes);
  const token = random();
  const prior = await cookieHash(request);
  // A concurrent password rotation or MFA enrollment may have invalidated
  // this sign-in. Recheck both factors when the session is issued.
  const statements = [
    ...factor.begin,
    db
      .prepare(
        "DELETE FROM atlas_sessions WHERE expires<=? OR (hash=? AND " +
          factor.guard +
          ")",
      )
      .bind(now, prior, ...factor.args),
    db
      .prepare(
        "INSERT INTO atlas_sessions(hash,expires,created,touched) SELECT ?,?,?,? FROM atlas_owner WHERE id=1 AND activation IS NULL AND verifier=? AND server_salt=? AND " +
          factor.guard +
          " RETURNING expires",
      )
      .bind(
        await digest(token),
        now + idleMilliseconds(idleMinutes),
        now,
        now,
        verifier,
        owner.server_salt,
        ...factor.args,
      ),
  ];
  const issued = (await db.batch(statements)).at(-1);
  if (!issued.results?.length) return response(401);
  return response(200, cookie(url, token, lifetime));
}

const securityRoutes = new Set([
  "/_atlas/sessions",
  "/_atlas/idle",
  "/_atlas/revoke-sessions",
  "/_atlas/password",
  "/_atlas/recovery-code",
  "/_atlas/revoke-recovery",
  "/_atlas/recover",
  "/_atlas/mfa-start",
  "/_atlas/mfa-enable",
  "/_atlas/mfa-disable",
]);
const recoveryLifetime = 180 * 86400 * 1000;
const validDigest = (v) => typeof v === "string" && digestFormat.test(v);
const liveSession =
  "EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)";

// No user agent, raw IP, session token or credential digest reaches the client.
// Report the effective deadline, which moves with activity until the absolute cap.
async function describeSessions(db, hash, now, idleMinutes) {
  const [owner, active] = await db.batch([
    db
      .prepare(
        "SELECT public_salt, EXISTS (SELECT 1 FROM atlas_totp WHERE id=1 AND session_hash IS NULL) AS mfaEnabled, (SELECT expires FROM atlas_recovery WHERE id=1 AND expires>?) AS recoveryExpires FROM atlas_owner WHERE id=1 AND activation IS NULL AND " +
          liveSession,
      )
      .bind(now, hash, now),
    db
      .prepare(
        "SELECT hash=? AS current,created,idle_minutes,min(expires,touched+?) AS expires FROM atlas_sessions WHERE expires>? AND touched>? AND " +
          liveSession +
          " ORDER BY current DESC, expires DESC",
      )
      .bind(
        hash,
        idleMilliseconds(idleMinutes),
        now,
        now - idleMilliseconds(idleMinutes),
        hash,
        now,
      ),
  ]);
  const row = owner.results[0];
  if (!row) return response(401);
  return response(
    200,
    {},
    {
      salt: row.public_salt,
      idle: idlePolicy(
        idleMinutes,
        active.results.find((s) => s.current)?.idle_minutes ?? 0,
      ),
      recoveryExpires: row.recoveryExpires,
      mfaEnabled: !!row.mfaEnabled,
      sessions: active.results.map((s) => ({
        current: !!s.current,
        created: s.created,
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
  factor,
) {
  const fresh = random();
  const next = await digest(
    "atlas-verifier:v1:" + fresh + ":" + data.newPassword,
  );
  let condition, args;
  const clear = [];
  if (recovery) {
    condition =
      "EXISTS (SELECT 1 FROM atlas_recovery WHERE id=1 AND code_hash=? AND expires>?)";
    args = [await digest(data.code), now];
    // Optional tables may appear concurrently with the first ever
    // enrollment, import or invitation. If so, preserve the recovery
    // code for retry instead of leaving newly issued credentials alive.
    const available = await db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('atlas_totp','atlas_import_jobs','atlas_member_sessions','atlas_member_invites')",
      )
      .all();
    const tables = new Set(available.results.map((row) => row.name));
    for (const table of [
      "atlas_totp",
      "atlas_import_jobs",
      "atlas_member_sessions",
      "atlas_member_invites",
    ]) {
      if (!tables.has(table)) {
        condition +=
          " AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE type='table' AND name=?)";
        args.push(table);
      } else if (
        table === "atlas_totp" &&
        !(await db.prepare("SELECT 1 FROM atlas_totp").first())
      ) {
        condition += " AND NOT EXISTS (SELECT 1 FROM atlas_totp)";
      } else {
        clear.push(
          table === "atlas_import_jobs"
            ? "UPDATE atlas_import_jobs SET secret=NULL,expires=0,tag=NULL,rev=rev+1 WHERE kind='mcp' AND "
            : "DELETE FROM " + table + " WHERE ",
        );
      }
    }
  } else {
    condition = "verifier=? AND " + liveSession + " AND " + factor.guard;
    args = [current, session, now, ...factor.args];
  }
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
        .prepare("DELETE FROM grants WHERE kind IN ('agent','columnMember') AND " + winner)
        .bind(fresh),
    );
    for (const statement of clear)
      changes.push(db.prepare(statement + winner).bind(fresh));
  }
  const begin = factor?.begin ?? [];
  const changed = (await db.batch([...begin, ...changes]))[begin.length];
  return changed.results.length
    ? response(200, cookie(url, "", 0))
    : response(401);
}

async function securityAction(
  request,
  db,
  url,
  data,
  installationKey,
  idleMinutes,
) {
  const path = url.pathname;
  const recovery = path === "/_atlas/recover";
  if (request.headers.has("authorization")) return response(403);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return response(400);
  const session = recovery ? null : await cookieHash(request);
  if (!recovery) {
    if (!session || !(await signedIn(request, db, idleMinutes)))
      return response(401);
    // New installs already contain these tables. This also handles older
    // installations without changing their owner or workspace records.
    await setupAuth(db);
  }
  if (path === "/_atlas/idle") {
    const result = await sessionPreference(
      db,
      "atlas_sessions",
      session,
      idleMinutes,
      data,
    );
    return response(result.status, {}, result.data);
  }
  if (path === "/_atlas/sessions")
    return describeSessions(db, session, Date.now(), idleMinutes);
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
  const verified = await db
    .prepare(
      "SELECT 1 FROM atlas_owner WHERE id=1 AND activation IS NULL AND verifier=?",
    )
    .bind(current)
    .first();
  if (!verified) return response(401);
  if (path === "/_atlas/mfa-start")
    return startEnrollment(db, installationKey, url, session, current);
  if (path === "/_atlas/mfa-enable")
    return confirmEnrollment(db, installationKey, session, current, data.otp);
  const factor = await authorizeFactor(
    db,
    installationKey,
    data.otp,
    current,
    session,
  );
  if (factor instanceof Response) return factor;
  if (path === "/_atlas/mfa-disable") {
    if (!factor.active) return response(409);
    const results = await db.batch([
      ...factor.begin,
      db
        .prepare("DELETE FROM atlas_sessions WHERE hash<>? AND " + factor.guard)
        .bind(session, ...factor.args),
      db
        .prepare("DELETE FROM atlas_totp WHERE id=1 AND claim=? RETURNING id")
        .bind(...factor.args),
    ]);
    return response(results.at(-1).results.length ? 200 : 401);
  }
  if (path === "/_atlas/password")
    return rotateCredential(
      db,
      url,
      data,
      session,
      current,
      false,
      Date.now(),
      factor,
    );
  const proof =
    "id=1 AND activation IS NULL AND verifier=? AND " +
    liveSession +
    " AND " +
    factor.guard;
  if (path === "/_atlas/revoke-recovery") {
    const deleted = await db.batch([
      ...factor.begin,
      db
        .prepare(
          "DELETE FROM atlas_recovery WHERE id=1 AND EXISTS(SELECT 1 FROM atlas_owner WHERE " +
            proof +
            ") RETURNING id",
        )
        .bind(current, session, Date.now(), ...factor.args),
    ]);
    return response(deleted.at(-1).results.length ? 200 : 401);
  }
  return issueRecoveryCode(db, session, current, factor);
}

async function issueRecoveryCode(
  db,
  session,
  current,
  factor,
  signOutOthers = false,
  now = Date.now(),
) {
  const code = random();
  const expires = now + recoveryLifetime;
  const proof =
    "id=1 AND activation IS NULL AND verifier=? AND " +
    liveSession +
    " AND " +
    factor.guard;
  const installed = await db.batch([
    ...factor.begin,
    ...(signOutOthers
      ? [
          db
            .prepare(
              "DELETE FROM atlas_sessions WHERE hash<>? AND " + factor.guard,
            )
            .bind(session, ...factor.args),
        ]
      : []),
    db
      .prepare(
        "INSERT INTO atlas_recovery(id,code_hash,expires) SELECT 1,?,? FROM atlas_owner WHERE " +
          proof +
          " ON CONFLICT(id) DO UPDATE SET code_hash=excluded.code_hash,expires=excluded.expires RETURNING id",
      )
      .bind(await digest(code), expires, current, session, now, ...factor.args),
  ]);
  if (!installed.at(-1).results.length) return response(401);
  return response(200, {}, { code, expires });
}

const activeFactor =
  "SELECT 1 FROM atlas_totp WHERE id=1 AND session_hash IS NULL";
const reauthenticated =
  "EXISTS (SELECT 1 FROM atlas_owner WHERE id=1 AND activation IS NULL AND verifier=?)";

// Every conditional mutation shares an unguessable receipt with the
// counter update that precedes it in the same transaction. A losing request
// cannot reuse the winner's counter, even when both submitted the same code.
function claimed(statement, nonce) {
  return {
    active: true,
    begin: [statement],
    guard: "EXISTS (" + activeFactor + " AND claim=?)",
    args: [nonce],
  };
}

async function authorizeFactor(db, installationKey, otp, current, session) {
  const factor = await db
    .prepare(
      "SELECT encrypted,last_step FROM atlas_totp WHERE id=1 AND session_hash IS NULL",
    )
    .first();
  if (!factor)
    return {
      active: false,
      begin: [],
      guard: "NOT EXISTS (" + activeFactor + ")",
      args: [],
    };
  if (otp === undefined || otp === "")
    return response(401, {}, { mfaRequired: true });
  const now = Date.now();
  const step = await verifyTotp(installationKey, factor.encrypted, otp, now);
  if (step === null || step <= factor.last_step) return response(401);
  const nonce = random();
  const statement = db
    .prepare(
      "UPDATE atlas_totp SET last_step=?,claim=? WHERE id=1 AND session_hash IS NULL AND encrypted=? AND last_step<? AND " +
        reauthenticated +
        (session ? " AND " + liveSession : ""),
    )
    .bind(
      step,
      nonce,
      factor.encrypted,
      step,
      current,
      ...(session ? [session, now] : []),
    );
  return claimed(statement, nonce);
}

async function startEnrollment(db, installationKey, url, session, current) {
  const { encrypted, secret, uri } = await provisionTotp(
    installationKey,
    "owner@" + url.host,
  );
  const now = Date.now(),
    expires = now + 600000;
  // An active authenticator can only be removed with an existing factor
  // or through emergency account recovery. A new enrollment cannot replace it.
  const enabled = await db
    .prepare(
      "INSERT INTO atlas_totp(id,encrypted,session_hash,expires,last_step) SELECT 1,?,?,?,-1 WHERE " +
        reauthenticated +
        " AND " +
        liveSession +
        " ON CONFLICT(id) DO UPDATE SET encrypted=excluded.encrypted,session_hash=excluded.session_hash,expires=excluded.expires,last_step=-1,claim=NULL WHERE atlas_totp.session_hash IS NOT NULL RETURNING id",
    )
    .bind(encrypted, session, expires, current, session, now)
    .first();
  if (!enabled) return response(409);
  return response(200, {}, { secret, uri, expires });
}

async function confirmEnrollment(db, installationKey, session, current, otp) {
  const now = Date.now();
  const pending = await db
    .prepare(
      "SELECT encrypted FROM atlas_totp WHERE id=1 AND session_hash=? AND expires>?",
    )
    .bind(session, now)
    .first();
  if (!pending) return response(409);
  const step = await verifyTotp(installationKey, pending.encrypted, otp, now);
  if (step === null) return response(401);
  const nonce = random();
  const statement = db
    .prepare(
      "UPDATE atlas_totp SET session_hash=NULL,expires=0,last_step=?,claim=? WHERE id=1 AND session_hash=? AND encrypted=? AND expires>? AND " +
        reauthenticated +
        " AND " +
        liveSession,
    )
    .bind(step, nonce, session, pending.encrypted, now, current, session, now);
  return issueRecoveryCode(
    db,
    session,
    current,
    claimed(statement, nonce),
    true,
    now,
  );
}
