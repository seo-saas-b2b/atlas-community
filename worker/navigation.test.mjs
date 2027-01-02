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
  "i18n-teamspaces",
  "dropdown",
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

test("Sidebar reuses unchanged rows but refreshes selection, permissions, language and workspace", (t) => {
  const pages = [
    { id: "home", title: "Home" },
    { id: "alpha", title: "Budget", fav: true },
    { id: "beta", title: "Plan" },
  ];
  const { q, set, all, window } = ui(t, pages);
  const row = () => q("#al-pages [data-node=alpha]");
  const first = row();
  const tree = q("aside .tree");
  tree.scrollTop = 42;
  set(pages, "alpha");
  assert.equal(row(), first);
  assert.equal(all("[data-node=alpha].active").length, 2);
  assert.equal(q("[data-node=beta].active"), null);
  assert.ok(first.querySelector("[data-a=child]"));
  set(pages, "home");
  assert.equal(tree.scrollTop, 42);
  assert.equal(q(".al-home").getAttribute("aria-current"), "page");
  assert.equal(q(".navrow.active"), null);
  set(pages, "beta");
  assert.equal(q(".al-home").hasAttribute("aria-current"), false);
  assert.equal(row(), first);
  set(pages, "alpha", { roles: { alpha: "viewer" } });
  assert.equal(first.isConnected, false);
  assert.equal(q("[data-node=alpha] [data-a=child]"), null);
  window.AtlasI18n.use("es", false);
  window.fixture.refresh();
  assert.match(q(".al-home").textContent, /Inicio/);
  const previous = row();
  set(pages, "alpha", { id: "other", roles: { alpha: "viewer" } });
  assert.equal(previous.isConnected, false);
  pages[1].title = "Renamed";
  window.fixture.refresh();
  assert.match(row().textContent, /Renamed/);
  assert.doesNotMatch(q("aside").textContent, /Budget/);
});

test("Sidebar dropdowns restore focus from nested choices and settings", (t) => {
  const { window, q } = ui(t, [{ id: "home", title: "Home" }]);
  // jsdom provides focus and events, but cannot lay out visible elements.
  window.HTMLElement.prototype.getClientRects = () => ({ length: 1 });
  window.HTMLElement.prototype.getBoundingClientRect = () => new window.DOMRect(8, 8, 24, 24);
  const key = (target, key) => target.dispatchEvent(new window.KeyboardEvent("keydown", {
    key,
    bubbles: true,
    cancelable: true,
  }));
  const create = q("aside [data-a=new]");
  create.focus();
  key(create, "ArrowDown");
  assert.equal(q("#app-menu [data-a=make]"), window.document.activeElement);
  const restricted = q("#app-menu [data-a=restricted]");
  restricted.focus();
  key(restricted, "ArrowRight");
  const createRestricted = q("#app-menu-1 [data-a=make-restricted]");
  assert.equal(createRestricted, window.document.activeElement);
  key(createRestricted, "Escape");
  assert.equal(q("#app-menu-1"), null);
  assert.equal(restricted, window.document.activeElement);
  key(restricted, "Escape");
  assert.equal(q("#app-menu"), null);
  assert.equal(create, window.document.activeElement);

  const profile = q("footer [data-a=account]");
  profile.click();
  const settings = q("#app-menu [data-a=settings]");
  settings.click();
  assert.equal(q("#modal").open, true);
  assert.equal(q("#app-menu"), null);
  q("#modal [data-a=return]").click();
  assert.equal(q("#modal").open, false);
  assert.equal(q("#app-menu [data-a=settings]"), settings);
  assert.equal(window.document.activeElement, settings);
  assert.equal(profile.getAttribute("aria-expanded"), "true");
});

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
  for (let i = 0; i < 100 && q('#results [aria-busy="true"]'); i++)
    await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(all("#results [data-a=task]").length, 1);
  assert.match(q("#results").textContent, /Café note/);
  assert.doesNotMatch(q("#results").textContent, /deleted|archived|hidden/);
  type("Page 125");
  assert.deepEqual(ids(), ["p125"]);
});

function palette(window, q) {
  // Controllable task queue makes cancellation and focus tests deterministic.
  const queue = [];
  Object.defineProperty(window, "scheduler", {
    value: { postTask: (fn) => queue.push(fn) },
  });
  window.fixture.search();
  const query = q("#query"),
    list = q("#aq-list");
  return {
    query,
    list,
    type(value) {
      query.value = value;
      query.dispatchEvent(new window.Event("input", { bubbles: true }));
    },
    finish() {
      while (queue.length) queue.shift()();
      if (list.isConnected)
        assert.equal(list.getAttribute("aria-busy"), "false");
    },
    key(name, isComposing = false) {
      query.dispatchEvent(
        new window.KeyboardEvent("keydown", {
          key: name,
          isComposing,
          bubbles: true,
          cancelable: true,
        }),
      );
    },
  };
}

