// Only in-memory fixtures, including all identities and access grants.
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { atlas } from "./atlas.mjs";

const email = (uid) => uid + "@test.invalid";
const page = (state, id) => state.data.pages.find((p) => p.id === id);
const pageIds = (state) => state.data.pages.map((p) => p.id);
const revision = (state) => ({
  version: state.version,
  accessVersion: state.accessVersion,
});
const change = (state, ...changes) => ({
  ...revision(state),
  changes,
  order: pageIds(state),
});
const owner = "owner";

async function setup(t) {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY,expires INTEGER); INSERT INTO atlas_sessions VALUES('session-fixture',4102444800000)",
  );
  t.after(() => db.close());
  const migrations = new URL("../scripts/fixtures/", import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((n) => n.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  const files = new Map();
  const env = {
    DB: {
      prepare(sql) {
        return {
          bind(...args) {
            const stmt = db.prepare(sql);
            return {
              first: () => stmt.get(...args),
              all: () => ({ results: stmt.all(...args) }),
              run: () => ({ meta: stmt.run(...args) }),
            };
          },
        };
      },
      batch(statements) {
        db.exec("BEGIN");
        try {
          const changes = statements.map((s) => s.run());
          db.exec("COMMIT");
          return changes;
        } catch (e) {
          db.exec("ROLLBACK");
          throw e;
        }
      },
    },
    BUCKET: {
      async put(name, value) {
        if (value instanceof ReadableStream)
          value = await new Response(value).arrayBuffer();
        files.set(name, value);
      },
      get: (name) => (files.has(name) ? new Response(files.get(name)) : null),
      delete: (name) => Promise.resolve(files.delete(name)),
    },
  };
  let id;
  async function api(actor, action, body = {}, status = 200, token) {
    const request = new Request("https://atlas.test/api/" + action, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",

        ...(token && { Authorization: "Bearer " + token }),
      },
      body: JSON.stringify({ id, ...body }),
    });
    const result = await atlas(request, {
      ...env,
      ownerSession: actor ? "session-fixture" : null,
      principal: actor
        ? { uid: actor, name: actor, email: email(actor) }
        : undefined,
    });
    const output = await result.text();
    assert.ok(
      [status].flat().includes(result.status),
      actor + " " + action + " " + result.status + ": " + output.slice(0, 200),
    );
    return result.status === 200 ? JSON.parse(output) : output;
  }
  await api(owner, "me");
  ({ id } = await api(owner, "create", {
    name: "Projects",
    icon: "board",
    data: {
      pages: [
        {
          id: "home",
          title: "Welcome",
          html: "<p>Hello <strong>there</strong></p>",
        },
        {
          id: "tasks",
          title: "Projects",
          db: {
            view: "table",
            properties: [],
            rows: [
              {
                id: "card",
                title: "First draft",
                status: "À faire",
                notes: "Early notes",
                comments: [{ author: "owner", text: "Keep this comment" }],
                notesHTML: "<p>Early <em>notes</em></p>",
              },
              { id: "other", title: "Unrelated", notes: "Secret sibling text" },
            ],
          },
        },
      ],
    },
  }));
  for (const actor of ["admin", "editor", "viewer", "guest"]) {
    await api(actor, "me");
    db.prepare("INSERT INTO members(wid,uid,role) VALUES(?,?,?)").run(
      id,
      actor,
      actor,
    );
  }
  const load = (actor = owner) => api(actor, "load");
  const edit = async (actor, pageId, apply) => {
    const state = await load(actor);
    const item = page(state, pageId);
    apply(item);
    return api(actor, "save", change(state, item));
  };
  const restrict = () =>
    api(owner, "pageAccess", {
      pageId: "tasks",
      mode: "restricted",
      grants: [{ type: "user", id: "guest", role: "editor" }],
    });
  return { api, load, edit, restrict, id, files };
}

const home = { pageId: "home" };
const card = { pageId: "tasks", rowId: "card" };
const restore = (target, version, state) => ({
  ...target,
  version,
  ifVersion: state.version,
  accessVersion: state.accessVersion,
});

