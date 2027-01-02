import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const scenario = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );

function setup(t, overrides = {}) {
  const w = new JSDOM('<main><div id="d"></div></main>', {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://atlas.test",
  }).window;
  t.after(() => w.close());
  const doc = w.document;
  const root = doc.querySelector("#d");
  w.HTMLElement.prototype.showPopover = function () {
    this.dataset.isOpen = "1";
  };
  w.HTMLElement.prototype.hidePopover = function () {
    delete this.dataset.isOpen;
    this.ontoggle?.();
  };
  const orig = w.Element.prototype.matches;
  w.Element.prototype.matches = function (text) {
    return text === ":popover-open"
      ? !!this.dataset.isOpen
      : orig.call(this, text);
  };
  w.matchMedia = () => ({ matches: false });
  w.structuredClone = structuredClone;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  const failures = [];
  w.addEventListener("error", (event) => failures.push(event.error));
  t.after(() => assert.deepEqual(failures, []));
  for (const f of [
    "i18n",
    "i18n-db",
    "i18n-views",
    "i18n-view-settings",
    "i18n-conditional-color",
    "i18n-query-rules",
    "i18n-table-controls",
    "i18n-calendar-view",
    "i18n-gallery-view",
    "i18n-record-templates",
    "i18n-picker",
    "i18n-csv-import",
    "i18n-library",
    "dropdown",
    "picker",
    "table-controls",
    "query-rules",
    "conditional-color",
    "i18n-automations",
    "automations",
    "views",
    "row-selection",
    "csv-import",
    "calendar-view",
    "gallery-view",
    "record-templates",
    "db",
  ])
    w.eval(readFileSync(new URL("./ui/" + f + ".js", import.meta.url), "utf8"));
  const db = {
    view: "table",
    properties: [{ id: "color", type: "text", name: "Color" }],
    rows: [
      {
        id: "r1",
        title: "One <test>",
        status: "À faire",
        color: "Blue",
        notesHTML: "<strong>Retained</strong>",
      },
      { id: "r2", title: "Two", status: "Terminé", color: "Red" },
    ],
    savedViews: [
      { id: "main", name: "All tasks", config: { view: "table" } },
      {
        id: "due & soon",
        name: "Deadlines",
        config: { view: "list", groupBy: "none" },
      },
    ],
  };
  const edits = [],
    opened = [],
    links = [],
    sources = [];
  w.showAtlasRecord = ({ row, full }) => {
    opened.push([row.id, full]);
  };
  w.navigator.clipboard = { writeText: async (url) => links.push(url) };
  const options = {
    owner: true,
    user: { id: "synthetic" },
    pageId: "db1",
    name: "Projects <one>",
    change: (source) => edits.push(structuredClone(source)),
    recordLink: () => "https://atlas.test/#page=db1&space=fake",
    openSource: (id) => sources.push(id),
    pages: [
      { id: "db1", title: "Projects <one>", db },
      { id: "db2", title: "Other DB", db: {} },
      { id: "db3", title: "Deleted", db: {}, deleted: true },
      { id: "doc", title: "Plain page" },
    ],
    ...overrides,
  };
  const init = (opts = {}) => w.renderDB(root, db, { ...options, ...opts });
  init();
  const q = (sel) => doc.querySelector(sel);
  const click = (sel) => {
    const node = q(sel);
    assert.ok(node, "Missing " + sel);
    node.click();
  };
  const input = (sel, text) => {
    const target = q(sel);
    target.value = text;
    target.dispatchEvent(new w.Event("input", { bubbles: true }));
    return target;
  };
  const enter = (sel) =>
    q(sel).dispatchEvent(
      new w.KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
      }),
    );
  return { w, db, init, edits, opened, links, sources, q, click, input, enter };
}

scenario(
  "View links override the last tab and rename accepts only a unique title",
  async (t) => {
    const { w, db, init, q, click, input, enter, edits, links } = setup(t, {
      viewId: "due & soon",
    });
    assert.equal(q("[data-switch] span").textContent, "Deadlines");
    click("[data-tools]");
    assert.equal(q(".ndb-settings-title strong").textContent, "View settings");
    assert.equal(q("[data-settings-name]").value, "Deadlines");
    input("[data-settings-name]", "all tasks");
    enter("[data-settings-name]");
    assert.equal(edits.length, 0);
    assert.match(q("[data-view-error]").textContent, /taken/);
    input("[data-settings-name]", "Sprint <img src=x>");
    enter("[data-settings-name]");
    assert.equal(edits.length, 1);
    assert.equal(db.savedViews[1].name, "Sprint <img src=x>");
    assert.equal(q("[data-switch] img"), null);
    click("[data-copy-view-link]");
    await Promise.resolve();
    assert.equal(
      links[0],
      "https://atlas.test/#page=db1&space=fake&view=due%20%26%20soon",
    );
    init({ viewId: "main" });
    assert.equal(q("[data-switch] span").textContent, "All tasks");
    w.navigator.clipboard = undefined;
    click("[data-tools]");
    click("[data-copy-view-link]");
    assert.equal(
      q(".ndb-link-copy input").value,
      "https://atlas.test/#page=db1&space=fake&view=main",
    );
    click("[data-menu-back]");
    assert.equal(q("[data-settings-name]").value, "All tasks");
  },
);