test("Search keeps focus on the query and preserves keyboard selection as content matches arrive", (t) => {
  const { window, q, calls } = ui(t, [
    { id: "prefix", title: "Cafe plan" },
    { id: "exact", title: "Café" },
    { id: "inside", title: "Other cafe" },
    { id: "body", title: "Brief", html: "<p>Open café</p>" },
  ]);
  const { query, list, type, key, finish } = palette(window, q);
  type("cafe");
  assert.equal(query.getAttribute("role"), "combobox");
  assert.equal(query.getAttribute("aria-controls"), list.id);
  assert.equal(list.getAttribute("role"), "listbox");
  assert.equal(list.getAttribute("aria-busy"), "true");
  assert.deepEqual(
    [...list.children].map((x) => x.dataset.v),
    ["exact", "prefix", "inside"],
  );
  key("ArrowDown");
  key("ArrowDown");
  const selected = q('[aria-selected="true"]');
  assert.equal(selected.dataset.v, "prefix");
  assert.equal(window.document.activeElement, query);
  finish();
  assert.equal(list.children.length, 4);
  assert.equal(q('[aria-selected="true"]'), selected);
  assert.equal(query.getAttribute("aria-activedescendant"), selected.id);
  const clicks = [];
  list.addEventListener("click", (e) => {
    e.stopPropagation();
    clicks.push(e.target.dataset.v);
  });
  key("Enter", true);
  assert.deepEqual(clicks, []);
  key("Enter");
  key("ArrowUp");
  key("Enter");
  assert.deepEqual(clicks, ["prefix", "exact"]);
  type("no matches");
  finish();
  key("Enter");
  assert.equal(query.hasAttribute("aria-activedescendant"), false);
  assert.equal(q("#results p").hidden, false);
  assert.deepEqual(clicks, ["prefix", "exact"]);
  assert.deepEqual(calls, [["/api/inbox", { id: "sample", badge: true }]]);
});

test("Scope filters, records beyond the old cap and asynchronous queries honor the current projection", (t) => {
  const rows = Array.from({ length: 142 }, (_, i) => ({
    id: "r" + i,
    title: "Project " + i,
  }));
  rows.at(-1).attachments = [{ name: "invoice.pdf" }];
  rows.push({ id: "old", title: "Old project", atlasArchived: true });
  const doc = { id: "public", title: "Public project" };
  const { window, q, all, set } = ui(t, [
    doc,
    { id: "db", title: "Projects", db: { rows } },
  ]);
  window.AtlasI18n.use("es", false);
  const { query, list, type, key, finish } = palette(window, q);
  const filter = (kind) => q(`[data-kind="${kind}"]`).click();
  assert.equal(q('[data-kind="row"]').textContent, "Registros");
  type("invoice");
  type("Project");
  filter("page");
  finish();
  assert.equal(query.value, "Project");
  assert.equal(list.children.length, 1);
  assert.equal(list.firstElementChild.dataset.v, "public");
  filter("db");
  finish();
  assert.equal(list.children.length, 1);
  assert.equal(list.firstElementChild.dataset.v, "db");
  filter("row");
  finish();
  assert.match(q(".aq-foot").textContent, /Resultados · 142/);
  const first = list.firstElementChild;
  for (let i = 0; i < 25; i++) key("ArrowDown");
  assert.equal(q('[aria-selected="true"]').dataset.v, '["db","r24"]');
  assert.equal(list.firstElementChild, first);
  q("#results .al-more").click();
  assert.equal(q("#results .al-more").hidden, true);
  assert.equal(all("[role=option]").length, rows.length - 1);
  assert.equal(list.lastElementChild.dataset.v, '["db","r141"]');
  type("invoice");
  finish();
  assert.equal(list.children.length, 1);
  assert.equal(list.firstElementChild.dataset.v, '["db","r141"]');
  type("Project 14");
  filter("all");
  assert.equal(list.getAttribute("aria-busy"), "true");
  set([doc], doc.id, { role: "guest" });
  assert.equal(q("#modal").open, false);
  assert.equal(q("#results"), null);
  window.fixture.search();
  finish();
  assert.equal(q("#aq-list").children.length, 1);
  assert.equal(q("#aq-list").firstElementChild.dataset.v, "public");
  assert.doesNotMatch(q("#results").textContent, /Projects|Project 141/);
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
