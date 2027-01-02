import { test } from "node:test";
import assert from "node:assert/strict";
import {
  rank,
  isAdmin,
  resolveAccess,
  targetAccess,
  projectData,
  mergeScoped,
} from "./access.mjs";
import { forPage } from "./collaboration.mjs";

const page = (id, parent = "") => ({ id, title: id, parent });
const grant = (id, role, type = "user") => ({ type, id, role });
const restrict = (...grants) => ({ mode: "restricted", grants });
const get = (data, id) => data.pages.find((p) => p.id === id);
const forbidden = (fn) =>
  assert.throws(fn, { message: "Accès refusé", status: 403 });

function sample() {
  const data = {
    internal: "server-only",
    notionNames: { aa11: "Alice", bb22: "Boris" },
    pages: [
      page("main"),
      { ...page("private"), html: "user://bb-22" },
      {
        ...page("shared", "private"),
        sourceRow: "private-row",
        html: "user://aa-11",
      },
      page("child", "shared"),
      page("open"),
      page("employees", "private"),
      page("closed"),
      page("restricted", "closed"),
      page("other"),
    ],
  };
  const acl = {
    teams: [
      { id: "open", visibility: "open", members: [{ userId: "member" }] },
      { id: "closed", visibility: "closed", members: [{ userId: "member" }] },
      { id: "secret", visibility: "private", members: [{ userId: "guest" }] },
    ],
    pages: {
      private: restrict(),
      shared: restrict(grant("guest", "editor"), grant("member", "commenter")),
      child: { mode: "inherit", grants: [grant("member", "editor")] },
      open: restrict(grant("open", "full", "team")),
      employees: { mode: "workspace" },
      closed: restrict(
        grant("closed", "editor", "team"),
        grant("member", "viewer"),
      ),
      restricted: restrict(grant("secret", "viewer", "team")),
      other: restrict(grant("guest", "commenter")),
    },
  };
  return { data, acl };
}

function scope(uid = "guest", role = "guest", { data, acl } = sample()) {
  const roles = resolveAccess(data, acl, uid, role);
  const proposal = projectData(data, roles, isAdmin(role));
  const save = () => mergeScoped(data, proposal, roles, role);
  return { data, roles, proposal, save };
}

test("rank, unknown and inherited object keys fail closed", () => {
  assert.deepEqual(
    [
      "none",
      "viewer",
      "commenter",
      "content",
      "editor",
      "full",
      "admin",
      "owner",
    ].map(rank),
    [0, 1, 2, 3, 4, 5, 6, 7],
  );
  for (const r of [
    "guest",
    "manager",
    "constructor",
    "toString",
    undefined,
    null,
    false,
  ]) {
    assert.equal(rank(r), 0);
    assert.equal(isAdmin(r), false);
  }
  const data = {
    pages: [page("__proto__"), page("constructor"), page("toString")],
  };
  const acl = {
    pages: {
      ["__proto__"]: restrict(grant("g", "full")),
      constructor: restrict(grant("g", "owner")),
    },
  };
  const roles = resolveAccess(data, acl, "g", "guest");
  assert.deepEqual(roles, {
    ["__proto__"]: "full",
    constructor: "none",
    toString: "none",
  });
  assert.deepEqual(projectData(data, {}), { pages: [] });
  assert.deepEqual(projectData(data, roles).pages, [page("__proto__")]);
});

test("inherited, workspace and restricted policies, private teams and guests", () => {
  const { roles } = scope();
  assert.deepEqual(roles, {
    main: "none",
    private: "none",
    shared: "editor",
    child: "editor",
    open: "none",
    employees: "none",
    closed: "none",
    restricted: "viewer",
    other: "commenter",
  });
  assert.deepEqual(scope("member", "viewer").roles, {
    main: "viewer",
    private: "none",
    shared: "commenter",
    child: "editor",
    open: "full",
    employees: "viewer",
    closed: "editor",
    restricted: "none",
    other: "none",
  });
  for (const role of ["owner", "admin"]) {
    const { roles, proposal, data } = scope("manager", role);
    assert.ok(Object.values(roles).every((r) => r === role));
    assert.deepEqual(proposal.pages, data.pages);
    assert.deepEqual(proposal.notionNames, data.notionNames);
  }
});

