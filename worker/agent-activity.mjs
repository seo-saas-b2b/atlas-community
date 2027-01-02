import { databaseAgentRole } from "./agent_contract.mjs";
import {
  fieldAgentRole,
  storedFields,
  columnRole,
  columnReader,
  columnEditor,
  oauthColumnReader,
} from "./agent-field-grants.mjs";
import { oauthRole } from "./oauth-grants.mjs";

const updateInterval = 15 * 60 * 1000;
const cleanupInterval = 60 * 60 * 1000;
const reminderWindow = 72 * 60 * 60 * 1000;
const columnsReady = new WeakMap();
const nextCleanup = new WeakMap();

async function hasActivityColumn(db) {
  const { results } = await db.prepare("PRAGMA table_info(grants)").all();
  return results.some((column) => column.name === "lastUsed");
}

function activityReady(db) {
  if (!columnsReady.has(db)) {
    const ready = (async () => {
      if (await hasActivityColumn(db)) return true;
      try {
        await db
          .prepare("ALTER TABLE grants ADD COLUMN lastUsed INTEGER")
          .run();
        return true;
      } catch {
        // Another worker may have upgraded the same database in the meantime.
        return await hasActivityColumn(db);
      }
    })().catch(() => false);
    columnsReady.set(db, ready);
    void ready.then((available) => {
      if (!available) columnsReady.delete(db);
    });
  }
  return columnsReady.get(db);
}

async function clearExpiredActivity(db, now) {
  if ((nextCleanup.get(db) ?? 0) > now) return;
  nextCleanup.set(db, now + cleanupInterval);
  try {
    await db
      .prepare(
        "UPDATE grants SET lastUsed=NULL WHERE kind='agent' AND expires<=? AND lastUsed IS NOT NULL",
      )
      .bind(now)
      .run();
  } catch {
    nextCleanup.delete(db);
  }
}

// Keep one timestamp on the existing grant. Any revocation that removes the
// grant removes its activity in the same transaction.
export async function recordAgentUse(db, wid, hash, now = Date.now()) {
  if (!(await activityReady(db))) return;
  try {
    await db
      .prepare(
        "UPDATE grants SET lastUsed=? WHERE hash=? AND wid=? AND kind='agent' AND expires>? AND (lastUsed IS NULL OR lastUsed<=?)",
      )
      .bind(now, hash, wid, now, now - updateInterval)
      .run();
    await clearExpiredActivity(db, now);
  } catch {
    // Activity storage is optional for a successfully completed operation.
  }
}

export async function listAgentGrants(db, wid, now = Date.now()) {
  const read = (withActivity) =>
    db
      .prepare(
        `SELECT hash,role,label,expires,pid${withActivity ? ",lastUsed" : ""} FROM grants WHERE wid=? AND kind='agent' AND expires>?`,
      )
      .bind(wid, now)
      .all();
  let rows;
  if (await activityReady(db)) {
    await clearExpiredActivity(db, now);
    try {
      ({ results: rows } = await read(true));
    } catch {
      // Owners can still see expiry and revoke grants if activity is unavailable.
    }
  }
  if (!rows) ({ results: rows } = await read(false));
  const policies = new Map();
  if (rows.some((row) => row.role === fieldAgentRole)) {
    const { results } = await db
      .prepare(
        "SELECT hash,writeFields FROM grants WHERE wid=? AND kind='agent' AND role=? AND expires>?",
      )
      .bind(wid, fieldAgentRole, now)
      .all();
    for (const { hash, writeFields } of results)
      policies.set(hash, storedFields(writeFields));
  }
  if (rows.some((row) => columnRole(row.role))) {
    const { results } = await db
      .prepare(
        "SELECT hash,readFields,writeFields FROM grants WHERE wid=? AND kind='agent' AND role IN (?,?,?) AND expires>?",
      )
      .bind(wid, columnReader, columnEditor, oauthColumnReader, now)
      .all();
    for (const policy of results) policies.set(policy.hash, policy);
  }
  return rows.map((row) => ({
    ...row,
    ...((row.role === oauthRole || row.role === oauthColumnReader) ? { role: "viewer", oauth: true } : {}),
    ...(row.role === databaseAgentRole
      ? { role: "editor", scope: "database" }
      : {}),
    ...(row.role === fieldAgentRole
      ? {
          role: "editor",
          scope: "database",
          writeFields: policies.get(row.hash) || [],
        }
      : {}),
    ...(columnRole(row.role)
      ? {
          role: row.role === columnEditor ? "editor" : "viewer",
          scope: "database",
          readFields: storedFields(policies.get(row.hash)?.readFields) || [],
          ...(row.role === columnEditor
            ? {
                writeFields:
                  storedFields(policies.get(row.hash)?.writeFields) || [],
              }
            : {}),
        }
      : {}),
    expiringSoon: row.expires - now <= reminderWindow,
  }));
}
