// Authorisation lives outside the snapshot. No field supplied by a client can
// change either its own role or another principal's grant.
import { schema } from "./agent_fields.mjs";

const levels = [
  "none",
  "viewer",
  "commenter",
  "content",
  "editor",
  "full",
  "admin",
  "owner",
];
export const rank = (role) => Math.max(0, levels.indexOf(role));
export const isAdmin = (role) => rank(role) >= rank("admin");
const editable = (role) => rank(role) >= rank("editor");
const roleAt = (roles, id) => (Object.hasOwn(roles, id) ? roles[id] : "none");
const visible = (roles, id) => rank(roleAt(roles, id)) > 0;
const record = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const identifier = (id) => typeof id === "string" && !!id;
const safeNewId = (id) =>
  id.length < 280 &&
  id !== "prototype" &&
  !Object.hasOwn(Object.prototype, id) &&
  !/[\u0000-\u001f<>"']/.test(id);
function denied() {
  throw Object.assign(new Error("Accès refusé"), { status: 403 });
}
function invalid() {
  throw Object.assign(new Error("Page invalide"), { status: 400 });
}

// Create a new evaluator for each principal. Nothing is retained across
// requests, identities or permission changes.
function pageRules(acl, uid, role) {
  const base = ["viewer", "commenter", "editor"].includes(role) ? role : "none";
  const teams = new Map();
  const managers = new Set();
  for (const team of (uid && acl?.teams) || []) {
    const member = team.members?.find((m) => m.userId === uid);
    if (member) {
      teams.set(team.id, "full");
      if (member.role === "manager") managers.add(team.id);
    } else if (team.visibility === "open" && base !== "none")
      teams.set(team.id, "viewer");
  }

  return (page, inherited) => {
    const policy =
      acl?.pages && Object.hasOwn(acl.pages, page.id)
        ? acl.pages[page.id]
        : null;
    let access;
    if (policy?.mode === "restricted") access = "none";
    else if (policy?.mode === "workspace" || !page.parent) access = base;
    else access = inherited === "content" ? "viewer" : inherited;
    // Workspace bearer keys have no user identity and cannot acquire any
    // individual or team grants, including those from an open team.
    if (!uid || !policy?.grants) return access;
    for (const grant of policy.grants) {
      if (!rank(grant.role) || isAdmin(grant.role)) continue;
      const ceiling =
        grant.type === "team"
          ? teams.get(grant.id)
          : grant.type === "user" && grant.id === uid
            ? "full"
            : "none";
      let candidate = levels[Math.min(rank(ceiling), rank(grant.role))];
      if (
        grant.type === "team" &&
        grant.managerRole === "full" &&
        grant.role === "editor" &&
        managers.has(grant.id)
      )
        candidate = "full";
      if (candidate === "content" && !page.db) candidate = "viewer";
      if (rank(candidate) > rank(access)) access = candidate;
    }
    return access;
  };
}

function pageIndex(data) {
  const pages = new Map();
  for (const page of data.pages) {
    if (!identifier(page?.id) || pages.has(page.id)) invalid();
    pages.set(page.id, page);
  }
  return pages;
}

// For the sharing panel, discussions and reader lists, index the snapshot
// once and evaluate only the target's ancestors for each person.
export function targetAccess(data, acl, pid) {
  const pages = pageIndex(data);
  const chain = [];
  let page = pages.get(pid);
  if (!page) return () => "none";
  for (;;) {
    if (!page || chain.length > 80) invalid();
    chain.push(page);
    if (!page.parent) break;
    page = pages.get(page.parent);
  }
  chain.reverse();
  return (uid, role) => {
    if (isAdmin(role)) return role;
    const evaluate = pageRules(acl, uid, role);
    let access = "none";
    for (const p of chain) access = evaluate(p, access);
    return access;
  };
}

export function resolveAccess(data, acl, uid, role) {
  const admin = isAdmin(role);
  // Preserve page order and treat inherited object keys as ordinary IDs.
  const roles = Object.fromEntries(data.pages.map((p) => [p.id, role]));
  if (admin) return roles;
  const pages = pageIndex(data);
  const evaluate = pageRules(acl, uid, role);
  const depths = new Map();
  function visit(page, stackDepth) {
    if (!page || stackDepth > 80) invalid();
    const id = page.id;
    if (depths.has(id)) return depths.get(id);
    const depth = page.parent
      ? visit(pages.get(page.parent), stackDepth + 1) + 1
      : 0;
    // A cached ancestor still counts toward the maximum depth, independent
    // of the ordering of pages in an imported snapshot.
    if (depth > 80) invalid();
    roles[id] = evaluate(page, page.parent ? roles[page.parent] : "none");
    depths.set(id, depth);
    return depth;
  }
  for (const page of data.pages) visit(page, 0);
  return roles;
}

// Disconnected grants appear as roots. A caller must be able to round-trip
// such a page without discovering or replacing its private parent.
export function projectData(data, roles, admin = false) {
  const pages = structuredClone(
    data.pages.filter((page) => visible(roles, page.id)),
  );
  for (const page of pages) {
    if (page.parent && !visible(roles, page.parent)) {
      delete page.parent;
      delete page.sourceRow;
    }
    if (page.deleted && !visible(roles, page.deleted)) page.deleted = page.id;
  }
  const result = { pages };
  const names = data.notionNames || data.pages.notionNames;
  if (names) {
    if (admin) result.notionNames = structuredClone(names);
    else {
      const users = new Set();
      const compact = (id) => id.replaceAll("-", "").toLowerCase();
      for (const page of pages)
        for (const [, id] of JSON.stringify(page).matchAll(
          /user:\/\/([a-f\d-]+)/gi,
        ))
          users.add(compact(id));
      result.notionNames = Object.fromEntries(
        Object.entries(names).filter(
          ([id, label]) => users.has(compact(id)) && typeof label === "string",
        ),
      );
    }
  }
  return result;
}

// Compare JSON structurally, independent of object insertion order.
function same(a, b) {
  if (a === b) return true;
  if (
    !a ||
    !b ||
    typeof a !== "object" ||
    typeof b !== "object" ||
    Array.isArray(a) !== Array.isArray(b)
  )
    return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
  );
}