test("Page revisions are ordered, scoped and reversible without rolling back unrelated changes", async (t) => {
  const { api, load, edit } = await setup(t);
  const original = page(await load(), "home");
  assert.deepEqual((await api(owner, "history", home)).entries, []);
  await edit("editor", "home", (p) => {
    p.title = "Proposal";
  });
  await edit(owner, "home", (p) => {
    p.html = "<p>New <b>copy</b></p>";
  });
  await edit(owner, "home", (p) => {
    p.icon = "board";
  });
  await edit(owner, "tasks", (p) => {
    p.title = "Roadmap";
  });
  const before = await load();
  const list = await api("admin", "history", home);
  assert.deepEqual(
    list.entries.map((e) => e.version),
    [2, 1],
  );
  assert.deepEqual(
    list.entries.map((e) => e.author),
    [owner, "editor"],
  );
  assert.deepEqual(
    list.entries.map((e) => e.fields),
    [["body"], ["title"]],
  );
  assert.ok(list.entries.every((e) => Number.isFinite(e.at) && e.at > 0));
  assert.equal(list.entries[1].title, "Welcome");
  assert.equal(list.current.title, "Proposal");
  assert.match(list.current.text, /New\s+copy/);
  const preview = await api(owner, "history", { ...home, version: 1 });
  assert.equal(preview.previous.title, "Welcome");
  assert.match(preview.previous.text, /Hello\s+there/);
  assert.doesNotMatch(JSON.stringify(preview), /strong|Secret sibling|Roadmap/);
  const { version } = await api(
    "admin",
    "historyRestore",
    restore(home, 1, before),
  );
  assert.equal(version, before.version + 1);
  const restored = await load();
  assert.deepEqual(page(restored, "home"), {
    ...page(before, "home"),
    title: original.title,
    html: original.html,
  });
  assert.deepEqual(page(restored, "tasks"), page(before, "tasks"));
  assert.deepEqual(
    (await api(owner, "history", home)).entries.map((e) => e.version),
    [before.version, 2, 1],
  );
  assert.deepEqual(
    (await api(owner, "history", { ...home, version: 1 })).previous,
    preview.previous,
  );
  await api(owner, "historyRestore", restore(home, before.version, restored));
  assert.deepEqual((await load()).data, before.data);
});

test("A record restore follows its ID and preserves properties, other records and current page rights", async (t) => {
  const { api, load, edit, restrict } = await setup(t);
  const first = await load();
  const old = page(first, "tasks").db.rows[0];
  await api(owner, "save", {
    ...change(first),
    recordChanges: [
      {
        pageId: "tasks",
        index: 0,
        row: {
          ...old,
          title: "Ready",
          notes: "Updated",
          notesHTML: "<h2>Updated</h2>",
        },
      },
    ],
  });
  await edit(owner, "tasks", (p) => {
    Object.assign(p.db.rows[0], {
      status: "Terminé",
      background: "blue",
      attachments: [{ name: "Keep this file", url: "/media/test" }],
    });
    p.db.rows[1].title = "Other edit";
    p.db.rows.reverse();
    p.db.view = "board";
  });
  await restrict();
  const before = await load();
  assert.deepEqual(
    (await api(owner, "history", card)).entries.map((e) => e.version),
    [1],
  );
  const preview = await api(owner, "history", { ...card, version: 1 });
  assert.equal(preview.current.title, "Ready");
  assert.equal(preview.previous.title, old.title);
  assert.match(preview.previous.text, /Early\s+notes/);
  assert.doesNotMatch(JSON.stringify(preview), /Secret sibling|Keep this|<em>/);
  await api(owner, "historyRestore", restore(card, 1, before));
  const after = await load();
  const expected = structuredClone(before.data);
  Object.assign(expected.pages.find((p) => p.id === "tasks").db.rows[1], {
    title: old.title,
    notes: old.notes,
    notesHTML: old.notesHTML,
  });
  assert.deepEqual(after.data, expected);
  assert.equal(after.accessVersion, before.accessVersion);
  assert.deepEqual(after.members, before.members);
  assert.deepEqual((await load("guest")).roles, { tasks: "editor" });
  assert.deepEqual((await load("editor")).roles, { home: "editor" });
});

