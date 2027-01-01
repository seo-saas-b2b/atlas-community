// Collaborators are independent credentials, never identities recovered by
// matching imported names, addresses or workspace metadata.
import {
  idleMilliseconds,
  sessionPreference,
  prepareSessions,
  sessionSeconds as lifetime,
  validateSession,
} from "./session.mjs";
import {
  cookie,
  cookieHash,
  digest,
  parseBody,
  publicSalt,
  secureOrigin,
  signedIn,
} from "./auth.mjs";

import {
  memberFactorSchema,
  memberFactorAction,
  memberFactorProof,
  memberFactorEnabled,
} from "./member-factor.mjs";

const day = 86400;
const roles = new Set(["viewer", "commenter", "editor"]);
const routes = new Set([
  "invite",
  "list",
  "revoke",
  "claim",
  "login",
  "password",
  "profile",
  "idle",
  "mfa-start",
  "mfa-enable",
  "mfa-disable",
]);
const prepared = new WeakSet();
const schema = [
  memberFactorSchema,
  `CREATE TABLE IF NOT EXISTS atlas_member_accounts (
    uid TEXT PRIMARY KEY NOT NULL, email TEXT UNIQUE NOT NULL,
    server_salt TEXT NOT NULL, verifier TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS atlas_member_sessions (
    hash TEXT PRIMARY KEY NOT NULL, uid TEXT NOT NULL, expires INTEGER NOT NULL, created INTEGER, touched INTEGER, idle_minutes INTEGER NOT NULL DEFAULT 0)`,
  "CREATE INDEX IF NOT EXISTS atlas_member_sessions_uid ON atlas_member_sessions(uid)",
  `CREATE TABLE IF NOT EXISTS atlas_member_invites (
    invite_id TEXT PRIMARY KEY NOT NULL, hash TEXT UNIQUE NOT NULL,
    wid TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL CHECK(role IN ('viewer','commenter','editor')),
    owner TEXT NOT NULL, expires INTEGER NOT NULL, claim TEXT UNIQUE, prior_uid TEXT,
    UNIQUE(wid,email))`,
];
export async function setupMembers(db) {
  if (prepared.has(db)) return;
  await db.batch(schema.map((sql) => db.prepare(sql)));
  prepared.add(db);
}
async function installed(db) {
  if (prepared.has(db)) return true;
  return !!(await db
    .prepare(
      "SELECT 1 FROM sqlite_master WHERE type='table' AND name='atlas_member_sessions'",
    )
    .first());
}

const random = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(32)), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
const validDigest = (value) =>
  typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
const address = (value) =>
  typeof value === "string" ? value.trim().toLowerCase() : "";
const validEmail = (value) =>
  value.length <= 254 &&
  /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(value);
const validId = (value) =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length < 280 &&
  !/[\u0000-\u001f<>]/.test(value);
const verifier = (salt, password) =>
  digest("atlas-member:v1:" + salt + ":" + password);
function reply(status, body = {}, headers = {}) {
  return Response.json(
    { ok: status === 200, ...body },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        ...headers,
      },
    },
  );
}

function sameOrigin(request) {
  const url = new URL(request.url);
  const site = request.headers.get("sec-fetch-site");
  return (
    secureOrigin(url) &&
    request.headers.get("origin") === url.origin &&
    (site === null || site === "same-origin") &&
    !request.headers.has("authorization")
  );
}