test("workspace tokens cannot receive direct grants or inherit privileged team membership", () => {
  const { data, acl } = sample();
  acl.pages.private.grants.push(grant(null, "full"));
  acl.teams[1].members.push({ userId: null });
  assert.deepEqual(scope(null, "editor", { data, acl }).roles, {
    main: "editor",
    private: "none",
    shared: "none",
    child: "none",
    open: "none",
    employees: "editor",
    closed: "none",
    restricted: "none",
    other: "none",
  });
  assert.equal(scope("outside", "viewer").roles.open, "viewer");
  assert.equal(scope("outside", "guest").roles.open, "none");
  assert.equal(scope("member", "guest").roles.open, "full");
});

test("projection hides private parent, row and unrelated identities; save restores links", () => {
  const { data, proposal, save } = scope();
  assert.deepEqual(
    proposal.pages.map((p) => p.id),
    ["shared", "child", "restricted", "other"],
  );
  assert.deepEqual(proposal.notionNames, { aa11: "Alice" });
  assert.ok(!JSON.stringify(proposal).includes("private"));
  assert.equal(proposal.internal, undefined);
  assert.deepEqual(save(), data);
  proposal.pages[0].title = "Changed";
  proposal.notionNames.aa11 = "spoof";
  proposal.acl = {};
  const result = save();
  assert.equal(get(data, "shared").title, "shared");
  assert.deepEqual(get(result, "shared"), {
    ...get(data, "shared"),
    title: "Changed",
  });
  assert.deepEqual(result.notionNames, data.notionNames);
  assert.equal(result.acl, undefined);
  assert.deepEqual(
    result.pages.map((p) => p.id),
    data.pages.map((p) => p.id),
  );
});

test("guest can create nested pages only under editable visible parents", () => {
  const { proposal, save } = scope();
  proposal.pages.unshift(page("grandchild", "new"), page("new", "shared"));
  const saved = save();
  assert.deepEqual(get(saved, "grandchild"), page("grandchild", "new"));
  assert.equal(save().pages.length, sample().data.pages.length + 2);
  for (const parent of ["private", "not-found", "restricted", "other", ""]) {
    const { proposal, save } = scope();
    proposal.pages.push(page("new", parent));
    forbidden(save);
  }
  const asEditor = scope("u", "editor");
  asEditor.proposal.pages.push(page("new"));
  assert.ok(get(asEditor.save(), "new"));
});

test("no hidden ID collisions, inaccessible pointers, omissions or permission fields", () => {
  for (const patch of [
    (p) => p.pages.push(page("private", "shared")),
    (p) => p.pages.push(page("shared", "shared")),
    (p) => p.pages.push(page("__proto__", "shared")),
    (p) => p.pages.pop(),
    (p) => p.pages.shift(),
    (p) => p.pages.reverse(),
    (p) => (get(p, "other").title = "Edit"),
    (p) => (get(p, "restricted").deleted = "restricted"),
    (p) => (get(p, "shared").role = "owner"),
    (p) => (get(p, "shared").parent = "private"),
    (p) => (get(p, "shared").sourceRow = "stolen"),
    (p) => (get(p, "child").parent = "other"),
  ]) {
    const { proposal, data, save } = scope();
    const copy = structuredClone(data);
    patch(proposal);
    forbidden(save);
    assert.deepEqual(data, copy);
  }
});

test("reorder siblings, add between pages and preserve all hidden pages in original order", () => {
  const { proposal, data, save } = scope("u", "editor");
  const hidden = data.pages.filter((p) => !get(proposal, p.id));
  const item = get(proposal, "main");
  proposal.pages.splice(proposal.pages.indexOf(item), 1);
  proposal.pages.push(page("new"), item);
  const result = save();
  assert.deepEqual(
    result.pages.filter((p) => !get(proposal, p.id)),
    hidden,
  );
  assert.deepEqual(
    result.pages.filter((p) => get(proposal, p.id)),
    proposal.pages.map((p) => get(result, p.id)),
  );
});

