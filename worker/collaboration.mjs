import {
  rank,
  isAdmin,
  resolveAccess,
  targetAccess,
  projectData,
} from "./access.mjs";
import { validateReadFields } from "./agent_fields.mjs";
import { ensureFieldGrants, storedFields } from "./agent-field-grants.mjs";

const miss = (message = "Accès refusé", status = 403) => {
  throw Object.assign(Error(message), { status });
};
const invalid = (message = "Paramètres invalides") => miss(message, 400);
const canManage = (r) => rank(r) >= rank("full");
const policyFor = (acl, pid) =>
  Object.hasOwn(acl.pages, pid)
    ? acl.pages[pid]
    : { mode: "inherit", grants: [] };
const participant = (team, uid) => team.members.find((m) => m.userId === uid);
const normalizeEmail = (s) =>
  String(s || "")
    .trim()
    .toLowerCase();
const allowedPage = (r, p) =>
  ["viewer", "commenter", "editor", "full"].includes(r) ||
  (r === "content" && !!p?.db);
const allowedMember = (r, owner) =>
  ["viewer", "commenter", "editor"].includes(r) || (owner && r === "admin");
const validKey = (s) =>
  typeof s === "string" &&
  s.length > 0 &&
  s.length < 280 &&
  !["constructor", "__proto__", "prototype"].includes(s);
const field = (s, max = 100) =>
  typeof s === "string" &&
  s.trim().length <= max &&
  !/[\u0000-\u001f<>]/.test(s)
    ? s.trim()
    : "";
const key = () => crypto.randomUUID();
const checkV = (s, b) => {
  if (b.accessVersion !== undefined && b.accessVersion !== s.accessVersion)
    miss("Les accès ont changé. Actualisez la page.", 409);
};
export function getACL(s) {
  const saved = JSON.parse(s.acl || "{}");
  return {
    teams: saved.teams ?? [],
    pages: Object.assign(Object.create(null), saved.pages || {}),
  };
}
export function activeMembers(ctx) {
  return ctx.all(
    "SELECT m.uid AS id,m.role,p.email,p.name FROM members m LEFT JOIN people p ON p.id=m.uid WHERE m.wid=? ORDER BY m.rowid",
    ctx.s.id,
  );
}
export function forPage(ctx, data, members, pid, acl = getACL(ctx.s)) {
  const roleFor = targetAccess(data, acl, pid);
  return members
    .map((m) => ({ ...m, access: roleFor(m.id, m.role) }))
    .filter((m) => rank(m.access) > 0);
}
function visibleTeam(t, uid, role) {
  return (
    isAdmin(role) ||
    !!participant(t, uid) ||
    (role !== "guest" && t.visibility !== "private")
  );
}
export function limitedData(s, uid, data) {
  const acl = getACL(s);
  const roles = resolveAccess(data, acl, uid, s.role);
  // Browser sessions alone can access encrypted pages. Even a workspace
  // token with editing rights must not receive their placeholder.
  if (uid === null)
    for (const page of data.pages)
      if (page.atlasSealed === 1) roles[page.id] = "none";
  const scoped = projectData(data, roles, isAdmin(s.role));
  return { acl, roles, scoped };
}
export async function grantsView(ctx, data) {
  const { s, uid, all } = ctx;
  const { acl, roles, scoped } = limitedData(s, uid, data);
  const admin = isAdmin(s.role);
  const [members, totals] = await Promise.all([
    activeMembers(ctx),
    all(
      "SELECT c.pid,c.rid,count(*) AS n FROM discussions c LEFT JOIN discussions parent ON c.parent=parent.id AND parent.wid=c.wid AND parent.pid=c.pid AND parent.rid=c.rid WHERE c.wid=? AND c.deleted=0 AND c.resolved=0 AND coalesce(parent.resolved,0)=0 GROUP BY c.pid,c.rid",
      s.id,
    ),
  ]);
  const canSeePeople =
    admin ||
    acl.teams.some((t) => participant(t, uid)?.role === "manager") ||
    s.role !== "guest" ||
    scoped.pages.some((p) => canManage(roles[p.id]));
  const people = members
    .filter((m) => canSeePeople || m.id === uid)
    .map((m) => ({
      id: m.id,
      role: m.role,
      name: m.name || m.email,
      ...(admin || m.id === uid ? { email: m.email } : {}),
    }));
  const teams = acl.teams
    .filter((t) => visibleTeam(t, uid, s.role))
    .map((t) =>
      admin || participant(t, uid)?.role === "manager"
        ? t
        : {
            ...t,
            members: t.members.filter(
              (m) => m.userId === uid || s.role !== "guest",
            ),
          },
    );
  const teamPages = Object.fromEntries(teams.map((t) => [t.id, []]));
  const detached = data.pages
    .filter((x) => rank(roles[x.id]) && x.parent && !rank(roles[x.parent]))
    .map((x) => x.id);
  const restricted = [],
    restrictedRoots = [],
    sharedPageIds = [],
    privatePageIds = [];
  const activeIds = new Set(members.map((m) => m.id));
  const teamIds = new Set(acl.teams.map((t) => t.id));
  const disconnected = new Set(detached);
  for (const p of scoped.pages) {
    const pol = policyFor(acl, p.id);
    if (pol.mode === "restricted") {
      restricted.push(p.id);
      if (!p.parent) restrictedRoots.push(p.id);
    }
    if (p.deleted) continue;
    const shared = pol.grants.some(
      (g) =>
        rank(g.role) &&
        ((g.type === "user" &&
          activeIds.has(g.id) &&
          (g.id !== uid || (s.role === "guest" && !admin))) ||
          (g.type === "team" && teamIds.has(g.id))),
    );
    if (shared || disconnected.has(p.id)) sharedPageIds.push(p.id);
    else if (pol.mode === "restricted") privatePageIds.push(p.id);
    for (const g of pol.grants)
      if (g.type === "team" && Object.hasOwn(teamPages, g.id))
        teamPages[g.id].push(p.id);
  }
  return {
    id: s.id,
    role: s.role,
    name: s.name,
    icon: s.icon,
    version: s.version,
    accessVersion: s.accessVersion,
    requests: admin ? s.pendingRequests : 0,
    data: scoped,
    members: people,
    teams,
    teamPages,
    restricted,
    restrictedRoots,
    sharedPageIds,
    privatePageIds,
    detached,
    // Only reuse this request's role table when the projection omitted no IDs.
    roles:
      scoped.pages.length === data.pages.length
        ? roles
        : Object.fromEntries(scoped.pages.map((p) => [p.id, roles[p.id]])),
    commentCounts: Object.fromEntries(
      totals
        .filter((c) => rank(roles[c.pid]) > 0)
        .map((c) => [c.rid || c.pid, c.n]),
    ),
  };
}

