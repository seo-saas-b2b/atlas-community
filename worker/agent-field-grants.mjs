// A distinct role makes these grants unusable on older releases. A missing
// policy must never be treated as an unrestricted database editor.
export const fieldAgentRole = "database-fields";
export const columnReader = "database-column-reader";
export const oauthColumnReader = "oauth-column-reader";
export const columnEditor = "database-column-editor";
export const columnRole = (role) =>
  role === columnReader || role === columnEditor || role === oauthColumnReader;
const ready = new WeakMap();
export async function ensureFieldGrants(db, withReads = false) {
  const columns = ready.get(db) || new Set();
  const required = withReads ? ["writeFields", "readFields"] : ["writeFields"];
  if (required.every((name) => columns.has(name))) return;
  const inspect = async () => {
    const { results } = await db.prepare("PRAGMA table_info(grants)").all();
    for (const column of results) columns.add(column.name);
  };
  await inspect();
  for (const name of required) {
    if (columns.has(name)) continue;
    try {
      await db.prepare("ALTER TABLE grants ADD COLUMN " + name + " TEXT").run();
      columns.add(name);
    } catch (error) {
      await inspect();
      if (!columns.has(name)) throw error;
    }
  }
  ready.set(db, columns);
}

// A missing, malformed or mismatched policy cannot authorize any data access.
export function columnPolicy(role, grant) {
  const readFields = storedFields(grant?.readFields);
  if (!readFields) return null;
  if (role === columnReader || role === oauthColumnReader)
    return grant.writeFields == null ? { readFields } : null;
  const writeFields = storedFields(grant?.writeFields);
  const allowed = new Set(readFields);
  if (role !== columnEditor || !writeFields?.every((id) => allowed.has(id)))
    return null;
  return { readFields, writeFields };
}

export function storedFields(raw) {
  if (typeof raw !== "string" || raw.length > 16384) return null;
  try {
    const ids = JSON.parse(raw);
    if (
      Array.isArray(ids) &&
      ids.length &&
      ids.every((id) => typeof id === "string" && id.length) &&
      new Set(ids).size === ids.length &&
      new TextEncoder().encode(raw).length <= 16384
    )
      return ids;
  } catch {
    // An unreadable policy can still be revoked from the access list.
  }
  return null;
}