test("moving requires full on subtree and editable origin/destination, cycles fail", () => {
  const tree = {
    data: {
      pages: [page("a"), page("b"), page("sub", "a"), page("child", "sub")],
    },
    acl: {
      pages: {
        sub: restrict(grant("lead", "full"), grant("writer", "editor")),
      },
    },
  };
  const lead = scope("lead", "editor", tree);
  get(lead.proposal, "sub").parent = "b";
  assert.equal(get(lead.save(), "sub").parent, "b");
  const writer = scope("writer", "editor", tree);
  get(writer.proposal, "sub").parent = "b";
  forbidden(writer.save);
  const viewer = scope("lead", "viewer", tree);
  get(viewer.proposal, "sub").parent = "b";
  forbidden(viewer.save);
  get(lead.proposal, "sub").parent = "child";
  assert.throws(lead.save, { status: 400 });
  for (const grants of [
    [],
    [grant("lead", "viewer")],
    [grant("lead", "editor")],
  ]) {
    tree.acl.pages.child = restrict(...grants);
    const scoped = scope("lead", "editor", tree);
    get(scoped.proposal, "sub").parent = "b";
    forbidden(scoped.save);
  }
});

test("trash and restore a subtree atomically; hidden descendants cannot be trashed", () => {
  const { proposal, save } = scope();
  get(proposal, "shared").deleted = "shared";
  forbidden(save);
  get(proposal, "child").deleted = "shared";
  const trashed = save();
  const restored = scope("guest", "guest", {
    data: trashed,
    acl: sample().acl,
  });
  for (const page of restored.proposal.pages) delete page.deleted;
  assert.deepEqual(restored.save(), sample().data);
  const { data, acl } = sample();
  acl.pages.child = restrict();
  const scoped = scope("guest", "guest", { data, acl });
  get(scoped.proposal, "shared").deleted = "shared";
  forbidden(scoped.save);
  get(data, "private").deleted = "private";
  get(data, "shared").deleted = "private";
  const secret = scope("guest", "guest", { data, acl });
  assert.equal(get(secret.proposal, "shared").deleted, "shared");
  assert.deepEqual(secret.save(), data);
  delete get(secret.proposal, "shared").deleted;
  forbidden(secret.save);
});

function dbScope(role = "content") {
  const db = {
    view: "board",
    properties: [
      { id: "prop_1", type: "status", name: "Status" },
      {
        id: "tags",
        type: "multi_select",
        name: "Tags",
        options: [{ name: "A" }, { name: "B" }],
      },
      { id: "hours", type: "number", name: "Hours" },
      { id: "closed", type: "checkbox", name: "Closed" },
      { id: "date", type: "datetime", name: "Date" },
    ],
    fieldOptions: { status: [{ name: "Planned" }, { name: "Done" }] },
    fieldAliases: { status: "prop_1" },
    rows: [
      {
        id: "one",
        title: "One",
        status: "Planned",
        prop_1: "old",
        notes: "Text",
        comments: [{ author: "someone", text: "Keep" }],
        notionMedia: { img: "/media/safe" },
      },
      { id: "two", title: "Two", status: "Done", prop_1: "Done", tags: ["A"] },
    ],
  };
  const data = { pages: [{ ...page("db"), db }, page("child", "db")] };
  const acl = { pages: { db: restrict(grant("guest", role)) } };
  const s = scope("guest", "guest", { data, acl });
  return { ...s, db: get(s.proposal, "db").db };
}

test("content grants allow rich text, cells, attachments, moving cards, creation and duplication", () => {
  const { data, db, roles, save } = dbScope();
  assert.deepEqual(roles, { db: "content", child: "viewer" });
  Object.assign(db.rows[0], {
    title: "Edited",
    status: "Done",
    tags: ["A", "B"],
    hours: 2,
    closed: true,
    notesHTML: "<p>Text</p>",
    date: "2026-03-20T14:00",
    emoji: "A",
    background: "blue",
    attachments: [{ id: "file", name: "Plan.pdf", url: "/media/file" }],
  });
  const dup = structuredClone(db.rows[0]);
  dup.id = "copy";
  delete dup.comments;
  db.rows.push(dup, { id: "new", status: "Planned", title: "New" });
  db.rows.reverse();
  const rows = get(save(), "db").db.rows;
  assert.deepEqual(
    rows.map((r) => r.id),
    ["new", "copy", "two", "one"],
  );
  assert.equal(rows[3].prop_1, "Done");
  assert.equal(rows[0].prop_1, "Planned");
  assert.equal(db.rows[3].prop_1, "old");
  assert.equal(get(data, "db").db.rows[0].title, "One");
});

