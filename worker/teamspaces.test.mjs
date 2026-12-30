import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND") throw e;
}
const scenario = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );
function setup(t, role = "owner", selected, lang = "en") {
  const browser = new JSDOM('<dialog id="modal"></dialog>', {
    url: "https://atlas.test",
    runScripts: "outside-only",
  }).window;
  t.after(() => browser.close());
  for (const name of [
    "i18n",
    "i18n-teamspaces",
    "i18n-app",
    "i18n-collab",
    "i18n-sharing",
    "i18n-library",
    "i18n-picker",
    "i18n-discussion",
    "i18n-db",
    "teamspaces",
  ])
    browser.eval(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    );
  browser.AtlasI18n.use(lang);
  const pages = [
    { id: "hub", title: "Agency <img src=x>" },
    { id: "child", title: "Équipe design", parent: "hub" },
    {
      id: "db",
      title: "Schedule",
      parent: "child",
      db: {
        rows: [
          { id: "one" },
          { id: "two" },
          { id: "old", atlasArchived: true },
          { id: "deleted", deleted: true },
        ],
      },
    },
    { id: "extra", title: "Another", parent: "hub" },
    { id: "trash", title: "Deleted", deleted: true, parent: "hub" },
    { id: "blocked", title: "No access", parent: "hub" },
    { id: "private", title: "Outside this team", parent: "hub" },
    { id: "separate", title: "Other team" },
  ];
  const me = { user: { id: "me", name: "Jordan" } };
  const w = {
    role,
    members: [
      { id: "me", name: "Jordan Test" },
      { id: "person", name: "<svg onload='x'>" },
    ],
    roles: { blocked: "none" },
    teams: [
      {
        id: "alpha",
        visibility: "closed",
        name: "Design <script>",
        icon: "team",
        members: [
          { userId: "me", role: "manager" },
          { userId: "person", role: "member" },
        ],
      },
      { id: "open", visibility: "open", name: "Operations", members: [] },
      { id: "private", visibility: "private", name: "Private", members: [] },
    ],
    teamPages: {
      alpha: ["hub", "extra", "hub", "trash", "missing"],
      private: ["separate"],
    },
    restricted: ["hub", "private"],
  };
  const doc = browser.document;
  const q = (sel) => doc.querySelector(sel);
  const click = (sel) => {
    const el = q(sel);
    assert.ok(el, sel);
    el.click();
  };
  const count = (sel) => doc.querySelectorAll(sel).length;
  const search = (value) => {
    const input = q("[data-ts-search]");
    input.value = value;
    input.dispatchEvent(new browser.Event("input", { bubbles: true }));
  };
  const actions = [],
    opened = [];
  let resume;
  const ctx = {
    w,
    me,
    pages,
    tr: browser.AtlasI18n.t,
    ico: () => "<svg></svg>",
    esc: (s) =>
      String(s ?? "")
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;"),
    box: (title, html, pop, callback) => {
      q("#modal").innerHTML = html;
      resume = callback;
    },
    openPage: (id) => opened.push(id),
    action: (...args) => actions.push(args),
    canAdmin: () => ["admin", "owner"].includes(w.role),
    refresh: () => ({ w, pages, me }),
  };
  const original = JSON.stringify({ w, pages });
  browser.AtlasTeamspaces.open(ctx, selected);
  return {
    q,
    click,
    count,
    search,
    actions,
    opened,
    browser,
    w,
    pages,
    resume,
    original,
  };
}
scenario(
  "Teamspaces include inherited pages exactly once, respect separate grants and ignore inactive records",
  (t) => {
    const { q, click, count, search, actions, opened, w, pages, original } =
      setup(t);
    assert.equal(count("[data-ts-open]"), 3);
    click("[data-ts-create]");
    click("[data-ts-open=alpha]");
    assert.equal(count("script,img,[onload]"), 0);
    assert.equal(q(".ats-hub h2").textContent, "Design <script>");
    assert.match(q(".ats-stats").textContent, /4 pages/);
    assert.match(q(".ats-stats").textContent, /2 items/);
    assert.equal(count("[data-ts-page]"), 2);
    click("[data-ts-expand=hub]");
    click("[data-ts-expand=child]");
    assert.equal(count("[data-ts-page]"), 4);
    assert.equal(count("[data-ts-page=extra]"), 1);
    assert.equal(count("[data-ts-page=private]"), 0);
    assert.equal(count("[data-ts-page=blocked]"), 0);
    click("[data-ts-expand=hub]");
    search("equipe");
    assert.equal(count("[data-ts-page]"), 1);
    assert.equal(
      q("[data-ts-page=child] small").textContent,
      "Agency <img src=x>",
    );
    click("[data-ts-page=child]");
    click("[data-ts-tab=db]");
    assert.equal(count("[data-ts-page]"), 1);
    click("[data-ts-page=db]");
    click("[data-ts-new]");
    click("[data-ts-manage]");
    assert.deepEqual(opened, ["child", "db"]);
    assert.deepEqual(actions, [
      ["create-team"],
      ["restricted", "alpha"],
      ["teams", "alpha"],
    ]);
    assert.equal(JSON.stringify({ w, pages }), original);
  },
);
scenario(
  "Team managers can add pages with workspace edit rights only, and the standalone hub always leads back",
  (t) => {
    const { q, click, count, search, w, resume, actions } = setup(
      t,
      "editor",
      "alpha",
      "fr",
    );
    assert.ok(q("[data-ts-new]"));
    click("[data-ts-all]");
    assert.equal(count("[data-ts-open]"), 2);
    assert.equal(count("[data-ts-create]"), 0);
    click("[data-ts-tab=mine]");
    assert.equal(count("[data-ts-open]"), 1);
    click("[data-ts-open=alpha]");
    click("[data-ts-people]");
    assert.equal(count(".ats-member"), 2);
    search("Jordan");
    assert.equal(count(".ats-member"), 1);
    assert.match(q(".ats-list").textContent, /vous/);
    assert.equal(count("script,img,[onload]"), 0);
    w.role = "viewer";
    click("[data-ts-new]");
    assert.deepEqual(actions, []);
    assert.equal(count("[data-ts-new]"), 0);
    w.teams[0].visibility = "private";
    w.teams[0].members = [];
    resume();
    assert.equal(count("[data-ts-open=alpha]"), 0);
    assert.equal(count("[data-ts-page]"), 0);
    click("[data-ts-tab=all]");
    assert.equal(count("[data-ts-open]"), 1);
  },
);
scenario(
  "Guest team directory, keyboard search and translated controls stay limited to membership",
  (t) => {
    const { q, click, count, search, browser, opened, actions } = setup(
      t,
      "guest",
      "private",
      "es",
    );
    assert.equal(count("[data-ts-open]"), 1);
    click("[data-ts-open=alpha]");
    assert.equal(
      q("[data-ts-all]").textContent,
      "Todos los espacios de equipo",
    );
    assert.equal(count("[data-ts-new]"), 0);
    assert.equal(count("[data-ts-create]"), 0);
    search("Schedule");
    q("[data-ts-search]").dispatchEvent(
      new browser.KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    assert.deepEqual(opened, ["db"]);
    q("[data-ts-search]").dispatchEvent(
      new browser.KeyboardEvent("keydown", { key: "Escape", bubbles: true }),
    );
    assert.equal(q("[data-ts-search]").value, "");
    click("[data-ts-manage]");
    assert.deepEqual(actions, [["teams", "alpha"]]);
  },
);
scenario(
  "A member cannot open a stale page after a rights refresh and a missing team is harmless",
  (t) => {
    const { q, click, count, w, opened, resume } = setup(t, "editor", "alpha");
    w.teamPages.alpha = [];
    click("[data-ts-page=hub]");
    assert.deepEqual(opened, []);
    assert.equal(count("[data-ts-page]"), 0);
    assert.match(q(".ats-list").textContent, /No pages/);
    w.teams = [];
    resume();
    assert.equal(count("[data-ts-open]"), 0);
    assert.equal(q(".ats-hub h2"), null);
  },
);