// Keep the owner and member rate limits separate. Everyone behind a local
// reverse proxy shares a source address, so also limit each email independently.
async function throttle(request, db, email) {
  const now = Date.now();
  const ip = await digest(
    "atlas-member-ip:" + (request.headers.get("cf-connecting-ip") || "unknown"),
  );
  const limit = (id, seconds, maximum) =>
    db
      .prepare(
        `INSERT INTO atlas_attempts(id,attempts,expires) VALUES(?,1,?)
      ON CONFLICT(id) DO UPDATE SET attempts=attempts+1 WHERE attempts<?
      RETURNING attempts`,
      )
      .bind(id, now + seconds * 1000, maximum);
  const [, global, source] = await db.batch([
    db.prepare("DELETE FROM atlas_attempts WHERE expires<=?").bind(now),
    limit("members:all", 60, 120),
    limit("members:ip:" + ip, 300, 50),
  ]);
  if (!global.results.length || !source.results.length)
    return reply(
      429,
      {},
      { "Retry-After": global.results.length ? "300" : "60" },
    );
  const [account] = await db.batch([
    limit("members:email:" + (await digest(email)), 300, 10),
  ]);
  if (!account.results.length) return reply(429, {}, { "Retry-After": "300" });
  return null;
}

const eligible = `EXISTS (SELECT 1 FROM members m WHERE m.uid=a.uid)
  AND NOT EXISTS (SELECT 1 FROM members m WHERE m.uid=a.uid AND m.role NOT IN ('viewer','commenter','editor'))`;
const active =
  `SELECT s.*, p.name, a.email
    FROM atlas_member_sessions s JOIN atlas_member_accounts a ON a.uid=s.uid
    JOIN people p ON p.id=a.uid
    WHERE s.hash=? AND s.expires>? AND ` + eligible;
export async function memberPrincipal(request, db, idleMinutes) {
  if (
    !secureOrigin(new URL(request.url)) ||
    request.headers.has("authorization")
  )
    return null;
  const hash = await cookieHash(request);
  if (!hash || !(await installed(db))) return null;
  const row = await db.prepare(active).bind(hash, Date.now()).first();
  if (
    !(await validateSession(
      db,
      "atlas_member_sessions",
      row,
      request,
      idleMinutes,
    ))
  )
    return null;
  return { uid: row.uid, name: row.name, email: row.email };
}
export async function memberLogout(request, db) {
  if (request.method !== "POST" || !sameOrigin(request)) return;
  const hash = await cookieHash(request);
  if (hash && (await installed(db)))
    await db
      .prepare("DELETE FROM atlas_member_sessions WHERE hash=?")
      .bind(hash)
      .run();
}

const ownerGuard = `EXISTS (
    SELECT 1 FROM atlas_sessions s, members m
    WHERE s.hash=? AND s.expires>? AND m.wid=? AND m.uid=? AND m.role='owner'
  )`;
