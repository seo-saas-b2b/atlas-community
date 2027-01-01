import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { openSQLite } from "../scripts/sqlite.mjs";
import { setupD1 } from "../cloudflare/d1-bucket.mjs";
import { atlas } from "./atlas.mjs";

const source = (file) =>
  readFileSync(new URL("./ui/" + file, import.meta.url), "utf8");
const modules = [
  "i18n",
  "i18n-app",
  "i18n-library",
  "icons",
  "clean",
  "row-content",
  "collab-ui",
  "app",
]
  .map((name) => source(name + ".js"))
  .join("\n");
function ui(t, pages) {
  const { window } = new JSDOM(source("index.html"), {
    url: "https://atlas.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => window.close());
  const q = (selector) => window.document.querySelector(selector);
  const all = (selector) => [...window.document.querySelectorAll(selector)];
  const calls = [];
  window.fetch = async (path, req) => {
    calls.push([path, JSON.parse(req.body)]);
    return Response.json({ items: [] });
  };
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  // Mount the production sidebar and palette on a fictional projection.
  window.eval(
    modules.replace("start().catch", "Promise.resolve().catch") +
      `
    me = {user:{id:"fiction",name:"Sample"}};
    root.innerHTML = "<aside></aside>";
    window.fixture = {
      set(space, target) {
        w = space;
        pages = w.data.pages;
        p = find(target);
        nav();
      },
      search: catalogSearch,
      refresh: nav
    };
  `,
  );
  const set = (data, id, fields) =>
    window.fixture.set(
      {
        id: "sample",
        name: "Synthetic workspace",
        role: "owner",
        data: { pages: data },
        ...fields,
      },
      id,
    );
  set(pages, pages.findLast((item) => !item.deleted).id);
  return { window, q, all, set, calls };
}

test("A large sidebar keeps the selected path, pages siblings in order and rechecks the visible projection", (t) => {
  const pages = Array.from({ length: 135 }, (_, i) => ({
    id: "p" + i,
    title: "Project " + i,
  }));
  pages.push({ id: "note", title: "Selected", parent: "p130" });
  const { q, all, set, calls } = ui(t, pages);
  const ids = () => all("#al-pages [data-node]").map((x) => x.dataset.node);
  assert.deepEqual(
    ids().slice(0, 60),
    pages.slice(0, 60).map((p) => p.id),
  );
  assert.deepEqual(ids().slice(60), ["p130", "note"]);
  assert.equal(q("#al-pages .active").dataset.node, "note");
  assert.deepEqual(calls, [["/api/inbox", { id: "sample", badge: true }]]);
  q("#al-pages [data-a=library-more]").click();
  assert.equal(ids().length, 122);
  assert.equal(q("#al-pages [data-a=go]:focus").dataset.v, "p60");
  q("#al-pages [data-a=library-more]").click();
  assert.equal(ids().length, 136);
  assert.equal(new Set(ids()).size, 136);
  assert.equal(q("#al-pages [data-a=library-more]"), null);
  set([pages[1]], "p1", { role: "guest" });
  assert.deepEqual(
    all("aside [data-node]").map((x) => x.dataset.node),
    ["p1"],
  );
  assert.doesNotMatch(q("aside").textContent, /Selected|Project 130/);
});

test("Row links are reindexed on change. Search defers titles until typing, keeps favorites first and checks the full visible catalog", async (t) => {
  let reads = 0;
  const pages = Array.from({ length: 129 }, (_, i) => ({
    id: "p" + i,
    title: "Page " + i,
  }));
  pages[108].fav = true;
  const rows = [
    {
      id: "record",
      get title() {
        reads++;
        return "Café note";
      },
      notesHTML: "<p>Saffron</p>",
    },
    { id: "closed", title: "Saffron archived", atlasArchived: true },
    { id: "gone", title: "Saffron deleted", deleted: true },
  ];
  pages.push({ id: "db", db: { rows }, title: "List" });
  pages.push({
    id: "draft",
    parent: "db",
    sourceRow: "record",
    title: "Subpage",
  });
  pages.push({ id: "deleted", title: "Saffron hidden", deleted: true });
  const { q, all, window } = ui(t, pages);
  assert.equal(q("aside [data-node=draft]"), null);
  rows[0].id = "replacement";
  window.fixture.refresh();
  assert.ok(q("aside [data-node=draft]"));
  window.fixture.search();
  assert.equal(reads, 0);
  const ids = () => all("#results [data-a=go]").map((x) => x.dataset.v);
  assert.equal(ids().length, 60);
  assert.equal(ids()[0], "p108");
  q("#results .al-more").click();
  assert.equal(ids().length, 120);
  q("#results .al-more").click();
  assert.equal(new Set(ids()).size, 131);
  const query = q("#query");
  const type = (value) => {
    query.focus();
    query.value = value;
    query.oninput();
  };
  type("cafe");
  assert.match(q("#results").textContent, /Café note/);
  type("saffron");
  for (let i = 0; i < 100 && q("#results [role=status]"); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(all("#results [data-a=task]").length, 1);
  assert.match(q("#results").textContent, /Café note/);
  assert.doesNotMatch(q("#results").textContent, /deleted|archived|hidden/);
  type("Page 125");
  assert.deepEqual(ids(), ["p125"]);
});

async function inbox(t) {
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  await setupD1(db);
  const run = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  const acl = JSON.stringify({ pages: { private: { mode: "restricted" } } });
  await run(
    "INSERT INTO spaces(id,name,icon,version,ref,acl) VALUES('sample','Sample','page',1,'doc',?)",
    acl,
  );
  await run(
    "INSERT INTO members VALUES('sample','owner','owner'),('sample','viewer','viewer')",
  );
  const pages = [
    { id: "open", title: "Example" },
    { id: "private", title: "Secret" },
    { id: "gone", deleted: true },
  ];
  let reads = 0;
  async function get(uid, badge, action = "inbox", expected = 200, duringRead) {
    const response = await atlas(
      new Request("https://atlas.test/api/" + action, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: "sample", badge }),
      }),
      {
        DB: db,
        BUCKET: {
          get: async () => {
            reads++;
            await duringRead?.();
            return Response.json({ pages });
          },
        },
        principal: { uid, email: uid + "@example.invalid" },
        isMember: uid !== "owner",
      },
    );
    const data = await response.json();
    assert.equal(response.status, expected, JSON.stringify(data));
    return data;
  }
  const mention = (id, pid, who, rid = "") =>
    run(
      "INSERT INTO discussions(id,wid,pid,rid,uid,author,body,created,updated,mentions) VALUES(?,'sample',?,?,'author','Sample','Private text',1,?,?)",
      String(id),
      pid,
      rid,
      id,
      JSON.stringify([who]),
    );
  return { run, get, mention, reads: () => reads };
}