test("content denies view/schema changes, forged rows, added options, hard/soft delete and hidden metadata", () => {
  for (const patch of [
    ({ proposal }) => (get(proposal, "db").title = "Edited"),
    ({ proposal }) => (get(proposal, "db").deleted = "db"),
    ({ proposal }) => (get(proposal, "child").title = "Edited"),
    ({ proposal }) => proposal.pages.push(page("new", "db")),
    ({ db }) => (db.view = "table"),
    ({ db }) => db.properties.pop(),
    ({ db }) => (db.fieldAliases.status = "tags"),
    ({ db }) => db.fieldOptions.status.push({ name: "New" }),
    ({ db }) => db.rows.pop(),
    ({ db }) => (db.rows[1].id = "replacement"),
    ({ db }) => (db.rows[1].id = "one"),
    ({ db }) => (db.rows[1].deleted = true),
    ({ db }) => (db.rows[0].status = "New"),
    ({ db }) => db.rows[1].tags.push("New"),
    ({ db }) => (db.rows[1].other = "unregistered"),
    ({ db }) => (db.rows[1].hours = { name: "Invalid" }),
    ({ db }) => (db.rows[1].notesHTML = { content: "Invalid" }),
    ({ db }) =>
      (db.rows[1].attachments = [
        { name: "file", url: "https://example.test" },
      ]),
    ({ db }) => (db.rows[0].notionMedia.img = "/media/other"),
    ({ db }) =>
      db.rows.push({ id: "third", notionMedia: { img: "/media/other" } }),
  ]) {
    const s = dbScope();
    patch(s);
    forbidden(s.save);
  }
});

test("all roles preserve existing comments and block forged legacy comments", () => {
  for (const role of ["content", "editor", "full"]) {
    for (const patch of [
      (db) => (db.rows[0].comments[0].text = "Changed"),
      (db) => delete db.rows[0].comments,
      (db) => (db.rows[1].comments = [{ author: "someone", text: "Spoof" }]),
      (db) =>
        db.rows.push({
          id: "new",
          comments: [{ author: "someone", text: "Spoof" }],
        }),
    ]) {
      const { db, save } = dbScope(role);
      patch(db);
      forbidden(save);
    }
  }
});

test("syncFields leaves original aliases alone on unrelated edits and normalises MCP edits", () => {
  const { db, save } = dbScope();
  db.rows[0].notes = "New";
  db.rows[0].recordSupplement = true;
  db.rows[0].prop_1 = "stale";
  assert.equal(get(save(), "db").db.rows[0].prop_1, "old");
  db.rows[0].status = "Done";
  assert.equal(get(save(), "db").db.rows[0].prop_1, "Done");
  const editor = dbScope("editor");
  editor.db.view = "table";
  editor.db.rows.splice(1, 1);
  assert.equal(get(editor.save(), "db").db.view, "table");
});

test("Card subpage associations require write access on a visible database and a valid target", () => {
  const { proposal, save } = dbScope("editor");
  const child = get(proposal, "child");
  child.sourceRow = "one";
  assert.equal(get(save(), "child").sourceRow, "one");
  child.sourceRow = "missing";
  forbidden(save);
  const readonly = dbScope("editor");
  readonly.roles.db = "viewer";
  get(readonly.proposal, "child").sourceRow = "one";
  forbidden(readonly.save);
  const { proposal: copy, save: submit } = dbScope("editor");
  copy.pages.push({ ...page("new", "db"), sourceRow: "two" });
  assert.equal(get(submit(), "new").sourceRow, "two");
});
test("only the owner can change a locked database structure, row edits still work", () => {
  const data = {
    pages: [
      {
        ...page("db"),
        db: {
          structureLocked: true,
          view: "table",
          rows: [{ id: "r", title: "A" }],
        },
      },
    ],
  };
  const roles = { db: "editor" };
  const diff = structuredClone(data);
  diff.pages[0].db.rows[0].title = "B";
  assert.equal(
    mergeScoped(data, diff, roles, "editor").pages[0].db.rows[0].title,
    "B",
  );
  diff.pages[0].db.view = "list";
  forbidden(() => mergeScoped(data, diff, roles, "editor"));
  delete diff.pages[0].db.structureLocked;
  forbidden(() => mergeScoped(data, diff, roles, "editor"));
  assert.equal(
    mergeScoped(data, diff, { db: "owner" }, "owner").pages[0].db.view,
    "list",
  );
  forbidden(() => mergeScoped(diff, data, roles, "editor"));
});