test("Anonymous visitors, tokens, guests and non-admin members cannot inspect or restore prior content", async (t) => {
  const { api, load, edit, restrict } = await setup(t);
  await edit(owner, "tasks", (p) => {
    p.db.rows[0].title = "Revised";
  });
  const visible = await load("editor");
  assert.equal(visible.roles.tasks, "editor");
  await api("editor", "history", card, 403);
  await api("editor", "historyRestore", restore(card, 1, visible), 403);
  const { token } = await api(owner, "agent", { role: "editor" });
  await restrict();
  const state = await load();
  assert.equal((await load("guest")).roles.tasks, "editor");
  for (const [action, query] of [
    ["history", card],
    ["history", { ...card, version: 1 }],
    ["historyRestore", restore(card, 1, state)],
  ]) {
    for (const actor of ["guest", "editor", "viewer", "outsider", null]) {
      const refused = await api(actor, action, query, actor ? [403, 404] : 401);
      assert.doesNotMatch(refused, /First draft|Early notes|Revised/);
    }
    await api(null, action, query, 401, token);
  }
  assert.deepEqual(await load(), state);
});

test("Restoration rejects concurrent workspace or permission changes and missing targets", async (t) => {
  const { api, load, edit, restrict } = await setup(t);
  await edit(owner, "home", (p) => {
    p.title = "In progress";
  });
  const stale = await load();
  await edit(owner, "tasks", (p) => {
    p.title = "Other change";
  });
  await api(owner, "historyRestore", restore(home, 1, stale), 409);
  const beforeACL = await load();
  await restrict();
  const state = await load();
  assert.notEqual(state.accessVersion, beforeACL.accessVersion);
  for (const key of ["ifVersion", "accessVersion"]) {
    const body = restore(home, 1, state);
    delete body[key];
    await api(owner, "historyRestore", body, 409);
  }
  await api(
    owner,
    "historyRestore",
    { ...restore(home, 1, state), accessVersion: beforeACL.accessVersion },
    409,
  );
  for (const target of [
    { pageId: "missing" },
    { ...card, rowId: "missing" },
    { ...home, rowId: "card" },
  ]) {
    await api(owner, "history", target, [400, 404]);
    await api(owner, "historyRestore", restore(target, 1, state), [400, 404]);
  }
  await api(owner, "history", { ...home, version: 999 }, [400, 404]);
  await api(owner, "historyRestore", restore(home, 999, state), [400, 404]);
  assert.deepEqual(await load(), state);
});

test("History lookup is workspace-scoped even when page IDs and version numbers coincide", async (t) => {
  const { api, edit, load } = await setup(t);
  await edit(owner, "home", (p) => {
    p.title = "Latest proposal";
  });
  const before = await load();
  const data = {
    pages: [
      { id: "home", title: "Private memo", html: "<p>Separate workspace</p>" },
    ],
  };
  const { id } = await api(owner, "create", { name: "Independent", data });
  const second = await api(owner, "load", { id });
  assert.deepEqual((await api(owner, "history", { id, ...home })).entries, []);
  await api(owner, "history", { id, ...home, version: 1 }, [400, 404]);
  const memo = page(second, "home");
  memo.title = "Current memo";
  await api(owner, "save", { id, ...change(second, memo) });
  const current = await api(owner, "load", { id });
  const preview = await api(owner, "history", { id, ...home, version: 1 });
  assert.equal(preview.previous.title, "Private memo");
  assert.doesNotMatch(JSON.stringify(preview), /Welcome|proposal|Hello/);
  await api(owner, "historyRestore", { id, ...restore(home, 1, current) });
  assert.deepEqual((await api(owner, "load", { id })).data, data);
  assert.deepEqual(await load(), before);
});

test("Formatting-only edits preserve the previous rich body even when plain text does not change", async (t) => {
  const { api, load, edit } = await setup(t);
  const before = await load();
  await edit("editor", "tasks", (p) => {
    p.db.rows[0].notesHTML = "<p>Early <strong>notes</strong></p>";
  });
  const current = await load();
  assert.deepEqual(
    (await api(owner, "history", card)).entries.map((e) => e.version),
    [before.version],
  );
  await api(owner, "historyRestore", restore(card, before.version, current));
  assert.deepEqual((await load()).data, before.data);
});

