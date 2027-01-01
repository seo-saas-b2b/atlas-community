// The same effective expiration is checked by browser authentication and the
// SQL guards that issue agent tokens, invite members and mutate MFA state.
export const sessionSeconds = 14 * 86400;
const lifetime = sessionSeconds * 1000;
const tables = new Map([
  ["atlas_sessions", new WeakSet()],
  ["atlas_member_sessions", new WeakSet()],
]);

// A zero preference inherits the installation ceiling, which is opt-in.
// Unknown nonempty administrator values retain the previous safe timeout.
const minute = 60000;
function maximumMinutes(minutes) {
  if (minutes == null || minutes === "" || minutes === "0" || minutes === 0)
    return 0;
  return /^(?:[1-9]\d{0,3})$/.test(String(minutes)) && Number(minutes) <= 1440
    ? Number(minutes)
    : 60;
}

export function idleMilliseconds(minutes, selected = 0) {
  const max = maximumMinutes(minutes);
  return Math.min(
    max ? max * minute : lifetime,
    selected ? selected * minute : lifetime,
  );
}

export function idlePolicy(minutes, selected) {
  const maximum = maximumMinutes(minutes);
  return { minutes: maximum && selected > maximum ? 0 : selected, maximum };
}

// The caller authenticates the owner or member and passes only the hash
// from this browser's session cookie. Changes never target another device.
export async function sessionPreference(db, table, hash, minutes, input) {
  if (!tables.has(table)) throw Error("Unknown session table");
  const now = Date.now();
  const choice = input.minutes;
  const reading = Object.keys(input).length === 0;
  const maximum = maximumMinutes(minutes);
  if (
    !reading &&
    (Object.keys(input).length !== 1 ||
      !Number.isInteger(choice) ||
      choice < 0 ||
      choice > (maximum || 1440))
  )
    return { status: 400 };
  const where = " WHERE hash=? AND expires>? AND created>?";
  const row = reading
    ? await db
        .prepare("SELECT idle_minutes,expires FROM " + table + where)
        .bind(hash, now, now - lifetime)
        .first()
    : await db
        .prepare(
          "UPDATE " +
            table +
            " SET idle_minutes=?,touched=max(touched,?),expires=min(created+?,max(touched,?)+?)" +
            where +
            " RETURNING idle_minutes,expires",
        )
        .bind(
          choice,
          now,
          lifetime,
          now,
          idleMilliseconds(minutes, choice),
          hash,
          now,
          now - lifetime,
        )
        .first();
  return row
    ? {
        status: 200,
        data: {
          idle: idlePolicy(minutes, row.idle_minutes),
          expires: row.expires,
        },
      }
    : { status: 401 };
}

// Before 0.3.1 releases recorded only a fixed 14-day deadline. Its earliest
// provable activity is issuance. Never grant a fresh idle window on upgrade.
export async function prepareSessions(db, table, minutes) {
  const ready = tables.get(table);
  if (!ready) throw Error("Unknown session table");
  if (ready.has(db)) return;
  const missing = async () => {
    const { results } = await db
      .prepare("PRAGMA table_info(" + table + ")")
      .all();
    return ["created", "touched", "idle_minutes"].filter(
      (column) => !results.some((r) => r.name === column),
    );
  };
  const columns = await missing();
  if (columns.length) {
    try {
      await db.batch([
        ...columns.map((column) =>
          db.prepare(
            "ALTER TABLE " +
              table +
              " ADD COLUMN " +
              column +
              " INTEGER" +
              (column === "idle_minutes" ? " NOT NULL DEFAULT 0" : ""),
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
    /^\/api\/(?:save|vault|create|upload|agent|unkey|calm|settings|language|historyRestore|readerPrivacy|import(?:Start|Commit|Approve|Discard|Revoke|Rotate|Stage)|discussion(?:Add|Edit|Delete|Resolve))$/.test(
      url.pathname,
    )
  );
}

// Called only after checking the cookie and, for members, active membership.
// Do not migrate a database merely because an unauthenticated request arrived.
export async function validateSession(db, table, row, request, minutes) {
  if (!row) return false;
  if (!tables.has(table)) throw Error("Unknown session table");
  if (
    !Object.hasOwn(row, "created") ||
    !Object.hasOwn(row, "touched") ||
    !Object.hasOwn(row, "idle_minutes")
  ) {
    await prepareSessions(db, table, minutes);
    row = await db
      .prepare("SELECT * FROM " + table + " WHERE hash=?")
      .bind(row.hash)
      .first();
    if (!row) return false;
  }
  const { hash, created, touched, expires } = row;
  const now = Date.now();
  const selected = row.idle_minutes;
  if (!Number.isInteger(selected) || selected < 0 || selected > 1440)
    return false;
  const idle = idleMilliseconds(minutes, selected);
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
      .prepare(
        "DELETE FROM " +
          table +
          " WHERE hash=? AND touched=? AND idle_minutes=?",
      )
      .bind(hash, touched, selected)
      .run();
    return false;
  }
  const refresh =
    idle < lifetime &&
    interactive(request) &&
    now - touched >= Math.min(30000, idle / 10) &&
    expires < created + lifetime;
  // With idle sign-out off, the steady state costs one read and no writes.
  // Active pre-upgrade sessions adopt the new policy on their next request.
  if (!refresh && expires === deadline) return true;
  // Throttle writes, use only server time and never resurrect a revoked or
  // expired session. MAX prevents out-of-order requests moving time backwards.
  const touch = refresh ? now : touched;
  const fresh = await db
    .prepare(
      "UPDATE " +
        table +
        " SET touched=max(touched,?),expires=min(created+?,max(touched,?)+?)" +
        " WHERE hash=? AND expires>? AND created>? AND touched>? AND idle_minutes=? RETURNING expires",
    )
    .bind(
      touch,
      lifetime,
      touch,
      idle,
      hash,
      now,
      now - lifetime,
      now - idle,
      selected,
    )
    .first();
  if (fresh) return true;
  // A concurrent tab may have changed the preference. Never overwrite it
  // with the stale window computed above or revive a revoked session.
  const current = await db
    .prepare(
      "SELECT * FROM " +
        table +
        " WHERE hash=? AND expires>? AND idle_minutes<>?",
    )
    .bind(hash, Date.now(), selected)
    .first();
  if (!current) return false;
  return (
    current.created + lifetime > Date.now() &&
    current.touched + idleMilliseconds(minutes, current.idle_minutes) >
      Date.now()
  );
}
