// One bounded, opaque document per account. Neither the workspace snapshots
// nor bearer-token endpoints reference this table.
import { cookieHash } from "./auth.mjs";
import { boundedText } from "../worker/request-body.mjs";

const schema = `CREATE TABLE IF NOT EXISTS atlas_vaults (
  uid TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK(revision>0),
  salt TEXT NOT NULL, iv TEXT NOT NULL, payload TEXT NOT NULL
)`;
const ready = new WeakSet();
const fail = (status) =>
  Response.json(
    { error: status === 401 ? "Sign in required" : "Vault unavailable" },
    { status },
  );
function encoded(v, min, max) {
  if (
    typeof v !== "string" ||
    v.length % 4 !== 0 ||
    v.length > 4 * Math.ceil(max / 3) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(v)
  )
    return false;
  const n =
    (v.length / 4) * 3 - (v.endsWith("==") ? 2 : v.endsWith("=") ? 1 : 0);
  return n >= min && n <= max && btoa(atob(v.slice(-4))) === v.slice(-4);
}
function valid(record) {
  return (
    record &&
    Object.keys(record).sort().join() === "iv,payload,revision,salt" &&
    Number.isSafeInteger(record.revision) &&
    record.revision > 0 &&
    encoded(record.salt, 16, 16) &&
    encoded(record.iv, 12, 12) &&
    encoded(record.payload, 18, 1048592)
  );
}
export async function vault(request, db, uid, member) {
  const u = new URL(request.url);
  if (
    request.method !== "POST" ||
    request.headers.get("origin") !== u.origin ||
    u.search ||
    request.headers.has("authorization") ||
    !/^application\/json(?:\s*;|$)/i.test(
      request.headers.get("content-type") || "",
    )
  )
    return fail(403);
  let input;
  try {
    input = JSON.parse(await boundedText(request, 1400000));
  } catch (e) {
    return fail(e.status === 413 ? 413 : 400);
  }
  // Reject a suspended tab restored under a different account. Only the
  // authenticated identity controls the query, never a body parameter.
  if (!input || input.account !== uid || !uid) return fail(403);
  const write = Object.hasOwn(input, "record");
  if (
    Object.keys(input).length !== (write ? 2 : 1) ||
    (write && !valid(input.record))
  )
    return fail(400);
  const hash = await cookieHash(request);
  if (!hash) return fail(401);
  if (!ready.has(db)) {
    await db.prepare(schema).run();
    ready.add(db);
  }
  const live = member
    ? "EXISTS (SELECT 1 FROM atlas_member_sessions WHERE hash=? AND uid=? AND expires>?)"
    : "EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)";
  const guard = member ? [hash, uid, Date.now()] : [hash, Date.now()];
  if (!write) {
    const row = await db
      .prepare(
        `SELECT revision,salt,iv,payload FROM (SELECT ? AS account)
      LEFT JOIN atlas_vaults ON uid=account WHERE ${live}`,
      )
      .bind(uid, ...guard)
      .first();
    if (!row) return fail(401);
    if (row.revision !== null && !valid(row)) return fail(503);
    return Response.json({ record: row.revision === null ? null : row });
  }
  const { revision, salt, iv, payload } = input.record;
  const args = [revision, salt, iv, payload, uid];
  const result =
    revision === 1
      ? await db
          .prepare(
            `INSERT INTO atlas_vaults(revision,salt,iv,payload,uid)
    SELECT ?,?,?,?,? WHERE ${live} ON CONFLICT(uid) DO NOTHING RETURNING revision`,
          )
          .bind(...args, ...guard)
          .first()
      : await db
          .prepare(
            `UPDATE atlas_vaults SET revision=?,salt=?,iv=?,payload=?
       WHERE uid=? AND revision=? AND ${live} RETURNING revision`,
          )
          .bind(...args, revision - 1, ...guard)
          .first();
  return result ? Response.json({ revision: result.revision }) : fail(409);
}