test("Retention keeps the 30 newest revisions, dropping older objects and rejecting expired restores", async (t) => {
  const { api, edit, load, files, id } = await setup(t);
  for (let i = 1; i <= 32; i++) {
    await edit(owner, "home", (p) => {
      p.title = "Draft " + i;
    });
  }
  const state = await load();
  const { entries } = await api(owner, "history", home);
  assert.deepEqual(
    entries.map((e) => e.version),
    Array.from({ length: 30 }, (_, index) => 32 - index),
  );
  assert.equal(
    [...files.keys()].filter((key) => key.startsWith("revisions/" + id + "/"))
      .length,
    30,
  );
  await api(owner, "history", { ...home, version: 2 }, 404);
  await api(owner, "historyRestore", restore(home, 2, state), 404);
  assert.equal(
    (await api(owner, "history", { ...home, version: 3 })).previous.title,
    "Draft 2",
  );
  assert.deepEqual(await load(), state);
});

test("Server-owned revision metadata stays out of load responses and resists create and save injection", async (t) => {
  const { api, load, edit, files, id } = await setup(t);
  await edit(owner, "home", (p) => {
    p.title = "Draft";
  });
  const key = [...files.keys()].find((key) =>
    key.startsWith("revisions/" + id + "/"),
  );
  assert.ok(key);
  const forged = [
    {
      key,
      version: 987,
      at: Date.now(),
      author: "Forged author",
      items: [[JSON.stringify(["home", null]), "Forged title", ["title"]]],
    },
  ];
  for (const actor of [owner, "admin", "editor", "viewer"]) {
    const state = await load(actor);
    assert.doesNotMatch(JSON.stringify(state), /__atlasRevisions|revisions\//);
  }
  const state = await load();
  const injected = { ...state.data, __atlasRevisions: forged };
  const created = await api(owner, "create", { name: "Copy", data: injected });
  const copied = await api(owner, "load", { id: created.id });
  assert.deepEqual(copied.data, state.data);
  assert.deepEqual(
    (await api(owner, "history", { id: created.id, ...home })).entries,
    [],
  );
  for (const [name, value] of files) {
    if (name.startsWith("snap/"))
      assert.doesNotMatch(String(value), /Forged author|Forged title/);
  }
  await api(owner, "save", { ...revision(state), data: injected });
  const saved = await load();
  assert.deepEqual(saved.data, state.data);
  const list = await api(owner, "history", home);
  assert.deepEqual(
    list.entries.map((e) => e.version),
    [1],
  );
  assert.doesNotMatch(
    JSON.stringify(list),
    /Forged author|Forged title|__atlasRevisions|revisions\//,
  );
  await api(owner, "history", { ...home, version: 987 }, 404);
  await api(owner, "historyRestore", restore(home, 987, saved), 404);
});

test("Deleting and recreating a record with the same ID does not transfer history or erase sibling revisions", async (t) => {
  const { api, edit, load } = await setup(t);
  const other = { pageId: "tasks", rowId: "other" };
  await edit(owner, "tasks", (p) => {
    p.db.rows[0].title = "Revised draft";
    p.db.rows[1].title = "New sibling";
  });
  assert.equal((await api(owner, "history", card)).entries.length, 1);
  await edit(owner, "tasks", (p) => {
    p.db.rows.shift();
  });
  await api(owner, "history", card, 404);
  await edit(owner, "tasks", (p) => {
    p.db.rows.push({ id: "card", title: "Replacement", notes: "Clean slate" });
  });
  const state = await load();
  assert.deepEqual((await api(owner, "history", card)).entries, []);
  await api(owner, "history", { ...card, version: 1 }, 404);
  await api(owner, "historyRestore", restore(card, 1, state), 404);
  assert.deepEqual(await load(), state);
  assert.equal(
    (await api(owner, "history", { ...other, version: 1 })).previous.title,
    "Unrelated",
  );
  await edit(owner, "tasks", (p) => {
    p.db.rows[1].title = "Changed replacement";
  });
  const history = await api(owner, "history", card);
  assert.deepEqual(
    history.entries.map((e) => e.version),
    [state.version],
  );
  assert.equal(history.entries[0].title, "Replacement");
});
