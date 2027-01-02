import { storedFields } from "./agent-field-grants.mjs";
import { validateReadFields } from "./agent_fields.mjs";
import { restrictedRead } from "./agents.mjs";

// These grants add an independent, read-only view. Never merge them into
// the regular page ACL or the snapshot used for editing and saving.
export async function memberExcerpts({
  a,
  b,
  s,
  uid,
  all,
  one,
  read,
  currentSQL,
  currentArgs,
  error,
}) {
  const direct = a === "columnMemberRead";
  const keys = direct ? ["id", "hash", "offset"] : ["id"];
  const offset = b.offset === undefined ? 0 : b.offset;
  if (
    Object.keys(b).some((key) => !keys.includes(key)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    (direct && (typeof b.hash !== "string" || !b.hash || b.hash.length > 128))
  )
    error("Paramètres invalides", 400);
  const where =
    " FROM grants g WHERE g.wid=? AND g.kind='columnMember' AND g.role='database-column-member' AND g.label=? AND g.expires>?" +
    (direct ? " AND g.hash=?" : "") +
    " AND EXISTS(SELECT 1 FROM members m WHERE m.wid=g.wid AND m.uid=g.issuedBy AND m.role='owner')" +
    " AND EXISTS(" +
    currentSQL +
    ")";
  const args = () => [
    s.id,
    uid,
    Date.now(),
    ...(direct ? [b.hash] : []),
    ...currentArgs(s),
  ];
  const unavailable = () => {
    if (direct) error("Accès refusé", 403);
    return { items: [] };
  };
  // Avoid reading a workspace or upgrading a legacy schema for empty lists.
  if (!(await one("SELECT 1" + where + " LIMIT 1", ...args())))
    return unavailable();
  const { pages } = await read(s);
  const grants = await all(
    "SELECT g.hash,g.pid,g.expires,g.readFields,g.writeFields" +
      where +
      " ORDER BY g.expires DESC",
    ...args(),
  );
  const byId = new Map(pages.filter((p) => !p.deleted).map((p) => [p.id, p]));
  const items = [];
  for (const grant of grants) {
    const page = byId.get(grant.pid);
    const ids = storedFields(grant.readFields);
    if (
      !ids ||
      grant.writeFields != null ||
      !page?.db ||
      JSON.stringify(ids) !== grant.readFields
    )
      continue;
    try {
      validateReadFields(page.db, ids);
    } catch {
      continue; // Changed schema or invalid policy. Never widen the projection.
    }
    const item = {
      hash: grant.hash,
      title: typeof page.title === "string" ? page.title.slice(0, 300) : "",
      expires: grant.expires,
    };
    if (!direct) {
      items.push(item);
      continue;
    }
    const rows = restrictedRead(
      { version: s.version, data: { pages: [page] } },
      { scope: "database", readFields: ids },
      "list_rows",
      { id: page.id, offset, limit: 26 },
    );
    if (!Array.isArray(rows)) return unavailable();
    const properties = new Map(
      (Array.isArray(page.db.properties) ? page.db.properties : []).map((f) => [
        f?.id,
        f,
      ]),
    );
    return {
      ...item,
      fields: ids.map((id) => {
        const f = properties.get(id);
        return {
          id,
          name: typeof f?.name === "string" ? f.name.slice(0, 120) : "",
        };
      }),
      rows: rows
        .slice(0, 25)
        .map((row) =>
          ids.map((id) => (Object.hasOwn(row, id) ? row[id] : null)),
        ),
      more: rows.length > 25,
    };
  }
  if (direct) return unavailable();
  return { items };
}
