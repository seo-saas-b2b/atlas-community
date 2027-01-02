// A distinct role makes these grants unusable on older releases. A missing
// policy must never be treated as an unrestricted database editor.
export const fieldAgentRole = "database-fields";
const ready = new WeakSet();
export async function ensureFieldGrants(db) {
  if (ready.has(db)) return;
  const hasColumn = async () => {
    const { results } = await db.prepare("PRAGMA table_info(grants)").all();
    return results.some((col) => col.name === "writeFields");
  };
  if (!(await hasColumn())) {
    try {
      await db.prepare("ALTER TABLE grants ADD COLUMN writeFields TEXT").run();
    } catch (error) {
      if (!(await hasColumn())) throw error;
    }
  }
  ready.add(db);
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