async function manage(request, db, owner, action, data, idleMinutes) {
  if (!owner?.uid || !(await signedIn(request, db, idleMinutes)))
    return reply(401);
  const wid = data.id;
  if (!validId(wid)) return reply(400);
  const hash = await cookieHash(request),
    actor = owner.uid;
  const guard = () => [hash, Date.now(), wid, actor];
  const permitted = await db
    .prepare("SELECT 1 WHERE " + ownerGuard)
    .bind(...guard())
    .first();
  if (!permitted) return reply(403);
  await setupMembers(db);
  if (action === "list") {
    const rows = await db
      .prepare(
        `SELECT i.invite_id AS inviteId,i.email,i.role,i.expires,
        EXISTS(SELECT 1 FROM atlas_member_accounts a WHERE a.email=i.email) AS existing
        FROM atlas_member_invites i
        WHERE i.wid=? AND i.owner=? AND i.expires>? AND i.claim IS NULL AND ` +
          ownerGuard +
          " ORDER BY i.expires DESC, i.rowid DESC",
      )
      .bind(wid, actor, Date.now(), ...guard())
      .all();
    return reply(200, {
      invites: rows.results.map((row) => ({
        ...row,
        existing: !!row.existing,
      })),
    });
  }
  if (action === "revoke") {
    if (!validId(data.inviteId)) return reply(400);
    const removed = await db
      .prepare(
        "DELETE FROM atlas_member_invites WHERE wid=? AND owner=? AND invite_id=? AND " +
          ownerGuard,
      )
      .bind(wid, actor, data.inviteId, ...guard())
      .run();
    return reply(removed.meta.changes ? 200 : 409);
  }
  const email = address(data.email);
  if (
    !validEmail(email) ||
    email === address(owner.email) ||
    !roles.has(data.role)
  )
    return reply(400);
  const code = random(),
    inviteId = crypto.randomUUID(),
    expires = Date.now() + day * 1000;
  // Renewing the same invitation invalidates the previously issued code.
  // Never authorize using an email address supplied by the recipient alone.
  const [, issued] = await db.batch([
    db
      .prepare("DELETE FROM atlas_member_invites WHERE expires<=?")
      .bind(Date.now()),
    db
      .prepare(
        `INSERT INTO atlas_member_invites(invite_id,hash,wid,email,role,owner,expires,prior_uid)
        SELECT ?,?,?,?,?,?,?,(SELECT uid FROM atlas_member_accounts WHERE email=?)
        WHERE NOT EXISTS(
          SELECT 1 FROM members m JOIN people p ON p.id=m.uid
            WHERE m.wid=? AND lower(trim(p.email))=?)
        AND ((SELECT count(*) FROM atlas_member_invites WHERE wid=?)<100
          OR EXISTS(SELECT 1 FROM atlas_member_invites WHERE wid=? AND email=?))
        AND ` +
          ownerGuard +
          ` ON CONFLICT(wid,email) DO UPDATE SET
          invite_id=excluded.invite_id,hash=excluded.hash,role=excluded.role,
          owner=excluded.owner,expires=excluded.expires,prior_uid=excluded.prior_uid,claim=NULL
        RETURNING prior_uid`,
      )
      .bind(
        inviteId,
        await digest(code),
        wid,
        email,
        data.role,
        actor,
        expires,
        email,
        wid,
        email,
        wid,
        wid,
        email,
        ...guard(),
      ),
  ]);
  if (!issued.results.length) return reply(409);
  return reply(200, {
    code,
    inviteId,
    expires,
    existing: !!issued.results[0].prior_uid,
  });
}