scenario(
  "Layout, visibility, source, templates, calendar and nested navigation stay in sync",
  (t) => {
    const { db, q, click, input, edits, opened, sources } = setup(t);
    click("[data-tools]");
    assert.equal(q("[data-columns] small").textContent, "5");
    click("[data-columns]");
    click("[data-column=color]");
    click("[data-menu-back]");
    assert.equal(q("[data-columns] small").textContent, "4");
    click("[data-view-layout-menu]");
    click("[data-view=board]");
    assert.equal(
      q(".ndb-settings-panel > [data-view-layout-menu] small").textContent,
      "Board",
    );
    click("[data-view-layout-menu]");
    click("[data-view=table]");
    click("[data-more-settings]");
    click("[data-full-record]");
    click("[data-wrap-all]");
    assert.equal(db.fullPageRecords, true);
    assert.equal(db.tableLayout.wrap.color, true);
    assert.ok(q("[data-import-csv]"));
    assert.ok(q("[data-export-csv]"));
    click("[data-view-templates]");
    assert.ok(q("[data-rt-blank]"));
    click("[data-menu-back]");
    click("[data-menu-back]");
    click("[data-source]");
    assert.equal(q(".ndb-source-name strong").textContent, "Projects <one>");
    click("[data-fields]");
    assert.ok(q("[data-field-add]"));
    click("[data-menu-back]");
    assert.ok(q(".ndb-source-name"));
    click("[data-menu-back]");
    click("[data-manage-sources]");
    assert.equal(q("[data-other-source=db3]"), null);
    assert.equal(q("[data-other-source=doc]"), null);
    input("[data-find-source]", "proj");
    assert.equal(q("[data-other-source=db2]").hidden, true);
    input("[data-find-source]", "other");
    click("[data-other-source=db2]");
    assert.deepEqual(sources, ["db2"]);
    const n = edits.length;
    click("[data-tools]");
    click("[data-view-calendar]");
    assert.ok(q("[data-ac-day]"));
    assert.equal(db.view, "table");
    assert.equal(edits.length, n);
    click("[data-tools]");
    click("[data-temporary]");
    assert.ok(q("table"));
    click("[data-settings-close]");
    click("[data-handle=r1]");
    click("[data-open=r1]");
    assert.deepEqual(opened, [["r1", true]]);
  },
);

scenario(
  "Archive is reversible, cross-view and keeps the original rich record",
  (t) => {
    const { db, q, click, input, opened } = setup(t);
    const original = structuredClone(db.rows);
    click("[data-handle=r1]");
    click("[data-archive-row]");
    assert.equal(db.rows[0].atlasArchived, true);
    assert.equal(q("[data-row=r1]"), null);
    click("[data-saved-tab]");
    assert.equal(q("[data-row=r1]"), null);
    click("[data-tools]");
    assert.equal(q("[data-view-archive] small").textContent, "1");
    click("[data-view-archive]");
    input("[data-find-archive]", "Two");
    assert.equal(q("[data-restore-row]"), null);
    input("[data-find-archive]", "one");
    click("[data-archived-open=r1]");
    assert.deepEqual(opened, [["r1", false]]);
    click("[data-tools]");
    click("[data-view-archive]");
    click("[data-restore-row=r1]");
    assert.ok(q("[data-row=r1]"));
    assert.deepEqual(db.rows, original);
  },
);

scenario(
  "Only an owner can unlock, the database remains editable in content mode",
  (t) => {
    const { db, init, q, click, edits } = setup(t);
    click("[data-tools]");
    click("[data-lock-source]");
    assert.equal(db.structureLocked, true);
    assert.ok(q("[data-add]"));
    assert.equal(q("[data-new-property]"), null);
    const locked = JSON.stringify(db);
    for (const options of [
      { owner: false },
      { owner: true, contentOnly: true },
      { readonly: true, owner: true },
    ]) {
      init(options);
      click("[data-tools]");
      assert.equal(q("[data-lock-source]"), null);
      assert.equal(q("[data-fields]"), null);
      assert.equal(q("[data-settings-name]").readOnly, true);
      click("[data-view-layout-menu]");
      click("[data-view=gallery]");
      click("[data-more-settings]");
      click("[data-full-record]");
      assert.equal(q("[data-import-csv]"), null);
      assert.equal(JSON.stringify(db), locked);
    }
    init();
    click("[data-tools]");
    click("[data-lock-source]");
    assert.equal(db.structureLocked, undefined);
    assert.equal(edits.length, 2);
    assert.ok(q("[data-new-property]"));
  },
);

scenario(
  "Mobile settings use the visual viewport and the active locale, including fallback navigation",
  (t) => {
    const { w, init, q, click } = setup(t);
    w.innerWidth = 375;
    w.innerHeight = 640;
    for (const [lang, heading] of [
      ["fr", "Paramètres de la vue"],
      ["es", "Ajustes de vista"],
      ["en", "View settings"],
    ]) {
      w.AtlasI18n.use(lang);
      init({ readonly: true, recordLink: null, openSource: null });
      q("[data-tools]").getBoundingClientRect = () => ({
        top: 120, bottom: 154, left: 238, right: 272,
      });
      click("[data-tools]");
      const panel = q(".ndb-settings-panel");
      assert.equal(panel.style.maxWidth, "359px");
      assert.equal(panel.style.top, "159px");
      assert.equal(panel.style.maxHeight, "473px");
      assert.equal(q(".ndb-settings-title strong").textContent, heading);
      assert.equal(q("[data-manage-sources]"), null);
      assert.equal(q("[data-copy-view-link]"), null);
      click("[data-conditional-color]");
      click("[data-menu-back]");
      click("[data-more-settings]");
      assert.equal(q("[data-export-csv]"), null);
      q("[data-menu-back]").dispatchEvent(
        new w.KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
      assert.equal(q(".ndb-settings-title strong").textContent, heading);
    }
  },
);