function restoreLinks(before, page, roles) {
  if (before.parent && !visible(roles, before.parent)) {
    if (page.parent || page.sourceRow) denied();
    page.parent = before.parent;
    if (Object.hasOwn(before, "sourceRow")) page.sourceRow = before.sourceRow;
    else delete page.sourceRow;
  }
  if (before.deleted && !visible(roles, before.deleted)) {
    if (page.deleted !== before.id) denied();
    page.deleted = before.deleted;
  }
}

// The content role writes cells, rich text and attachments. It cannot change
// columns, saved views, option sets, import metadata or existing discussions.
function contentValidator(before, next) {
  const { db: priorDb, ...priorPage } = before;
  const { db: nextDb, ...nextPage } = next;
  if (!priorDb || !nextDb || !same(priorPage, nextPage)) denied();
  const { rows, ...priorConfig } = priorDb;
  const { rows: nextRows, ...nextConfig } = nextDb;
  if (!same(priorConfig, nextConfig) || nextRows.length < rows.length) denied();
  const { builtins, fields } = schema(before);
  const known = new Map(
    [...builtins, ...fields].map((field) => [
      field.id,
      {
        type: field.type,
        choices: field.options
          ? new Set(field.options.map((o) => o.name))
          : null,
      },
    ]),
  );
  const text = new Set([
    "notes",
    "notesHTML",
    "emoji",
    "background",
    "icon",
    "coverImage",
    "coverPhoto",
    "coverStyle",
  ]);
  let media;
  return (old, row) => {
    if (old?.deleted && !same(old, row)) denied();
    for (const key of new Set([
      ...Object.keys(old ?? {}),
      ...Object.keys(row),
    ])) {
      if (key === "id") continue;
      const value = row[key];
      if (same(old?.[key], value)) continue;
      if (text.has(key)) {
        if (value !== undefined && typeof value !== "string") denied();
      } else if (key === "cover") {
        if (value !== undefined && typeof value !== "boolean") denied();
      } else if (key === "coverPosition") {
        if (
          value !== undefined &&
          (!Number.isFinite(value) || value < 0 || value > 100)
        )
          denied();
      } else if (key === "recordSupplement") {
        if (value !== true) denied();
      } else if (key === "attachments") {
        if (
          value !== undefined &&
          (!Array.isArray(value) ||
            !value.every(
              (file) =>
                record(file) &&
                typeof file.name === "string" &&
                typeof file.url === "string" &&
                /^\/media\/[\w.-]+$/.test(file.url),
            ))
        )
          denied();
      } else if (key === "notionMedia" && !old) {
        // Duplicating an imported row may retain its original media mapping.
        media ??= new Set(
          rows
            .filter((r) => r.notionMedia)
            .map((r) => JSON.stringify(r.notionMedia)),
        );
        if (!media.has(JSON.stringify(value))) denied();
      } else {
        const field = known.get(key);
        if (!field || field.type === "formula") denied();
        if (value == null || value === "") continue;
        if (field.type === "multi_select") {
          if (
            !Array.isArray(value) ||
            !value.every((v) => field.choices.has(v))
          )
            denied();
        } else if (field.choices) {
          if (!field.choices.has(value)) denied();
        } else if (field.type === "checkbox") {
          if (typeof value !== "boolean") denied();
        } else if (field.type === "number") {
          if (!Number.isFinite(value)) denied();
        } else if (typeof value !== "string") denied();
      }
    }
  };
}

