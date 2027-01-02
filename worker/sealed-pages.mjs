import { rank, targetAccess } from "./access.mjs";
import { getACL } from "./collaboration.mjs";

// The normal workspace contains only a restricted placeholder. Never project
// this table into page snapshots, version history, agent tools or exports.
const schema = `CREATE TABLE IF NOT EXISTS atlas_sealed_pages (
  wid TEXT NOT NULL, pid TEXT NOT NULL,
  revision INTEGER NOT NULL CHECK (revision > 0),
  nonce TEXT NOT NULL, ciphertext TEXT NOT NULL, PRIMARY KEY (wid,pid)
)`;
const initialized = new WeakSet();
const encoded = (value, min, max) => {
  if (
    typeof value !== "string" ||
    !value ||
    value.length % 4 ||
    value.length > 4 * Math.ceil(max / 3) ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(value)
  )
    return false;
  const bytes =
    (value.length / 4) * 3 -
    (value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0);
  return (
    bytes >= min &&
    bytes <= max &&
    btoa(atob(value.slice(-4))) === value.slice(-4)
  );
};
export const validSealedEnvelope = (value) =>
  encoded(value.nonce, 12, 12) && encoded(value.ciphertext, 17, 524288);
export async function sealedPages({
  a,
  b,
  s,
  uid,
  error,
  browserSession,
  db,
  one,
  read,
  currentSQL,
  currentArgs,
}) {
  if (!browserSession || !uid) error("Accès refusé", 403);
  const write = a === "sealedWrite";
  const keys = write ? "ciphertext,id,nonce,pageId,revision" : "id,pageId";
  if (
    Object.keys(b).sort().join() !== keys ||
    typeof b.pageId !== "string" ||
    b.pageId.length > 280 ||
    (write &&
      (!Number.isSafeInteger(b.revision) ||
        b.revision < 0 ||
        b.revision >= Number.MAX_SAFE_INTEGER ||
        !validSealedEnvelope(b)))
  )
    error("Paramètres invalides", 400);
  const data = await read(s);
  const page = data.pages.find((p) => p.id === b.pageId);
  if (
    !page ||
    page.deleted ||
    page.atlasSealed !== 1 ||
    page.db ||
    page.parent ||
    rank(targetAccess(data, getACL(s), b.pageId)(uid, s.role)) <
      rank(write ? "editor" : "viewer")
  )
    error("Accès refusé", 403);
  if (!initialized.has(db)) {
    if (
      !write &&
      !(await one(
        "SELECT name FROM sqlite_master WHERE type='table' AND name='atlas_sealed_pages'",
      ))
    ) {
      if (!(await one(currentSQL, ...currentArgs(s))))
        error("Accès refusé", 403);
      return { revision: 0 };
    }
    if (write) await db.prepare(schema).run();
    initialized.add(db);
  }
  // Check session, role, ACL and snapshot in the same statement as the read
  // or compare-and-swap. Sealed writes never rewrite other workspace pages.
  const guard = "EXISTS (" + currentSQL + ")";
  if (!write) {
    const row = await one(
      `SELECT revision,nonce,ciphertext FROM (SELECT 1) LEFT JOIN atlas_sealed_pages
       ON wid=? AND pid=? WHERE ${guard}`,
      s.id,
      b.pageId,
      ...currentArgs(s),
    );
    if (!row) error("Accès refusé", 403);
    if (row.revision === null) return { revision: 0 };
    if (
      !Number.isSafeInteger(row.revision) ||
      row.revision < 1 ||
      !validSealedEnvelope(row)
    )
      error("Service indisponible", 503);
    return row;
  }
  const values = [b.nonce, b.ciphertext, s.id, b.pageId];
  const result =
    b.revision === 0
      ? await one(
          `INSERT INTO atlas_sealed_pages(nonce,ciphertext,wid,pid,revision)
        SELECT ?,?,?,?,1 WHERE ${guard} ON CONFLICT(wid,pid) DO NOTHING RETURNING revision`,
          ...values,
          ...currentArgs(s),
        )
      : await one(
          `UPDATE atlas_sealed_pages SET nonce=?,ciphertext=?,revision=revision+1
        WHERE wid=? AND pid=? AND revision=? AND nonce<>? AND ${guard} RETURNING revision`,
          ...values,
          b.revision,
          b.nonce,
          ...currentArgs(s),
        );
  if (!result) error("Conflit de versions", 409);
  return { revision: result.revision };
}