// All access mutations use a single D1 batch. Every operation checks the same
// policy and document revision, with the compare-and-swap always executed last.
function transaction(ctx, acl, checkCurrent = false) {
  const { db, s, stmt, name } = ctx;
  const recipientGuard = ctx.a === "columnMemberGrant"
    ? " AND EXISTS(SELECT 1 FROM members WHERE wid=? AND uid=?)" : "";
  const currentGuard = checkCurrent && ctx.currentSQL && ctx.currentArgs
    ? ` AND EXISTS (${ctx.currentSQL})` : "";
  const when =
    "EXISTS(SELECT 1 FROM spaces WHERE id=? AND version=? AND accessVersion=?)" +
    currentGuard + recipientGuard;
  const guard = [s.id, s.version, s.accessVersion, ...(currentGuard ? ctx.currentArgs(s) : []), ...(recipientGuard ? [s.id, ctx.b.userId] : [])],
    ops = [];
  const add = (sql, ...args) =>
    ops.push(stmt(sql + " " + when, ...args, ...guard));
  const apply = async (action, detail = "", result = {}) => {
    const text = JSON.stringify(acl);
    if (new TextEncoder().encode(text).length > 1000000)
      invalid("Espace trop volumineux");
    add(
      "INSERT INTO accessLog(id,wid,actor,action,detail,created) SELECT ?,?,?,?,?,? WHERE",
      key(),
      s.id,
      String(name || "").slice(0, 200),
      action,
      String(detail || "").slice(0, 300),
      Date.now(),
    );
    ops.push(
      stmt(
        "UPDATE spaces SET acl=?,accessVersion=accessVersion+1 WHERE id=? AND version=? AND accessVersion=?" +
          currentGuard + recipientGuard,
        text, ...guard,
      ),
    );
    const changes = await db.batch(ops);
    if (!changes.at(-1)?.meta?.changes)
      miss("Les accès ont changé. Actualisez la page.", 409);
    return { ok: true, accessVersion: s.accessVersion + 1, ...result };
  };
  return { add, apply };
}
function requirePage(ctx, data, pid, acl) {
  const page = data.pages.find((p) => p.id === pid && !p.deleted);
  if (!page || !validKey(pid)) miss("Page introuvable", 404);
  if (!canManage(targetAccess(data, acl, pid)(ctx.uid, ctx.s.role))) miss();
  return page;
}
function adminTarget(ctx, role) {
  if (role === "owner" || (role === "admin" && ctx.s.role !== "owner")) miss();
}
export async function acceptInvite(ctx, invite) {
  const { uid, email, s, read, one } = ctx;
  if (!invite || !s || !invite.email)
    miss("Invitation expirée ou déjà utilisée", 404);
  if (normalizeEmail(email) !== normalizeEmail(invite.email))
    miss("Cette invitation est réservée à une autre adresse.");
  const acl = getACL(s),
    tx = transaction(ctx, acl);
  const issuer = await one(
    "SELECT role FROM members WHERE wid=? AND uid=?",
    s.id,
    invite.issuedBy,
  );
  const current = await one(
    "SELECT role FROM members WHERE wid=? AND uid=?",
    s.id,
    uid,
  );
  if (!issuer) miss("Invitation expirée ou déjà utilisée", 404);
  if (invite.pid) {
    const data = await read(s);
    const p = data.pages.find((p) => p.id === invite.pid && !p.deleted);
    if (
      !p ||
      !allowedPage(invite.role, p) ||
      !canManage(targetAccess(data, acl, p.id)(invite.issuedBy, issuer.role))
    )
      miss("Invitation expirée ou déjà utilisée", 404);
    const policy = policyFor(acl, p.id);
    const existing = policy.grants.find(
      (g) => g.type === "user" && g.id === uid,
    );
    if (!existing)
      policy.grants.push({ id: uid, type: "user", role: invite.role });
    else if (rank(existing.role) < rank(invite.role))
      existing.role = invite.role;
    acl.pages[p.id] = policy;
  } else if (
    !isAdmin(issuer.role) ||
    !allowedMember(invite.role, issuer.role === "owner")
  )
    miss();
  const nextRole = invite.pid ? "guest" : invite.role;
  if (!current)
    tx.add(
      "INSERT INTO members(wid,uid,role) SELECT ?,?,? WHERE",
      s.id,
      uid,
      nextRole,
    );
  else if (
    !invite.pid &&
    (current.role === "guest" || rank(current.role) < rank(nextRole))
  )
    tx.add(
      "UPDATE members SET role=? WHERE wid=? AND uid=? AND",
      nextRole,
      s.id,
      uid,
    );
  tx.add("DELETE FROM grants WHERE wid=? AND hash=? AND", s.id, invite.hash);
  if (invite.pid)
    tx.add(
      "DELETE FROM grants WHERE wid=? AND kind='request' AND issuedBy=? AND pid=? AND",
      s.id,
      uid,
      invite.pid,
    );
  return tx.apply("join", email, { id: s.id, pageId: invite.pid });
}
// Do not return membership, titles or even page existence to the requester.
export async function requestAccess(ctx) {
  const { uid, email, one, run, b, read } = ctx;
  if (!validKey(b.id) || !validKey(b.pageId)) return { ok: true };
  const s = await one(
    "SELECT s.*,m.role FROM spaces s LEFT JOIN members m ON m.wid=s.id AND m.uid=? WHERE s.id=?",
    uid,
    b.id,
  );
  if (!s || isAdmin(s.role)) return { ok: true };
  const data = await read(s);
  if (
    !data.pages.some((p) => p.id === b.pageId && !p.deleted) ||
    rank(targetAccess(data, getACL(s), b.pageId)(uid, s.role))
  )
    return { ok: true };
  const now = Date.now();
  await run(
    "INSERT INTO grants(hash,wid,kind,role,pid,expires,email,issuedBy) SELECT ?,?,'request','viewer',?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM grants WHERE wid=? AND kind='request' AND pid=? AND issuedBy=? AND expires>?) AND (SELECT count(*) FROM grants WHERE kind='request' AND issuedBy=? AND expires>?)<30",
    key(),
    s.id,
    b.pageId,
    now + 14 * 86400000,
    normalizeEmail(email),
    uid,
    s.id,
    b.pageId,
    uid,
    now,
    uid,
    now,
  );
  return { ok: true };
}
export const accessActions = new Set([
  "reviewRequest",
  "accessInfo",
  "accessHistory",
  "teamSave",
  "teamDelete",
  "teamJoin",
  "pageAccess",
  "invite",
  "share",
  "revoke",
  "revokeLink",
  "member",
  "columnMemberInfo",
  "columnMemberGrant",
  "columnMemberRevoke",
]);
export async function manage(ctx) {
  const { s, uid, b, a, read, all, one, token, digest } = ctx;
  const admin = isAdmin(s.role),
    owner = s.role === "owner";
  const acl = getACL(s),
    tx = transaction(ctx, acl, ["columnMemberGrant", "columnMemberRevoke"].includes(a));
  if (a === "accessHistory") {
    if (!admin) miss();
    return {
      events: await all(
        "SELECT actor,action,detail,created FROM accessLog WHERE wid=? ORDER BY created DESC,rowid DESC LIMIT 100",
        s.id,
      ),
    };
  }
  if (a !== "accessInfo" && a !== "columnMemberInfo") checkV(s, b);
  const members = await activeMembers(ctx);
  const who = (id) => members.find((m) => m.id === id);
  const team = acl.teams.find((t) => t.id === b.teamId);
  const hiddenTeamGrant = (g) =>
    g.type === "team" &&
    acl.teams.some((t) => t.id === g.id && !visibleTeam(t, uid, s.role));
  if (a === "reviewRequest") {
    if (!admin) miss();
    const item = await one(
      "SELECT hash,pid,issuedBy,email FROM grants WHERE hash=? AND kind='request' AND wid=? AND expires>?",
      b.hash,
      s.id,
      Date.now(),
    );
    if (!item) miss("Demande introuvable", 404);
    const data = await read(s);
    const page = requirePage(ctx, data, item.pid, acl);
    if (b.role !== "deny") {
      if (!allowedPage(b.role, page) || b.role === "full")
        invalid("Rôle invalide");
      const person = await one(
        "SELECT email FROM people WHERE id=?",
        item.issuedBy,
      );
      if (!person || normalizeEmail(person.email) !== item.email)
        miss("Demande introuvable", 404);
      const mode = who(item.issuedBy)?.role;
      if (rank(targetAccess(data, acl, page.id)(item.issuedBy, mode)))
        miss("Cette personne a déjà accès à la page.", 409);
      const policy = policyFor(acl, page.id);
      policy.grants.push({ type: "user", id: item.issuedBy, role: b.role });
      acl.pages[page.id] = policy;
      if (!mode)
        tx.add(
          "INSERT INTO members(wid,uid,role) SELECT ?,?,'guest' WHERE",
          s.id,
          item.issuedBy,
        );
    }
    tx.add("DELETE FROM grants WHERE wid=? AND hash=? AND", s.id, item.hash);
    return tx.apply(
      b.role === "deny" ? "requestDenied" : "requestApproved",
      [page.title, item.email, b.role === "deny" ? null : b.role]
        .filter(Boolean)
        .join(" · "),
    );
  }
  if (a === "member") {
    if (!admin || !who(b.userId) || b.userId === uid) miss();
    const other = who(b.userId);
    adminTarget(ctx, other.role);
    const managed = other.id.startsWith("collab-");
    if (
      managed &&
      (!owner || !["viewer", "commenter", "editor", "remove"].includes(b.role))
    )
      miss();
    if (!allowedMember(b.role, owner) && !["remove", "guest"].includes(b.role))
      invalid("Rôle invalide");
    if (b.role === "remove" || b.role === "guest") {
      for (const t of acl.teams)
        t.members = t.members.filter((m) => m.userId !== other.id);
      if (b.role === "remove")
        for (const policy of Object.values(acl.pages))
          policy.grants = policy.grants.filter(
            (g) => !(g.type === "user" && g.id === other.id),
          );
    }
    if (b.role === "remove")
      tx.add(
        "DELETE FROM grants WHERE wid=? AND kind='request' AND issuedBy=? AND",
        s.id,
        other.id,
      );
    if (b.role === "remove")
      tx.add("DELETE FROM members WHERE wid=? AND uid=? AND", s.id, b.userId);
    else
      tx.add(
        "UPDATE members SET role=? WHERE wid=? AND uid=? AND",
        b.role,
        s.id,
        b.userId,
      );
    if (b.role === "remove")
      tx.add("DELETE FROM grants WHERE wid=? AND kind='columnMember' AND label=? AND", s.id, b.userId);
    tx.add(
      "DELETE FROM grants WHERE wid=? AND kind='invite' AND (issuedBy=? OR email=?) AND",
      s.id,
      other.id,
      normalizeEmail(other.email),
    );
    if (b.role === "remove")
      tx.add(
        "DELETE FROM grants WHERE wid=? AND kind='share' AND issuedBy=? AND",
        s.id,
        other.id,
      );
    if (managed) {
      // Remove all outstanding sessions on a change of access. Never attach a
      // new login to the old identity if this was the last workspace.
      tx.add("DELETE FROM atlas_member_sessions WHERE uid=? AND", other.id);
      tx.add(
        "DELETE FROM atlas_member_invites WHERE wid=? AND email=? AND",
        s.id,
        normalizeEmail(other.email),
      );
      if (b.role === "remove") {
        tx.add(
          "DELETE FROM atlas_member_invites WHERE prior_uid=? AND NOT EXISTS(SELECT 1 FROM members WHERE uid=?) AND",
          other.id,
          other.id,
        );
        tx.add(
          "DELETE FROM atlas_member_totp WHERE uid=? AND NOT EXISTS(SELECT 1 FROM members WHERE uid=?) AND",
          other.id,
          other.id,
        );
        tx.add(
          "DELETE FROM atlas_member_accounts WHERE uid=? AND NOT EXISTS(SELECT 1 FROM members WHERE uid=?) AND",
          other.id,
          other.id,
        );
        tx.add(
          "UPDATE people SET gemini=NULL WHERE id=? AND NOT EXISTS(SELECT 1 FROM members WHERE uid=?) AND",
          other.id,
          other.id,
        );
      }
    }
    return tx.apply("member", (other.email || other.name) + " · " + b.role);
  }
  if (a === "teamSave") {
    if (!admin && (!team || participant(team, uid)?.role !== "manager")) miss();
    if (b.teamId && !team) miss("Équipe introuvable", 404);
    const title = field(b.name, 80),
      icon = field(b.icon || "team", 32);
    if (
      !title ||
      !icon ||
      !Array.isArray(b.members) ||
      !["open", "closed", "private"].includes(b.visibility)
    )
      invalid();
    if (
      acl.teams.some(
        (t) => t !== team && t.name.toLowerCase() === title.toLowerCase(),
      )
    )
      invalid("Ce nom est déjà utilisé.");
    const seen = new Set();
    const list = b.members.map((m) => {
      if (
        !m ||
        !who(m.userId) ||
        seen.has(m.userId) ||
        !["manager", "member"].includes(m.role)
      )
        invalid();
      if (
        !admin &&
        (m.role === "manager") !==
          (participant(team, m.userId)?.role === "manager")
      )
        miss();
      seen.add(m.userId);
      return { userId: m.userId, role: m.role };
    });
    if (
      !admin &&
      (team.name !== title ||
        team.icon !== icon ||
        team.visibility !== b.visibility ||
        team.members.some((m) => m.role === "manager" && !seen.has(m.userId)))
    )
      miss();
    const entry = {
      id: team?.id || key(),
      name: title,
      visibility: b.visibility,
      icon,
      members: list,
    };
    if (team) Object.assign(team, entry);
    else acl.teams.push(entry);
    return tx.apply(team ? "teamSave" : "teamCreate", title, {
      teamId: entry.id,
    });
  }
  if (a === "teamDelete") {
    if (!admin || !team) miss();
    acl.teams = acl.teams.filter((t) => t !== team);
    for (const policy of Object.values(acl.pages))
      policy.grants = policy.grants.filter(
        (g) => g.type !== "team" || g.id !== team.id,
      );
    return tx.apply(a, team.name);
  }
  if (a === "teamJoin") {
    if (!team || typeof b.join !== "boolean") miss();
    const m = participant(team, uid);
    if (b.join) {
      if (s.role === "guest" || team.visibility !== "open") miss();
      if (!m) team.members.push({ userId: uid, role: "member" });
    } else {
      if (!m || m.role === "manager") miss();
      team.members = team.members.filter((m) => m.userId !== uid);
    }
    return tx.apply(b.join ? "teamJoin" : "teamLeave", team.name);
  }
  if (a === "revokeLink") {
    const g = await one(
      "SELECT kind, pid, email FROM grants WHERE hash=? AND wid=? AND kind IN ('invite','share')",
      b.hash,
      s.id,
    );
    if (!g) miss("Lien expiré", 404);
    if (!admin) {
      if (!g.pid) miss();
      requirePage(ctx, await read(s), g.pid, acl);
    }
    tx.add("DELETE FROM grants WHERE hash=? AND wid=? AND", b.hash, s.id);
    return tx.apply(a, g.email || g.pid);
  }
  let data, page;
  if (b.pageId) {
    data = await read(s);
    page = requirePage(ctx, data, b.pageId, acl);
  } else if (!admin || !["accessInfo", "invite"].includes(a)) miss();
  if (["columnMemberInfo", "columnMemberGrant", "columnMemberRevoke"].includes(a)) {
    if (!owner || !page || !Array.isArray(page.db?.rows)) miss();
    if (a === "columnMemberInfo") {
      const columns = await ctx.db.prepare("PRAGMA table_info(grants)").all();
      if (!columns.results.some((column) => column.name === "readFields"))
        return { grants: [] };
      const grants = await all(
        "SELECT hash,label AS userId,readFields,expires FROM grants WHERE wid=? AND pid=? AND kind='columnMember' AND role='database-column-member' AND expires>? ORDER BY expires DESC",
        s.id, page.id, Date.now(),
      );
      return { grants: grants.map((g) => ({ ...g, readFields: storedFields(g.readFields) || [] })) };
    }
    if (a === "columnMemberRevoke") {
      if (!validKey(b.hash)) invalid();
      tx.add("DELETE FROM grants WHERE hash=? AND wid=? AND pid=? AND kind='columnMember' AND", b.hash, s.id, page.id);
      return tx.apply(a, page.title);
    }
    await ensureFieldGrants(ctx.db, true);
    if (!validKey(b.userId) || b.userId === uid || !who(b.userId)) invalid();
    const fields = validateReadFields(page.db, b.readFields);
    if (!fields?.length) invalid();
    const expires = Date.now() + 30 * 86400000;
    tx.add("DELETE FROM grants WHERE wid=? AND pid=? AND kind='columnMember' AND label=? AND", s.id, page.id, b.userId);
    tx.add(
      "INSERT INTO grants(hash,wid,kind,role,pid,expires,label,issuedBy,readFields) SELECT ?,?,'columnMember','database-column-member',?,?,?,?,? WHERE EXISTS(SELECT 1 FROM members WHERE wid=? AND uid=?) AND",
      key(), s.id, page.id, expires, b.userId, uid, JSON.stringify(fields), s.id, b.userId,
    );
    return tx.apply(a, page.title, { expires });
  }
  if (a === "accessInfo") {
    const results = await all(
      "SELECT hash,kind,pid AS pageId,role,email,expires FROM grants WHERE wid=? AND kind IN ('share','invite') AND expires>? ORDER BY expires DESC",
      s.id,
      Date.now(),
    );
    const links = results.filter((g) => !page || g.pageId === page.id);
    if (!page) return { links };
    const policy = policyFor(acl, page.id);
    const inheritedRole = page.parent
      ? targetAccess(data, acl, page.parent)(uid, s.role)
      : s.role;
    const parentTitle =
      page.parent && rank(inheritedRole)
        ? data.pages.find((p) => p.id === page.parent)?.title
        : undefined;
    const effective = forPage(ctx, data, members, page.id, acl).map((m) => ({
      userId: m.id,
      role: m.access,
    }));
    return {
      links,
      policy: {
        ...policy,
        grants: policy.grants.filter((g) => !hiddenTeamGrant(g)),
      },
      inheritedRole,
      parentTitle,
      effective,
    };
  }
  if (a === "pageAccess") {
    if (
      !["workspace", "restricted", "inherit"].includes(b.mode) ||
      !Array.isArray(b.grants)
    )
      invalid();
    const seen = new Set();
    const grants = b.grants.map((g) => {
      if (
        !g ||
        !allowedPage(g.role, page) ||
        !validKey(g.id) ||
        !["user", "team"].includes(g.type) ||
        seen.has(g.type + g.id)
      )
        invalid();
      if (g.type === "user" && !who(g.id)) invalid();
      if (
        g.type === "team" &&
        !acl.teams.some((t) => t.id === g.id && visibleTeam(t, uid, s.role))
      )
        miss();
      seen.add(g.type + g.id);
      return { type: g.type, id: g.id, role: g.role };
    });
    const previous = policyFor(acl, page.id);
    // Keep the team root's manager policy when unrelated grants change.
    // Only the server can issue this marker during team page creation.
    for (const grant of grants)
      if (
        grant.type === "team" &&
        grant.role === "editor" &&
        previous.grants.some(
          (g) =>
            g.type === "team" &&
            g.id === grant.id &&
            g.role === grant.role &&
            g.managerRole === "full",
        )
      )
        grant.managerRole = "full";
    grants.push(...previous.grants.filter(hiddenTeamGrant));
    const sameSubject = (left, right) =>
      left.id === right.id && left.type === right.type;
    const modified = grants.filter(
      (g) =>
        !previous.grants.some((h) => sameSubject(g, h) && g.role === h.role),
    );
    const revoked = previous.grants
      .filter((g) => !grants.some((h) => sameSubject(g, h)))
      .map((g) => ({ ...g, role: "remove" }));
    const details = [...modified, ...revoked].map((g) =>
      [
        (g.type === "team"
          ? acl.teams.find((t) => t.id === g.id)?.name
          : who(g.id)?.email) || g.id,
        g.role,
      ].join(" · "),
    );
    if (modified.some((g) => g.type === "user")) {
      const userIds = modified
        .filter((g) => g.type === "user")
        .map((g) => g.id);
      tx.add(
        "DELETE FROM grants WHERE wid=? AND pid=? AND kind='request' AND issuedBy IN (SELECT value FROM json_each(?)) AND",
        s.id,
        page.id,
        JSON.stringify(userIds),
      );
    }
    acl.pages[page.id] = { mode: b.mode, grants };
    if (!canManage(targetAccess(data, acl, page.id)(uid, s.role)))
      invalid("Conservez votre accès complet à cette page.");
    return tx.apply(
      a,
      [
        page.title,
        ...details,
        ...(b.mode !== previous.mode || !details.length ? [b.mode] : []),
      ].join(" · "),
    );
  }
  if (a === "revoke") {
    tx.add(
      "DELETE FROM grants WHERE wid=? AND pid=? AND kind='share' AND",
      s.id,
      page.id,
    );
    return tx.apply(a, page.title);
  }
  if (a === "share" || a === "invite") {
    const isInvite = a === "invite";
    const address = isInvite ? normalizeEmail(b.email) : null;
    if (isInvite) {
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(address) || address.length > 254)
        invalid("Adresse e-mail invalide.");
      if (!(page ? allowedPage(b.role, page) : allowedMember(b.role, owner)))
        invalid("Rôle invalide");
      if (address === normalizeEmail(ctx.email))
        invalid("Vous avez déjà accès.");
      if (!page) {
        const existing = members.find(
          (u) => normalizeEmail(u.email) === address,
        );
        if (existing) adminTarget(ctx, existing.role);
      }
      tx.add(
        "DELETE FROM grants WHERE kind='invite' AND wid=? AND email=? AND coalesce(pid,'')=? AND",
        s.id,
        address,
        page?.id || "",
      );
    }
    const days = isInvite ? 7 : Number(b.days ?? 365);
    if (![1, 7, 30, 90, 365].includes(days)) invalid();
    const t = token(),
      expiry = Date.now() + days * 86400000;
    tx.add(
      "INSERT INTO grants(hash,wid,kind,role,pid,expires,label,email,issuedBy) SELECT ?,?,?,?,?,?,?,?,? WHERE",
      await digest(t),
      s.id,
      a,
      isInvite ? b.role : "viewer",
      page?.id ?? null,
      expiry,
      "",
      address,
      uid,
    );
    return tx.apply(
      a,
      [page?.title, address, isInvite ? b.role : null]
        .filter(Boolean)
        .join(" · "),
      { token: t, expires: expiry },
    );
  }
  miss("Introuvable", 404);
}