// Keep a mapped property consistent when a built-in value changes.
// Never mirror a client-provided key into an internal record field.
function syncFields(next, prior) {
  const links = Object.entries(next.fieldAliases || {}).filter(
    ([key, alias]) =>
      ["status", "priority", "due", "assignee"].includes(key) &&
      typeof alias === "string" &&
      /^(?:prop|source)_\d+$/.test(alias) &&
      next.properties?.some((field) => field.id === alias),
  );
  if (!links.length) return;
  for (const row of next.rows) {
    const old = prior.get(row.id);
    for (const [key, alias] of links) {
      if (!old || row[key] !== old[key]) row[alias] = row[key] ?? "";
      else if (Object.hasOwn(old, alias)) row[alias] = old[alias];
      else delete row[alias];
    }
  }
}

function reconcileRows(before, page, contentOnly) {
  if (!same(before?.comments, page.comments)) denied();
  if (
    page.db &&
    (!record(page.db) ||
      !Array.isArray(page.db.rows) ||
      (page.db.properties != null &&
        (!Array.isArray(page.db.properties) ||
          page.db.properties.some((f) => !record(f)))))
  )
    invalid();
  const check = contentOnly ? contentValidator(before, page) : null;
  if (!page.db) return;
  const prior = new Map((before?.db?.rows || []).map((row) => [row.id, row]));
  const seen = new Set();
  for (const row of page.db.rows) {
    if (
      !record(row) ||
      !identifier(row.id) ||
      seen.has(row.id) ||
      (!prior.has(row.id) && !safeNewId(row.id))
    )
      denied();
    seen.add(row.id);
    if (!same(prior.get(row.id)?.comments, row.comments)) denied();
  }
  if (contentOnly) for (const id of prior.keys()) if (!seen.has(id)) denied();
  syncFields(page.db, prior);
  if (check) for (const row of page.db.rows) check(prior.get(row.id), row);
}

// Validate both trees. A move can change the audience of every descendant.
// Changing a parent requires sharing privileges, although ordinary editors
// may reorder siblings without changing their inheritance.
function validateTree(original, merged, roles, workspaceRole, moved, trashed) {
  const rowsByParent = new Map();
  function canContain(id) {
    if (!id) return editable(workspaceRole);
    return original.has(id) ? editable(roleAt(roles, id)) : merged.has(id);
  }
  for (const [id, page] of merged) {
    const prior = original.get(id);
    if (!prior || moved.has(id)) {
      if (!canContain(page.parent) || (prior && !canContain(prior.parent)))
        denied();
      if (page.deleted || merged.get(page.parent)?.deleted) denied();
    }
    // Linking a subpage to a database card changes where it appears. Only a
    // writer on that database can change the association.
    if ((prior?.sourceRow || "") !== (page.sourceRow || "")) {
      if (prior?.sourceRow && !canContain(prior.parent)) denied();
      if (page.sourceRow) {
        if (!page.parent || !canContain(page.parent)) denied();
        if (!rowsByParent.has(page.parent)) {
          const rows = merged.get(page.parent)?.db?.rows ?? [];
          rowsByParent.set(
            page.parent,
            new Set(rows.filter((r) => !r.deleted).map((r) => r.id)),
          );
        }
        if (!rowsByParent.get(page.parent).has(page.sourceRow)) denied();
      }
    }
    const role = roleAt(roles, id);
    if (prior && (moved.size || trashed.size)) {
      let depth = 0;
      for (let p = prior; p; p = original.get(p.parent)) {
        if (++depth > 81) invalid();
        if (moved.has(p.id) && rank(role) < rank("full")) denied();
        if (
          trashed.has(p.id) &&
          (!editable(role) || page.deleted !== merged.get(p.id).deleted)
        )
          denied();
      }
    }
    let depth = 0,
      node = page,
      deleteRoot = false;
    while (node) {
      if (++depth > 81) invalid();
      if (node.id === page.deleted) deleteRoot = true;
      if (!node.parent) break;
      node = merged.get(node.parent);
      // A plaintext child must never appear to inherit page encryption.
      if (!node || node.atlasSealed === 1) denied();
      if (
        node.deleted &&
        !page.deleted &&
        (trashed.has(id) || moved.has(id) || !prior)
      )
        denied();
    }
    if (
      trashed.has(id) &&
      page.deleted &&
      (!deleteRoot || merged.get(page.deleted)?.deleted !== page.deleted)
    )
      denied();
  }
}