function signed(url, token) {
  return reply(200, {}, cookie(url, token, lifetime));
}
async function authenticate(
  request,
  db,
  owner,
  action,
  data,
  installationKey,
  idleMinutes,
) {
  const url = new URL(request.url);
  const changing = action === "password",
    claiming = action === "claim";
  const mfa = action.startsWith("mfa-");
  const member =
    changing || mfa ? await memberPrincipal(request, db, idleMinutes) : null;
  if ((changing || mfa) && !member) return reply(401);
  const email = member?.email ?? address(data.email);
  if (
    !validEmail(email) ||
    !validDigest(data.password) ||
    (claiming && !validDigest(data.code)) ||
    (changing &&
      (!validDigest(data.newPassword) || data.newPassword === data.password))
  )
    return reply(400);
  // Anonymous traffic cannot provision member tables or obtain an owner
  // credential. Only the owner can start an invitation on a new installation.
  if (!(await installed(db))) return reply(401);
  const limited = await throttle(request, db, email);
  if (limited) return limited;
  const account = await db
    .prepare("SELECT uid,server_salt FROM atlas_member_accounts WHERE email=?")
    .bind(email)
    .first();
  const prior = await cookieHash(request);
  const pass = await verifier(account?.server_salt ?? random(), data.password);
  if (member && account?.uid !== member.uid) return reply(401);
  if (mfa)
    return memberFactorAction({
      db,
      installationKey,
      action,
      uid: member.uid,
      email: member.email,
      host: url.host,
      session: prior,
      pass,
      otp: data.otp,
    });
  const factor = await memberFactorProof({
    db,
    installationKey,
    uid: account?.uid,
    pass,
    session: changing ? prior : null,
    otp: data.otp,
  });
  if (factor instanceof Response) return factor;
  const guard = " AND (" + factor.guard + ")";
  // The token proof and the protected mutation share a single transaction.
  // An authenticator enabled concurrently cannot be bypassed by a stale login.
  const apply = async (operations) => {
    const results = await db.batch([...factor.begin, ...operations]);
    return results[factor.begin.length];
  };
  if (changing) {
    const nextSalt = random();
    const nextVerifier = await verifier(nextSalt, data.newPassword);
    const changed = await apply([
      db
        .prepare(
          `UPDATE atlas_member_accounts SET server_salt=?,verifier=?
         WHERE uid=? AND server_salt=? AND verifier=? AND uid IN (SELECT uid FROM (` +
            active +
            "))" +
            guard +
            " RETURNING uid",
        )
        .bind(
          nextSalt,
          nextVerifier,
          member.uid,
          account.server_salt,
          pass,
          prior,
          Date.now(),
          ...factor.args,
        ),
      db
        .prepare(
          `DELETE FROM atlas_member_sessions WHERE uid=? AND EXISTS(
          SELECT 1 FROM atlas_member_accounts WHERE uid=? AND server_salt=?)`,
        )
        .bind(member.uid, member.uid, nextSalt),
    ]);
    if (!changed.results.length) return reply(401);
    return reply(200, {}, cookie(url, "", 0));
  }
  if (await signedIn(request, db, idleMinutes)) return reply(403);
  await prepareSessions(db, "atlas_member_sessions", idleMinutes);
  const token = random(),
    hash = await digest(token),
    now = Date.now();
  const cleanup = db
    .prepare(
      `DELETE FROM atlas_member_sessions WHERE expires<=? OR
       (hash=? AND EXISTS(SELECT 1 FROM atlas_member_sessions WHERE hash=?))`,
    )
    .bind(now, prior, hash);
  if (!claiming) {
    const result = await apply([
      db
        .prepare(
          `INSERT INTO atlas_member_sessions(hash,uid,expires,created,touched)
         SELECT ?,a.uid,?,?,? FROM atlas_member_accounts a JOIN people p ON p.id=a.uid
         WHERE a.email=? AND a.server_salt=? AND a.verifier=? AND ` +
            eligible +
            guard +
            " RETURNING uid",
        )
        .bind(
          hash,
          now + idleMilliseconds(idleMinutes),
          now,
          now,
          email,
          account?.server_salt ?? "",
          pass,
          ...factor.args,
        ),
      cleanup,
    ]);
    return result.results.length ? signed(url, token) : reply(401);
  }
  const name = typeof data.name === "string" ? data.name.trim() : "";
  if (!name || name.length > 100 || /[\u0000-\u001f\u007f<>]/.test(name))
    return reply(400);
  const uid = account?.uid ?? "collab-" + crypto.randomUUID();
  const marker = random();
  // Only the transaction that sets this private marker can consume the
  // invitation. Every later mutation in the batch requires the same marker.
  // Existing accounts must authenticate with their own current password.
  const allowed = account
    ? `EXISTS(SELECT 1 FROM atlas_member_accounts a
       WHERE a.uid=? AND a.email=? AND a.server_salt=? AND a.verifier=? AND ` +
      eligible +
      ")"
    : "NOT EXISTS(SELECT 1 FROM atlas_member_accounts WHERE email=?)";
  const params = account ? [uid, email, account.server_salt, pass] : [email];
  const operations = [
    db
      .prepare(
        `UPDATE atlas_member_invites SET claim=?
       WHERE hash=? AND email=? AND owner=? AND expires>? AND claim IS NULL
       AND (prior_uid IS NULL OR prior_uid=?)
       AND EXISTS(SELECT 1 FROM members m WHERE m.wid=atlas_member_invites.wid
          AND m.uid=atlas_member_invites.owner AND m.role='owner')
       AND NOT EXISTS(SELECT 1 FROM members m JOIN people p ON p.id=m.uid
         WHERE m.wid=atlas_member_invites.wid AND (m.uid=? OR lower(trim(p.email))=?))
       AND ` +
          allowed +
          guard +
          " RETURNING wid",
      )
      .bind(
        marker,
        await digest(data.code),
        email,
        owner.uid,
        now,
        uid,
        uid,
        email,
        ...params,
        ...factor.args,
      ),
  ];
  if (!account) {
    const salt = random();
    operations.push(
      db
        .prepare(
          `INSERT INTO atlas_member_accounts(uid,email,server_salt,verifier)
         SELECT ?,email,?,? FROM atlas_member_invites WHERE claim=?`,
        )
        .bind(uid, salt, await verifier(salt, data.password), marker),
      db
        .prepare(
          `INSERT INTO people(id,name,email,language)
         SELECT ?,?,email,'en' FROM atlas_member_invites WHERE claim=?`,
        )
        .bind(uid, name, marker),
    );
  }
  operations.push(
    // Invitations to other workspaces now belong to this identity. Removing
    // the final membership will also retire its outstanding invitation codes.
    db
      .prepare(
        `UPDATE atlas_member_invites SET prior_uid=?
       WHERE email=? AND prior_uid IS NULL AND EXISTS (
          SELECT 1 FROM atlas_member_invites WHERE claim=?)`,
      )
      .bind(uid, email, marker),
    db
      .prepare(
        `INSERT INTO members(wid,uid,role)
       SELECT wid,?,role FROM atlas_member_invites WHERE claim=?`,
      )
      .bind(uid, marker),
    db
      .prepare(
        `UPDATE spaces SET accessVersion=accessVersion+1
        WHERE id=(SELECT wid FROM atlas_member_invites WHERE claim=?)`,
      )
      .bind(marker),
    db
      .prepare(
        `INSERT INTO accessLog(id,wid,actor,action,detail,created)
       SELECT ?,wid,email,'join',role,? FROM atlas_member_invites WHERE claim=?`,
      )
      .bind(crypto.randomUUID(), now, marker),
    db
      .prepare(
        `INSERT INTO atlas_member_sessions(hash,uid,expires,created,touched)
       SELECT ?,?,?,?,? FROM atlas_member_invites WHERE claim=?`,
      )
      .bind(hash, uid, now + idleMilliseconds(idleMinutes), now, now, marker),
    db.prepare("DELETE FROM atlas_member_invites WHERE claim=?").bind(marker),
    cleanup,
  );
  const claimed = await apply(operations);
  return claimed.results.length ? signed(url, token) : reply(401);
}

