import { rank, resolveAccess } from "./access.mjs";
import { getACL } from "./collaboration.mjs";

// A record is the viewer's aggregate on a single page or card. Navigation
// never changes the workspace snapshot, document version or edit history.
const sessionGap = 30 * 60 * 1000;
const ready = new WeakSet();
const definitions = [
  `CREATE TABLE IF NOT EXISTS atlas_readers (
    wid TEXT NOT NULL, pid TEXT NOT NULL, rid TEXT NOT NULL, uid TEXT NOT NULL,
    firstSeen INTEGER NOT NULL, lastSeen INTEGER NOT NULL, visits INTEGER NOT NULL,
    PRIMARY KEY (wid, pid, rid, uid),
    FOREIGN KEY (wid, uid) REFERENCES members(wid, uid) ON DELETE CASCADE
  )`,
  "CREATE INDEX IF NOT EXISTS atlas_readers_user ON atlas_readers(wid,uid)",
  `CREATE TABLE IF NOT EXISTS atlas_reader_optout (
    wid TEXT NOT NULL, uid TEXT NOT NULL, PRIMARY KEY (wid, uid)
  )`,
];
async function ensureSchema(db) {
  if (ready.has(db)) return;
  await db.batch(definitions.map((sql) => db.prepare(sql)));
  ready.add(db);
}

function identifier(value) {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length < 280 &&
    !/[\u0000-\u001f]/.test(value)
  );
}

// A page inherits only its ancestors' permissions. Keep permission checks
// proportional to depth, not the entire workspace times the number of readers.
function targetAccess(data, acl, pid) {
  const index = new Map(data.pages.map((p) => [p.id, p]));
  const chain = [];
  let page = index.get(pid);
  while (page && chain.length <= 80) {
    chain.push(page);
    page = index.get(page.parent);
  }
  return (uid, role) => resolveAccess({ pages: chain }, acl, uid, role)[pid];
}

async function privacy(ctx) {
  const { db, b, uid, s, stmt, one, error } = ctx;
  if (b.tracking !== undefined && typeof b.tracking !== "boolean")
    error("Paramètres invalides");
  await ensureSchema(db);
  if (b.tracking === false) {
    // Atomically suppress future tracking and erase only this member's history.
    await db.batch([
      stmt(
        "INSERT OR IGNORE INTO atlas_reader_optout(wid,uid) VALUES(?,?)",
        s.id,
        uid,
      ),
      stmt("DELETE FROM atlas_readers WHERE wid=? AND uid=?", s.id, uid),
    ]);
  } else if (b.tracking === true) {
    await ctx.run(
      "DELETE FROM atlas_reader_optout WHERE wid=? AND uid=?",
      s.id,
      uid,
    );
  }
  return {
    tracking: !(await one(
      "SELECT 1 FROM atlas_reader_optout WHERE wid=? AND uid=?",
      s.id,
      uid,
    )),
  };
}

export async function pageReaders(ctx) {
  const { a, b, db, uid, s, read, stmt, error } = ctx;
  if (a === "readerPrivacy") return privacy(ctx);
  const { pageId: pid, rowId: rid = "", offset = 0, limit = 100 } = b;
  if (
    !identifier(pid) ||
    (rid !== "" && !identifier(rid)) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    error("Paramètres invalides");
  const data = await read(s);
  const page = data.pages.find((p) => p.id === pid && !p.deleted);
  if (!page || (rid && !page.db?.rows?.some((r) => r.id === rid && !r.deleted)))
    error("Page introuvable", 404);
  const roleFor = targetAccess(data, getACL(s), pid);
  const role = roleFor(uid, s.role);
  if (!rank(role)) error("Page introuvable", 404);
  const canList = rank(role) >= rank("full");
  await ensureSchema(db);

  // The ACL and document may change while loading a snapshot. Check their
  // revision and the viewer's membership inside the same transaction.
  const current = `EXISTS (
    SELECT 1 FROM spaces s JOIN members m ON m.wid=s.id
    WHERE s.id=? AND s.version=? AND s.accessVersion=? AND m.uid=? AND m.role=?
  )`;
  const guard = [s.id, s.version, s.accessVersion, uid, s.role];
  const allowed =
    "NOT EXISTS (SELECT 1 FROM atlas_reader_optout WHERE wid=? AND uid=?)";
  const now = Date.now();
  const statements = [];
  if (a === "seen")
    statements.push(
      stmt(
        `INSERT INTO atlas_readers (wid,pid,rid,uid,firstSeen,lastSeen,visits)
      SELECT ?,?,?,?,?,?,1 WHERE ${current} AND ${allowed}
      ON CONFLICT(wid,pid,rid,uid) DO UPDATE SET
        visits=visits+CASE WHEN excluded.lastSeen-lastSeen>=? THEN 1 ELSE 0 END,
        lastSeen=MAX(lastSeen,excluded.lastSeen)`,
        s.id,
        pid,
        rid,
        uid,
        now,
        now,
        ...guard,
        s.id,
        uid,
        sessionGap,
      ),
    );
  statements.push(
    stmt(
      `SELECT ${current} AS valid, ${allowed} AS tracking`,
      ...guard,
      s.id,
      uid,
    ),
    stmt(
      `SELECT r.uid AS id,m.role,p.name,r.firstSeen AS first,r.lastSeen AS last,r.visits AS count
      FROM atlas_readers r
      JOIN members m ON m.wid=r.wid AND m.uid=r.uid
      LEFT JOIN people p ON p.id=r.uid
      WHERE r.wid=? AND r.pid=? AND r.rid=? AND ${canList ? "1" : "r.uid=?"}
      ORDER BY r.lastSeen DESC,r.uid`,
      s.id,
      pid,
      rid,
      ...(canList ? [] : [uid]),
    ),
  );
  const results = await db.batch(statements);
  const state = results.at(-2).results[0];
  if (!state?.valid) error("Les accès ont changé. Actualisez la page.", 409);
  // Re-evaluate the *current* page permissions before pagination or totals.
  // Never send email fallbacks or reveal former readers who lost access.
  const visible = results
    .at(-1)
    .results.filter((r) => rank(roleFor(r.id, r.role)));
  const readers = visible
    .slice(offset, offset + limit)
    .map(({ id, name, first, last, count }) => ({
      id,
      name: name && !name.includes("@") ? name.trim().slice(0, 200) : "",
      first,
      last,
      count,
    }));
  return {
    readers,
    total: visible.length,
    views: visible.reduce((sum, r) => sum + r.count, 0),
    now,
    canList,
    tracking: !!state.tracking,
    nextOffset: offset + limit < visible.length ? offset + limit : null,
  };
}
