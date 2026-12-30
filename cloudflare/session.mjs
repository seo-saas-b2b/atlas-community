// The same effective expiration is checked by browser authentication and the
// SQL guards that issue agent tokens, invite members and mutate MFA state.
export const sessionSeconds = 14 * 86400;
const lifetime = sessionSeconds * 1000;
const tables = new Map([
  ["atlas_sessions", new WeakSet()],
  ["atlas_member_sessions", new WeakSet()],
]);

export function idleMilliseconds(minutes) {
  const valid =
    /^(?:[1-9]\d{0,3})$/.test(String(minutes)) && Number(minutes) <= 1440;
  return (valid ? Number(minutes) : 60) * 60000;
}

// Existing releases recorded only a fixed 14-day deadline. Its earliest
// provable activity is issuance. Never grant a fresh idle window on upgrade.
export async function prepareSessions(db, table, minutes) {
  const ready = tables.get(table);
  if (!ready) throw Error("Unknown session table");
  if (ready.has(db)) return;
  const missing = async () => {
    const { results } = await db
      .prepare("PRAGMA table_info(" + table + ")")
      .all();
    return ["created", "touched"].filter(
      (column) => !results.some((r) => r.name === column),
    );
  };
  const columns = await missing();
  if (columns.length) {
    try {
      await db.batch([
        ...columns.map((column) =>
          db.prepare(
            "ALTER TABLE " + table + " ADD COLUMN " + column + " INTEGER",
          ),
        ),
        db
          .prepare(
            "UPDATE " +
              table +
              " SET created=expires-?,touched=expires-?,expires=expires-?+? WHERE created IS NULL OR touched IS NULL",
          )
          .bind(lifetime, lifetime, lifetime, idleMilliseconds(minutes)),
      ]);
    } catch (error) {
      // Another cold start may have committed the same transactional upgrade.
      if ((await missing()).length) throw error;
    }
  }
  ready.add(db);
}

function interactive(request) {
  const url = new URL(request.url);
  if (request.method === "GET")
    return (
      (url.pathname === "/" || url.pathname === "/index.html") &&
      request.headers.get("sec-fetch-site") !== "cross-site"
    );
  if (request.method !== "POST" || request.headers.get("origin") !== url.origin)
    return false;
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  // Background checks, media loads and synchronisation alone must not keep
  // an unattended browser signed in. The UI flags recent input on version polls.
  if (url.pathname === "/api/version")
    return request.headers.get("x-atlas-activity") === "1";
  return (
    url.pathname.startsWith("/_atlas/") ||
    /^\/api\/(?:save|create|upload|agent|unkey|calm|settings|language|historyRestore|readerPrivacy|import(?:Start|Commit|Approve|Discard|Revoke|Rotate|Stage)|discussion(?:Add|Edit|Delete|Resolve))$/.test(
      url.pathname,
    )
  );
}

// Called only after checking the cookie and, for members, active membership.
// Do not migrate a database merely because an unauthenticated request arrived.
export async function validateSession(db, table, row, request, minutes) {
  if (!row) return false;
  if (!tables.has(table)) throw Error("Unknown session table");
  if (!Object.hasOwn(row, "created") || !Object.hasOwn(row, "touched")) {
    await prepareSessions(db, table, minutes);
    row = await db
      .prepare("SELECT * FROM " + table + " WHERE hash=?")
      .bind(row.hash)
      .first();
    if (!row) return false;
  }
  const { hash, created, touched, expires } = row;
  const now = Date.now();
  const idle = idleMilliseconds(minutes);
  if (
    ![created, touched, expires].every(Number.isSafeInteger) ||
    touched < created ||
    created <= 0 ||
    expires <= now
  )
    return false;
  const deadline = Math.min(created + lifetime, touched + idle);
  if (deadline <= now) {
    // When the administrator shortens the policy, retire the expired session.
    // A concurrent request that refreshed it first must win.
    await db
      .prepare("DELETE FROM " + table + " WHERE hash=? AND touched=?")
      .bind(hash, touched)
      .run();
    return false;
  }
  const refresh =
    interactive(request) &&
    now - touched >= Math.min(30000, idle / 10) &&
    expires < created + lifetime;
  if (!refresh && expires <= deadline) return true;
  // Throttle writes, use only server time and never resurrect a revoked or
  // expired session. MAX prevents out-of-order requests moving time backwards.
  const touch = refresh ? now : touched;
  return !!(await db
    .prepare(
      "UPDATE " +
        table +
        " SET touched=max(touched,?),expires=min(created+?,max(touched,?)+?)" +
        " WHERE hash=? AND expires>? AND created>? AND touched>? RETURNING expires",
    )
    .bind(touch, lifetime, touch, idle, hash, now, now - lifetime, now - idle)
    .first());
}