test("Idle inbox and revision checks avoid snapshot reads and require membership", async (t) => {
  const { get, run, reads, mention } = await inbox(t);
  await mention(1, "open", "other");
  assert.deepEqual(await get("owner", true), { requests: [], items: [] });
  assert.deepEqual(await get("viewer", false), { requests: [], items: [] });
  await run(
    "INSERT INTO grants(hash,wid,kind,role,pid,expires) VALUES('grant','sample','request','viewer','open',4102444800000)",
  );
  assert.deepEqual(await get("owner", false, "version"), {
    role: "owner",
    requests: 1,
    version: 1,
    accessVersion: 0,
  });
  assert.deepEqual(await get("viewer", false, "version"), {
    role: "viewer",
    requests: 0,
    version: 1,
    accessVersion: 0,
  });
  await get("unknown", true, "inbox", 404);
  await get("unknown", true, "version", 404);
  assert.deepEqual(await get("owner", true), { requests: [], items: [] });
  assert.equal(reads(), 0);
  assert.equal((await get("owner", false)).requests.length, 1);
  assert.equal(reads(), 1);
});

test("The badge carries timestamps only, checks visibility and rejects membership changes while reading", async (t) => {
  const { get, run, mention } = await inbox(t);
  await mention(11, "open", "viewer");
  await mention(12, "private", "viewer");
  await mention(13, "gone", "viewer");
  await mention(14, "open", "viewer", "missing-row");
  assert.deepEqual(await get("viewer", true), {
    requests: [],
    items: [{ updated: 11 }],
  });
  const full = await get("viewer", false);
  assert.equal(full.items.length, 1);
  assert.equal(full.items[0].body, "Private text");
  const stale = await get("viewer", true, "inbox", 409, () =>
    run("DELETE FROM members WHERE uid='viewer'"),
  );
  assert.equal(stale.items, undefined);
});
