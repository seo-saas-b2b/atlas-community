// Collaborator MFA uses a separate encrypted seed per authenticated account.
// It never grants access to the owner's recovery or session-management APIs.
import { provisionTotp, verifyTotp } from "./totp.mjs";

export const memberFactorSchema = `CREATE TABLE IF NOT EXISTS atlas_member_totp (
  uid TEXT PRIMARY KEY NOT NULL, encrypted TEXT NOT NULL, session_hash TEXT,
  expires INTEGER NOT NULL, last_step INTEGER NOT NULL, claim TEXT)`;

const reply = (status, body = {}) =>
  Response.json(
    { ok: status === 200, ...body },
    {
      status,
      headers: {
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    },
  );
const active =
  "SELECT 1 FROM atlas_member_totp f WHERE f.uid=? AND f.session_hash IS NULL";
const reauth = `EXISTS(
  SELECT 1 FROM atlas_member_accounts a WHERE a.uid=? AND a.verifier=?
  AND EXISTS(SELECT 1 FROM members m WHERE m.uid=a.uid)
  AND NOT EXISTS(SELECT 1 FROM members m WHERE m.uid=a.uid AND m.role NOT IN ('viewer','commenter','editor'))
)`;
const liveSession = `EXISTS(
  SELECT 1 FROM atlas_member_sessions s WHERE s.uid=? AND s.hash=? AND s.expires>?
)`;

export async function memberFactorEnabled(db, uid) {
  return !!(await db.prepare(active).bind(uid).first());
}

// The surrounding login, invitation or password operation prepends begin
// to its atomic batch, adding the returned predicate to the credential write.
// Enabled accounts must win a per-counter claim. Unenrolled accounts must
// still be unenrolled at the exact moment the write takes effect.
export async function memberFactorProof({
  db,
  installationKey,
  uid,
  pass,
  session,
  otp,
}) {
  if (!uid) return { begin: [], guard: "1", args: [] };
  const factor = await db
    .prepare(
      "SELECT encrypted,last_step FROM atlas_member_totp WHERE uid=? AND session_hash IS NULL",
    )
    .bind(uid)
    .first();
  if (!factor)
    return { begin: [], guard: "NOT EXISTS (" + active + ")", args: [uid] };
  const verified = await db
    .prepare("SELECT 1 WHERE " + reauth)
    .bind(uid, pass)
    .first();
  if (!verified) return reply(401);
  if (otp === undefined || otp === "") return reply(401, { mfaRequired: true });
  const now = Date.now();
  const step = await verifyTotp(
    installationKey,
    factor.encrypted,
    otp,
    now,
    uid,
  );
  if (step === null || step <= factor.last_step) return reply(401);
  const nonce = crypto.randomUUID();
  const claim = db
    .prepare(
      "UPDATE atlas_member_totp SET last_step=?,claim=? WHERE uid=? AND encrypted=? AND last_step<? AND session_hash IS NULL AND " +
        reauth +
        (session ? " AND " + liveSession : ""),
    )
    .bind(
      step,
      nonce,
      uid,
      factor.encrypted,
      step,
      uid,
      pass,
      ...(session ? [uid, session, now] : []),
    );
  return {
    begin: [claim],
    guard: "EXISTS (" + active + " AND f.claim=?)",
    args: [uid, nonce],
  };
}

// The member auth router already enforces origin, password format, throttle
// and principal checks. Revalidate each database predicate inside the batch.
export async function memberFactorAction({
  db,
  installationKey,
  action,
  uid,
  email,
  host,
  session,
  pass,
  otp,
}) {
  if (!uid || !session) return reply(401);
  const now = Date.now();
  const authorized = reauth + " AND " + liveSession;
  const args = [uid, pass, uid, session, now];
  if (
    !(await db
      .prepare("SELECT 1 WHERE " + authorized)
      .bind(...args)
      .first())
  )
    return reply(401);
  if (action === "mfa-start") {
    const { secret, encrypted, uri } = await provisionTotp(
      installationKey,
      email + " (" + host + ")",
      uid,
    );
    const expires = now + 600000;
    const pending = await db
      .prepare(
        "INSERT INTO atlas_member_totp(uid,encrypted,session_hash,expires,last_step) SELECT ?,?,?,?,-1 WHERE " +
          authorized +
          " ON CONFLICT(uid) DO UPDATE SET encrypted=excluded.encrypted,session_hash=excluded.session_hash,expires=excluded.expires,last_step=-1,claim=NULL WHERE atlas_member_totp.session_hash IS NOT NULL RETURNING uid",
      )
      .bind(uid, encrypted, session, expires, ...args)
      .first();
    return pending ? reply(200, { secret, uri, expires }) : reply(409);
  }
  const signOutOthers = (guard, bindings) =>
    db
      .prepare(
        "DELETE FROM atlas_member_sessions WHERE uid=? AND hash<>? AND " +
          guard,
      )
      .bind(uid, session, ...bindings);
  if (action === "mfa-enable") {
    const pending = await db
      .prepare(
        "SELECT encrypted FROM atlas_member_totp WHERE uid=? AND session_hash=? AND expires>?",
      )
      .bind(uid, session, now)
      .first();
    if (!pending) return reply(409);
    const step = await verifyTotp(
      installationKey,
      pending.encrypted,
      otp,
      now,
      uid,
    );
    if (step === null) return reply(401);
    const nonce = crypto.randomUUID();
    const [enabled] = await db.batch([
      db
        .prepare(
          "UPDATE atlas_member_totp SET session_hash=NULL,expires=0,last_step=?,claim=? WHERE uid=? AND encrypted=? AND session_hash=? AND expires>? AND " +
            authorized +
            " RETURNING uid",
        )
        .bind(step, nonce, uid, pending.encrypted, session, now, ...args),
      signOutOthers("EXISTS (" + active + " AND f.claim=?)", [uid, nonce]),
    ]);
    return reply(enabled.results.length ? 200 : 401);
  }
  if (action !== "mfa-disable") return reply(404);
  const proof = await memberFactorProof({
    db,
    installationKey,
    uid,
    pass,
    session,
    otp,
  });
  if (proof instanceof Response) return proof;
  if (!proof.begin.length) return reply(409);
  const results = await db.batch([
    ...proof.begin,
    signOutOthers(proof.guard, proof.args),
    db
      .prepare(
        "DELETE FROM atlas_member_totp WHERE uid=? AND claim=? RETURNING uid",
      )
      .bind(...proof.args),
  ]);
  return reply(results.at(-1).results.length ? 200 : 401);
}
