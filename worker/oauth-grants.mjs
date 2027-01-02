import { oauthColumnReader } from "./agent-field-grants.mjs";
// Only the outer Worker can provide a verified principal. Never identify
// a caller by a client-supplied user, workspace, email or role header.
export const oauthRole = "oauth-viewer";
const initialized = new WeakSet();

export function opaqueIdentifier(value, max = 255) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= max &&
    value.trim() === value &&
    !/[\u0000-\u001f\u007f]/.test(value)
  );
}
export function identityKey(provider, identity = provider) {
  return JSON.stringify([
    "atlas.oauth.identity.v1",
    provider.issuer,
    provider.resource,
    identity.clientId,
    identity.subject,
  ]);
}

export async function approvalsReady(db, create = false) {
  if (initialized.has(db)) return true;
  const columns = await db.prepare("PRAGMA table_info(grants)").all();
  const names = new Set(columns.results.map((column) => column.name));
  for (const [name, type] of [
    ["oauthIdentity", "TEXT"],
    ["oauthFrom", "INTEGER"],
  ]) {
    if (names.has(name)) continue;
    if (!create) return false;
    try {
      await db
        .prepare("ALTER TABLE grants ADD COLUMN " + name + " " + type)
        .run();
    } catch (error) {
      // Allow another isolate to finish the same additive change.
      const info = await db.prepare("PRAGMA table_info(grants)").all();
      if (!info.results.some((column) => column.name === name)) throw error;
    }
  }
  if (create) {
    await db
      .prepare(
        "CREATE INDEX IF NOT EXISTS atlas_oauth_approvals ON grants(oauthIdentity, expires) WHERE oauthIdentity IS NOT NULL",
      )
      .run();
  }
  initialized.add(db);
  return true;
}

// A fresh, unrelated grant handle distinguishes reapproval from an old
// approval. A delayed revoke or read cannot attach to a replacement grant.
export async function findApproval(db, identity, digest) {
  if (!identity || !(await approvalsReady(db))) return null;
  const key = await digest(identityKey(identity));
  const now = Date.now();
  if (identity.expires <= now || identity.issuedAt > now) return null;
  return db
    .prepare(
      `
    SELECT s.*,g.role AS agentRole,g.hash AS agentHash,g.pid AS agentPage
    FROM grants g JOIN spaces s ON s.id=g.wid
    WHERE g.oauthIdentity=? AND g.kind='agent' AND g.role IN (?,?)
    AND g.pid IS NOT NULL AND g.oauthFrom<=? AND g.expires>?
  `,
    )
    .bind(key, oauthRole, oauthColumnReader, identity.issuedAt, now)
    .first();
}
