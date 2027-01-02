import { cookieHash, signedIn } from "./auth.mjs";
import { boundedText } from "../worker/request-body.mjs";

const ready = new WeakSet();
const day = 86400000;
const reminders = { backup: 7, drill: 90 };
const schema = `CREATE TABLE IF NOT EXISTS atlas_recovery_status (
  kind TEXT PRIMARY KEY NOT NULL CHECK(kind IN ('backup','drill')),
  checked_on TEXT
)`;
const live = "EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)";
const snapshot = `
  SELECT
    (SELECT checked_on FROM atlas_recovery_status WHERE kind='backup') AS backup,
    (SELECT checked_on FROM atlas_recovery_status WHERE kind='drill') AS drill
  WHERE ${live}
`;
const record = `
  INSERT INTO atlas_recovery_status (kind,checked_on)
  SELECT ?,? WHERE ${live}
    AND (SELECT checked_on FROM atlas_recovery_status WHERE kind=?) IS ?
  ON CONFLICT(kind) DO UPDATE SET checked_on=excluded.checked_on
  RETURNING kind
`;
const fail = (status) => Response.json({ ok: false }, { status });
const isoDay = (stamp) => new Date(stamp).toISOString().slice(0, 10);

function dateOrNone(value) {
  if (value === null) return true;
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
    value.startsWith("0000")
  )
    return false;
  const stamp = Date.parse(value + "T00:00:00Z");
  return Number.isFinite(stamp) && isoDay(stamp) === value;
}

function entry(today, checkedOn, intervalDays) {
  let status = "missing";
  if (checkedOn) {
    const elapsed = (Date.parse(today) - Date.parse(checkedOn)) / day;
    status = elapsed >= intervalDays ? "overdue" : "current";
  }
  return { checkedOn, intervalDays, status };
}

export async function recoveryStatus(request, db, idle) {
  const url = new URL(request.url);
  if (request.method !== "POST")
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  if (
    request.headers.get("origin") !== url.origin ||
    (request.headers.has("sec-fetch-site") &&
      request.headers.get("sec-fetch-site") !== "same-origin") ||
    request.headers.has("authorization") ||
    url.search
  )
    return fail(403);
  if (!(await signedIn(request, db, idle))) return fail(401);
  if (
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  )
    return fail(415);
  let data;
  try {
    data = JSON.parse(await boundedText(request, 1024));
  } catch (error) {
    return fail(error.status === 413 ? 413 : 400);
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    return fail(400);
  const reading = Object.keys(data).length === 0;
  const { kind, date, previous } = data;
  const today = isoDay(Date.now());
  if (
    !reading &&
    (Object.keys(data).length !== 3 ||
      (kind !== "backup" && kind !== "drill") ||
      !dateOrNone(date) ||
      !dateOrNone(previous) ||
      (date !== null && date > today))
  )
    return fail(400);
  if (!ready.has(db)) {
    await db.prepare(schema).run();
    ready.add(db);
  }
  const guard = [await cookieHash(request), Date.now()];
  const read = db.prepare(snapshot).bind(...guard);
  let row;
  if (reading) {
    row = await read.first();
  } else {
    const [write, saved] = await db.batch([
      db.prepare(record).bind(kind, date, ...guard, kind, previous),
      read,
    ]);
    row = saved.results?.[0];
    // An identical retry is safe after a lost response. A stale edit to the
    // same check must not overwrite a newer owner attestation.
    if (row && !write.results?.length && row[kind] !== date) return fail(409);
  }
  if (!row) return fail(401);
  return Response.json({
    ok: true,
    today,
    backup: entry(today, row.backup, reminders.backup),
    drill: entry(today, row.drill, reminders.drill),
  });
}