const policyFields = [
  "atlasSealed",
  "acl",
  "roles",
  "role",
  "accessVersion",
  "grants",
  "permissions",
  "members",
  "teams",
];
export function mergeScoped(original, proposed, roles, workspaceRole) {
  if (!Array.isArray(proposed?.pages) || proposed.pages.length > 8000)
    invalid();
  const prior = new Map(original.pages.map((p) => [p.id, p]));
  const merged = new Map(prior);
  const seen = new Set(),
    moved = new Set(),
    trashed = new Set();
  const fixed = (p) =>
    !editable(roleAt(roles, p.id)) ||
    !(p.parent ? editable(roleAt(roles, p.parent)) : editable(workspaceRole));
  const order = original.pages
    .filter((p) => visible(roles, p.id) && fixed(p))
    .map((p) => p.id);
  let fixedIndex = 0;
  for (const input of proposed.pages) {
    if (!record(input) || !identifier(input.id)) invalid();
    const id = input.id;
    if (seen.has(id)) denied();
    seen.add(id);
    const before = prior.get(id);
    if (before && !visible(roles, id)) denied();
    if (before && fixed(before) && order[fixedIndex++] !== id) denied();
    const page = { ...input };
    if (before) {
      restoreLinks(before, page, roles);
      if (same(before, page)) continue;
      const role = roleAt(roles, id);
      if (!editable(role) && role !== "content") denied();
      if ((before.parent || "") !== (page.parent || "")) {
        if (rank(role) < rank("full")) denied();
        moved.add(id);
        if (page.sourceRow === before.sourceRow) delete page.sourceRow;
      }
      if ((before.deleted || "") !== (page.deleted || "")) trashed.add(id);
    } else if (page.deleted || !safeNewId(id)) denied();

    if (
      typeof page.title !== "string" ||
      (page.parent && !identifier(page.parent)) ||
      (page.deleted && !identifier(page.deleted))
    )
      invalid();
    for (const key of policyFields)
      if (!same(before?.[key], page[key])) denied();
    // Sealed content has a separate, revisioned path. Even an old client
    // may only star, trash or restore the generic placeholder.
    if (before?.atlasSealed === 1) {
      for (const key of new Set([...Object.keys(before), ...Object.keys(page)]))
        if (key !== "fav" && key !== "deleted" && !same(before[key], page[key])) denied();
    }
    // A view's structure lock must also hold for direct saves and agent writes.
    // Owners can explicitly unlock it. Rows retain their current edit rights.
    if (workspaceRole !== "owner") {
      if (before?.db?.structureLocked === true) {
        if (!page.db) denied();
        const { rows: previousRows, ...oldConfig } = before.db;
        const { rows: currentRows, ...newConfig } = page.db;
        if (!same(oldConfig, newConfig)) denied();
      } else if (page.db?.structureLocked === true) denied();
    }
    // Alias synchronisation writes rows. Keep both incoming objects intact.
    if (page.db) page.db = structuredClone(page.db);
    reconcileRows(before, page, !!before && roleAt(roles, id) === "content");
    merged.set(id, page);
  }
  // Existing pages stay in the snapshot, including trash and hidden pages.
  for (const page of original.pages)
    if (visible(roles, page.id) && !seen.has(page.id)) denied();
  if (merged.size > 8000) invalid();
  validateTree(prior, merged, roles, workspaceRole, moved, trashed);

  // Replay the visible order into its old slots. Additional pages are inserted
  // where requested, never replacing a hidden page.
  const pages = [];
  let cursor = 0;
  for (const { id } of proposed.pages) {
    if (prior.has(id)) {
      while (
        cursor < original.pages.length &&
        !seen.has(original.pages[cursor].id)
      )
        pages.push(original.pages[cursor++]);
      cursor++;
    }
    pages.push(merged.get(id));
  }
  pages.push(...original.pages.slice(cursor));
  return { ...original, pages };
}

// A single-target bearer has no user or team access. Evaluate only this
// ancestry on each request. An explicit workspace child still cannot cross
// a restricted ancestor. Never cache decisions between snapshots or grants.
export function agentTarget(data, acl, pid) {
  const pages = pageIndex(data);
  const chain = [];
  const target = pages.get(pid);
  if (target?.atlasSealed === 1) denied();
  for (let page = target; ; page = pages.get(page.parent)) {
    if (!page || page.deleted || chain.length > 80) denied();
    if (
      acl?.pages &&
      Object.hasOwn(acl.pages, page.id) &&
      acl.pages[page.id]?.mode === "restricted"
    )
      denied();
    chain.push(page);
    if (!page.parent) break;
  }
  const evaluate = pageRules(acl, null, "viewer");
  let access = "none";
  while (chain.length) access = evaluate(chain.pop(), access);
  if (!rank(access)) denied();
  return target;
}