test("Per-page and workspace decisions agree across users, teams, token scopes and revocations", () => {
  const { data, acl } = sample();
  data.pages.push({ ...page("db"), db: { rows: [] } }, page("row", "db"));
  acl.pages.db = restrict(grant("guest", "content"));
  acl.teams[0].members.push({ userId: "lead", role: "manager" });
  acl.pages.open = restrict({
    ...grant("open", "editor", "team"),
    managerRole: "full",
  });
  const principals = [
    ["lead", "viewer"],
    ["guest", "guest"],
    ["member", "viewer"],
    ["owner", "owner"],
    ["unset", "unknown"],
    [null, "editor"],
  ];
  for (const { id } of data.pages) {
    const access = targetAccess(data, acl, id);
    for (const [uid, role] of principals)
      assert.equal(access(uid, role), resolveAccess(data, acl, uid, role)[id]);
  }
  const access = targetAccess(data, acl, "open");
  assert.equal(access("lead", "viewer"), "full");
  assert.equal(access(null, "editor"), "none");
  assert.equal(access("lead", "viewer"), "full");
  assert.equal(targetAccess(data, acl, "row")("guest", "guest"), "viewer");
  acl.teams[0].members = [];
  assert.equal(targetAccess(data, acl, "open")("lead", "viewer"), "viewer");
  acl.pages.open.grants = [];
  assert.equal(targetAccess(data, acl, "open")("lead", "viewer"), "none");
  assert.equal(targetAccess(data, acl, "absent")("owner", "owner"), "none");
});

test("The sharing panel indexes the workspace once, independent of the member count", () => {
  let reads = 0;
  const pages = Array.from({ length: 2000 }, (_, i) => ({
    get id() {
      reads++;
      return "p" + i;
    },
    parent: i % 8 ? "p" + (i - 1) : "",
    title: "Example",
  }));
  const members = Array.from({ length: 32 }, (_, i) => ({
    id: "m" + i,
    role: "viewer",
  }));
  const acl = { pages: { p0: restrict(grant("m1", "commenter")) } };
  const audience = forPage({}, { pages }, members, "p7", acl);
  assert.deepEqual(audience, [{ ...members[1], access: "commenter" }]);
  // Count visits instead of asserting wall time on shared CI runners.
  assert.ok(reads < pages.length * 5);
});

test("Inheritance depth is order independent and invalid ancestry never grants access", () => {
  const chain = Array.from({ length: 81 }, (_, i) =>
    page("p" + i, i ? "p" + (i - 1) : ""),
  );
  for (const pages of [chain, [...chain].reverse()]) {
    assert.equal(resolveAccess({ pages }, {}, "u", "editor").p80, "editor");
    assert.equal(targetAccess({ pages }, {}, "p80")("u", "editor"), "editor");
  }
  const long = [...chain, page("p81", "p80")];
  for (const pages of [
    long,
    [...long].reverse(),
    [page("a", "b"), page("b", "a")],
    [page("a", "missing")],
    [page("a"), page("a")],
  ]) {
    assert.throws(() => resolveAccess({ pages }, {}, "u", "viewer"), {
      status: 400,
    });
    assert.throws(
      () =>
        targetAccess({ pages }, {}, long.length === pages.length ? "p81" : "a"),
      { status: 400 },
    );
  }
});

test("Agent target checks the entire ancestry and indexes page IDs once", async () => {
  const { agentTarget } = await import("./access.mjs");
  const data = {
    pages: Array.from({ length: 82 }, (_, n) => ({
      id: "p" + n,
      parent: n ? "p" + (n - 1) : "",
    })),
  };
  const acl = { pages: { p80: { mode: "workspace" } } };
  const rejected = (pid) =>
    assert.throws(
      () => agentTarget(data, acl, pid),
      (error) => error.status === 403,
    );
  assert.equal(agentTarget(data, acl, "p80"), data.pages[80]);
  rejected("p81");
  rejected("absent");
  acl.pages.p0 = { mode: "restricted" };
  rejected("p80");
  delete acl.pages.p0;
  data.pages[0].deleted = true;
  rejected("p80");
  delete data.pages[0].deleted;
  data.pages[0].parent = "missing";
  rejected("p80");
  data.pages[0].parent = "p2";
  rejected("p2");
  data.pages.push({ id: "p2" });
  assert.throws(
    () => agentTarget(data, acl, "p2"),
    (error) => error.status === 400,
  );
});