export async function memberAuth(
  request,
  db,
  owner,
  installationKey,
  idleMinutes,
) {
  const path = new URL(request.url).pathname;
  const action = path.startsWith("/_atlas/member-")
    ? path.slice("/_atlas/member-".length)
    : "";
  if (!routes.has(action)) return reply(404);
  if (request.method !== "POST") return reply(405, {}, { Allow: "POST" });
  if (!sameOrigin(request)) return reply(403);
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  )
    return reply(415);
  const data = await parseBody(request);
  if (!data || typeof data !== "object" || Array.isArray(data))
    return reply(400);
  if (["invite", "list", "revoke"].includes(action))
    return manage(request, db, owner, action, data, idleMinutes);
  if (action === "idle") {
    if (!(await memberPrincipal(request, db, idleMinutes))) return reply(401);
    const result = await sessionPreference(
      db,
      "atlas_member_sessions",
      await cookieHash(request),
      idleMinutes,
      data,
    );
    return reply(result.status, result.data);
  }
  if (action === "profile") {
    const principal = await memberPrincipal(request, db, idleMinutes);
    return principal
      ? reply(200, {
          ...principal,
          salt: await publicSalt(db),
          mfaEnabled: await memberFactorEnabled(db, principal.uid),
        })
      : reply(401);
  }
  return authenticate(
    request,
    db,
    owner,
    action,
    data,
    installationKey,
    idleMinutes,
  );
}
