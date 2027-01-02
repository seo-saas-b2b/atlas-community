import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Run with jsdom available on NODE_PATH. Keep the editor dependency-free.
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const tableTest = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );

function setup(t) {
  const w = new JSDOM('<main><div id="d"></div></main>', {
      runScripts: "outside-only",
      pretendToBeVisual: true,
      url: "https://site.test",
    }).window,
    doc = w.document;
  w.HTMLElement.prototype.showPopover = function () {
    this.dataset.isOpen = "true";
  };
  w.HTMLElement.prototype.hidePopover = function () {
    delete this.dataset.isOpen;
    this.ontoggle?.();
  };
  const orig = w.Element.prototype.matches;
  w.Element.prototype.matches = function (text) {
    if (text === ":popover-open") return !!this.dataset.isOpen;
    return orig.call(this, text);
  };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.matchMedia = () => ({ matches: false });
  w.structuredClone = structuredClone;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  t.after(() => w.close());
  w.addEventListener("error", (event) => assert.fail(event.error));
  for (const f of [
    "i18n",
    "i18n-db",
    "i18n-table-controls",
    "i18n-formulas",
    "formulas",
    "formula-editor",
    "cell-tools",
    "clean",
    "row-content",
    "editor",
    "dropdown",
    "picker",
    "record",
    "table-controls",
    "query-rules",
    "views",
    "row-selection",
    "csv-import",
    "calendar-view",
    "gallery-view",
    "record-templates",
    "db",
  ])
    w.eval(readFileSync(new URL("./ui/" + f + ".js", import.meta.url), "utf8"));
  w.AtlasI18n.use("fr");
  const db = {
    view: "table",
    properties: [
      {
        id: "p1",
        name: "Tags",
        type: "multi_select",
        options: [
          { name: "Cat", color: "purple" },
          { name: "Dog", color: "red" },
        ],
      },
      { id: "p2", name: "Approuvé", type: "checkbox" },
      {
        id: "p3",
        name: "Phase",
        type: "select",
        options: [
          { name: "Draft", color: "orange" },
          { name: "Live", color: "green" },
        ],
      },
      { id: "p4", name: "Réunion", type: "datetime" },
      { id: "p5", name: "Due", type: "date" },
    ],
    rows: [
      {
        id: "r1",
        title: "A",
        assignee: "Anne",
        status: "Quick test",
        priority: "Moyenne",
        p1: ["Cat"],
        p3: "Draft",
        notes: "## Hello",
      },
      {
        id: "r2",
        title: "B",
        assignee: "Chris",
        status: "Terminé",
        p1: ["Dog"],
        p2: true,
        p3: "Live",
      },
    ],
    fieldOptions: {
      status: [
        { name: "Quick test", color: "blue" },
        { name: "Terminé", color: "green" },
      ],
    },
    fieldAliases: { due: "p5" },
  };
  let edits = 0;
  const root = doc.querySelector("#d"),
    init = (ro) =>
      w.renderDB(root, db, {
        change() {
          edits++;
        },
        cellComment(row, key, name) {
          w.comment = [row.id, key, name];
        },
        members: [{ name: "Anne" }, { name: "Chris" }],
        readonly: ro,
        user: { id: "me" },
        pageId: "abc",
      });
  const q = (selector) => {
      const el = doc.querySelector(selector);
      assert.ok(el, "missing " + selector);

      return el;
    },
    click = (sel) => q(sel).click(),
    input = (selector, val) => {
      const el = q(selector);
      el.value = val;
      el.dispatchEvent(new w.Event("input", { bubbles: true }));
    };
  const eq = (a, b) => {
    assert.equal(JSON.stringify(a), JSON.stringify(b));
  };
  const count = (s) => doc.querySelectorAll(s).length;
  const [r1, r2] = db.rows;

  init(false);
  return {
    w,
    db,
    doc,
    init,
    q,
    click,
    input,
    count,
    eq,
    r1,
    r2,
    totalEdits: () => edits,
  };
}
tableTest(
  "Saved views isolate filters and temporary settings, preserving rows on removal",
  (t) => {
    const { w, db, init, q, click, input, count, eq, r1, r2, totalEdits } =
      setup(t);
    click("[data-switch]");
    click("[data-new-view]");
    click("[data-view-layout=board]");
    input("[data-view-input]", "Backlog");
    click("[data-confirm-view]");
    eq(db.savedViews.length, 2);
    eq(count(".ndb-board"), 1);
    click("[data-tools]");
    click("[data-card-groups]");
    click("[data-card-group=p3]");
    eq(db.savedViews[1].config.groupBy, "p3");
    eq(db.view, "table");
    eq(count("[data-drop=Live] [data-row=r2]"), 1);
    click("[data-fold-key=Live]");
    eq(count("[data-drop=Live] [data-row=r2]"), 0);
    click("[data-fold-key=Live]");
    eq(count("[data-drop=Live] [data-row=r2]"), 1);
    click("[data-filters]");
    click("[data-criterion=p3]");
    click('[data-filter-value="0"]');
    eq(count("[data-row=r2]"), 0);
    eq(db.savedViews[1].config.query.filters.length, 1);
    eq(db.query, undefined);
    init(false);
    eq(count(".ndb-board"), 1);
    eq(count("[data-row=r2]"), 0);
    click("[data-saved-tab=main]");
    eq(count("table"), 1);
    eq(count("[data-row=r2]"), 1);
    click("[data-switch]");
    click("[data-copy-view]");
    input("[data-view-input]", "Backlog");
    click("[data-confirm-view]");
    eq(db.savedViews.length, 2);
    input("[data-view-input]", "Draft");
    click("[data-confirm-view]");
    eq(db.savedViews.length, 3);
    click("[data-switch]");
    click("[data-name-view]");
    input("[data-view-input]", "WIP");
    click("[data-confirm-view]");
    eq(db.savedViews[2].name, "WIP");
    const frozen = JSON.stringify(db),
      savedEdits = totalEdits();
    click("[data-tools]");
    click("[data-temporary]");
    click("[data-filters]");
    click("[data-criterion=p3]");
    click('[data-filter-value="1"]');
    eq(count("[data-row=r1]"), 0);
    eq(count("[data-row=r2]"), 1);
    click("[data-switch]");
    click("[data-view=board]");
    click("[data-tools]");
    click("[data-preview]");
    click("[data-card-groups]");
    click("[data-card-group=p3]");
    eq(JSON.stringify(db), frozen);
    eq(totalEdits(), savedEdits);
    click("[data-temporary]");
    eq(count("table"), 1);
    eq(count("[data-row=r1]"), 1);
    click("[data-switch]");
    click("[data-remove-view]");
    click("[data-delete-view]");
    eq(db.rows.length, 2);
    eq(db.savedViews.length, 2);
    init(true);
    const before = JSON.stringify(db);
    click("[data-switch]");
    eq(count("[data-new-view]"), 0);
    click("[data-view=list]");
    click("[data-tools]");
    eq(count("[data-temporary]"), 0);
    click("[data-card-groups]");
    click("[data-card-group=p2]");
    eq(JSON.stringify(db), before);
  },
);
tableTest(
  "A grouped table paginates without duplicates, preserves totals and scopes batch edits to expanded rows",
  (t) => {
    const { w, db, init, q, click, count, eq, r1, r2 } = setup(t);

    for (let i = 3; i <= 120; i++)
      db.rows.push({
        ...structuredClone(i % 2 ? r1 : r2),
        id: "r" + i,
        title: "Row " + i,
      });
    init(false);
    const c = (s) => click("[data-" + s + "]");
    const fold = (group) => c("fold-key=" + group);
    c("tools");
    c("card-groups");
    c("card-group=p3");
    eq(db.tableGroup, "p3");
    eq(count(".tc-section"), 1);
    eq(count("tbody [data-row]"), 44);
    click(".ndb-load-next");
    eq(count(".tc-section"), 2);
    eq(count("tbody [data-row]"), 88);
    click(".ndb-load-next");
    eq(count("tbody [data-row]"), 120);
    eq(count("tr[data-row][data-drop=Live]"), 60);
    eq(count("tr[data-row][data-drop=Draft]"), 60);
    c("tc-menu=title");
    c("tc-action=calc");
    c("tc-operation=count");
    eq(q("[data-tc-calc=title] b").textContent, "120");
    fold("Draft");
    eq(count("tr[data-row][data-drop=Draft]"), 0);
    eq(q("[data-tc-calc=title] b").textContent, "120");
    eq(count("[data-row]"), 60);
    c("ars-row=r2");
    c("ars-all");
    eq(count("[data-ars-row][aria-checked=true]"), 60);
    c("ars-clear");
    fold("Draft");
    eq(count("tr[data-row]"), 120);
    const ev = new w.Event("drop", { bubbles: true, cancelable: true });
    ev.dataTransfer = { getData: () => r1.id };
    q("[data-row=r2] .ndb-title").dispatchEvent(ev);
    eq(r1.p3, "Live");
    eq(count("tr[data-row][data-drop=Live]"), 61);
    c("tools");
    c("card-groups");
    c("card-group=p2");
    click(".ndb-load-next");
    click(".ndb-load-next");
    eq(count(".tc-section"), 2);
    eq(count("[data-drop=true][data-row]"), 60);
    c("tools");
    c("card-groups");
    c('card-group=""');
    eq(count(".tc-section"), 0);
    eq(db.tableGroup, undefined);
    init(true);
    let original = JSON.stringify(db);
    c("tools");
    c("card-groups");
    c("card-group=p3");
    eq(count(".tc-section"), 1);
    eq(count("[data-group-add]"), 0);
    eq(JSON.stringify(db), original);
  },
);
tableTest(
  "Table keyboard navigation, edit, tab, cancel and bulk property visibility",
  (t) => {
    const { w, db, doc, init, q, click, input, count, eq, r1, r2 } = setup(t);

    const c = (k) => click("[data-" + k + "]");
    c("tools");
    c("columns");
    c("visibility=none");
    eq(count("th[data-tc]"), 1);
    c("visibility=all");
    eq(db.hiddenColumns, []);
    eq(count("th[data-tc]"), 9);
    const key = (name, init = {}) =>
      doc.activeElement.dispatchEvent(
        new w.KeyboardEvent("keydown", {
          key: name,
          bubbles: true,
          cancelable: true,
          ...init,
        }),
      );
    const pos = () => [
      doc.activeElement.closest("[data-row]")?.dataset.row,
      doc.activeElement.dataset.edit || "title",
    ];
    q("[data-row=r1] .ndb-title").focus();
    key("ArrowRight");
    eq(pos(), ["r1", "status"]);
    key("ArrowDown");
    eq(pos(), ["r2", "status"]);
    key("End");
    eq(pos(), ["r2", "p4"]);
    key("Home");
    eq(pos(), ["r2", "title"]);
    key("F2");
    input(".ndb-inline", "Beta");
    key("Tab");
    eq(r2.title, "Beta");
    eq(pos(), ["r2", "status"]);
    eq(q("[data-row=r2] .ars-select").title.includes("Beta"), true);
    key("ArrowLeft");
    key("F2");
    input(".ndb-inline", "Cancel");
    key("Escape");
    eq(r2.title, "Beta");
  },
);

tableTest(
  "Saving from the rich sheet and using a default template on a calendar date keeps the original row intact",
  (t) => {
    const { db, q, input, click, count, eq, r1, init } = setup(t);
    r1.notesHTML = "<h2>Tasks</h2><p><strong>Agenda</strong></p>";
    r1.notes = "Tasks\nAgenda";
    r1.comments = [{ id: "A", text: "private" }];
    const original = JSON.stringify(r1);
    click("[data-row=r1] .ndb-title");
    click("[data-rc=more]");
    click("[data-rc=template]");
    input("[data-rt-name]", "Sprint");
    click("[data-rt-save]");
    eq(db.templates.length, 1);
    eq(db.templates[0].name, "Sprint");
    eq(db.templates[0].values.comments, undefined);
    click("[data-rc=close]");
    click("[data-record-templates]");
    click('[data-rt-item="' + db.templates[0].id + '"]');
    click("[data-rt-default]");
    eq(db.defaultTemplate, db.templates[0].id);
    click("[data-switch]");
    click("[data-view=calendar]");
    click("[data-tools]");
    click("[data-calendar-settings]");
    click("[data-ac-field=p4]");
    const date = q("[data-ac-day][aria-pressed=true]").dataset.acDay;
    click('[data-ac-new="' + date + '"]');
    eq(q(".rc-title").value, "");
    eq(db.rows.length, 2);
    input(".rc-title", "Sprint 2");
    click("[data-rc=close]");
    eq(db.rows.length, 3);
    eq(db.rows[0].p4, date);
    assert.match(db.rows[0].notesHTML, /Agenda/);
    eq(db.rows[0].comments, undefined);
    eq(JSON.stringify(r1), original);
    click("[data-switch]");
    click("[data-view=gallery]");
    eq(count(".ndb-gallery-card"), 3);
    init(true);
    eq(count("[data-record-templates]"), 0);
  },
);

tableTest(
  "Creating on an unscheduled list leaves dates blank; date-specific drafts preserve the template clock and length",
  (t) => {
    const { db, init, q, click, input, eq } = setup(t);
    db.templates = [
      {
        id: "plan",
        name: "Plan",
        values: { due: "2026-04-04T10:00/2026-04-04T13:00" },
        types: { due: "date" },
      },
    ];
    db.defaultTemplate = "plan";
    db.view = "calendar";
    init(false);
    click("[data-ac-inbox]");
    click(".ndb-toolbar [data-new-record]");
    input(".rc-title", "Undated");
    click("[data-rc=close]");
    eq(db.rows[0].due, "");
    click("[data-ac-inbox]");
    const date = q("[data-ac-day][aria-pressed=true]").dataset.acDay;
    click(".ndb-toolbar [data-new-record]");
    input(".rc-title", "Sprint");
    click("[data-rc=close]");
    eq(db.rows[0].due, date + "T10:00/" + date + "T13:00");
  },
);
tableTest(
  "Column menu inserts and duplicates next to the selected property and preserves formula references",
  (t) => {
    const { w, db, doc, q, click, input, count, eq, r1, r2 } = setup(t);
    const headers = () =>
      Array.from(doc.querySelectorAll("th[data-tc]"), (h) => h.dataset.tc);
    const c = (s) => click("[data-" + s + "]");
    c("tc-menu=p3");
    c("tc-action=left");
    input("[data-name]", "Answer");
    c("type-menu");
    c("kind=formula");
    input("[data-formula-host] textarea", "1+");
    c("apply");
    assert.ok(q("[data-prop-error]").textContent);
    input("[data-formula-host] textarea", 'length(prop("Phase"))+1');
    c("apply");
    const f = db.properties.at(-1),
      result = () =>
        q('[data-row=r1] [data-result="' + f.id + '"]').textContent.trim();
    eq(f.name, "Answer");
    eq(f.type, "formula");
    eq(headers()[headers().indexOf("p3") - 1], f.id);
    eq(result(), "6");
    eq(count('[data-edit="' + f.id + '"]'), 0);
    c("tc-menu=p3");
    input("[data-tc-name]", "Step");
    c("tc-action=rename");
    eq(db.properties[2].name, "Step");
    assert.match(f.formula, /Step/);
    eq(result(), "6");
    c("tc-menu=p1");
    c("tc-action=duplicate");
    const id = db.properties.at(-1).id;
    eq(headers()[headers().indexOf("p1") + 1], id);
    eq(r1[id], ["Cat"]);
    assert.notEqual(r1[id], r1.p1);
    eq(r2[id], ["Dog"]);
    c("tc-menu=p3");
    c("tc-action=types");
    click(".ndb-pop [data-kind=text]");
    c("apply");
    eq(db.properties[2].type, "text");
    eq(r1.p3, "Draft");
    c("tc-menu=p3");
    c("tc-action=delete");
    eq(count("[data-confirm-removal]"), 1);
    eq(r1.p3, "Draft");
  },
);
tableTest(
  "Table cell ranges, row and column selections persist styles, and read-only views retain copy access only",
  (t) => {
    const { w, db, doc, init, q, click, count, eq, r1, r2, totalEdits } =
      setup(t);
    const mouse = (sel, props) =>
      q(sel).dispatchEvent(
        new w.MouseEvent("click", {
          bubbles: true,
          cancelable: true,
          ...props,
        }),
      );
    const action = (k) => click(".ct-actions [data-ct=" + k + "]");
    mouse("[data-row=r1] [data-edit=p1]", { ctrlKey: true });
    mouse("[data-row=r2] [data-edit=p2]", { shiftKey: true });
    eq(count("td.ct-mark"), 4);
    action("bold");
    eq(totalEdits(), 1);
    eq(r1.cellStyles.p1.bold, true);
    eq(r2.cellStyles.p2.bold, true);
    action("paint");
    click("[data-tone=color]");
    click("[data-ct-color=red]");
    eq(r1.cellStyles.p2.color, "red");
    eq(count(".ct-font-red"), 4);
    action("paint");
    click("[data-tone=background]");
    click("[data-ct-color=green]");
    eq(r2.cellStyles.p2.background, "green");
    eq(count(".ct-bg-green"), 4);
    action("clear");
    eq(count("td.ct-mark"), 0);
    click("[data-ars-row=r1]");
    click("[data-ars-format]");
    eq(count("td.ct-mark"), 9);
    action("erase");
    eq(r1.cellStyles, undefined);
    eq(r2.cellStyles.p2.bold, true);
    action("clear");
    mouse("[data-tc-menu=p1]", { ctrlKey: true });
    mouse("[data-tc-menu=p2]", { shiftKey: true });
    eq(count("th.ct-whole"), 2);
    eq(count("td.ct-mark"), 4);
    const ids = () =>
      Array.from(doc.querySelectorAll("th[data-tc]"), (h) => h.dataset.tc);
    const start = ids().indexOf("p1");
    action("right");
    eq(ids().slice(start, start + 3), ["p3", "p1", "p2"]);
    init(true);
    const before = JSON.stringify(db);
    mouse("[data-row=r2] .ndb-cell", { ctrlKey: true });
    eq(count(".ct-actions [data-ct=bold]"), 0);
    eq(count(".ct-actions [data-ct=copy]"), 1);
    click("[data-tc-menu=p3]");
    eq(count("[data-tc-action=delete]"), 0);
    eq(count("[data-tc-action=types]"), 0);
    eq(JSON.stringify(db), before);
  },
);
tableTest(
  "Hover opens a cell discussion and dragging swaps compatible values without erasing the other record",
  async (t) => {
    const { w, q, click, count, eq, r1, r2, totalEdits } = setup(t);
    const td = (id, key) =>
      q("[data-row=" + id + "] [data-edit=" + key + "]").closest("td");
    const fire = (el, event, x = 0) =>
      el.dispatchEvent(
        new w.MouseEvent(event, {
          clientX: x,
          bubbles: true,
          cancelable: true,
        }),
      );
    fire(td("r1", "p1"), "pointerover");
    click("[data-ct=thread]");
    await Promise.resolve();
    eq(w.comment, ["r1", "p1", "Tags"]);
    fire(q("[data-ct=move]"), "pointerdown");
    fire(td("r2", "p1"), "pointermove", 45);
    fire(td("r2", "p1"), "pointerup", 45);
    eq(r1.p1, ["Dog"]);
    eq(r2.p1, ["Cat"]);
    eq(totalEdits(), 1);
    fire(td("r1", "p1"), "pointerover");
    fire(q("[data-ct=move]"), "pointerdown");
    fire(td("r2", "p2"), "pointermove", 45);
    fire(td("r2", "p2"), "pointerup", 45);
    eq(r1.p1, ["Dog"]);
    eq(r2.p2, true);
    eq(totalEdits(), 1);
  },
);
tableTest(
  "Converting a nonempty field to a formula requires confirmation, recalculates and omits the result from bulk writes",
  (t) => {
    const { w, db, doc, init, q, click, input, count, eq, r1, r2, totalEdits } =
      setup(t);
    const c = (s) => click("[data-" + s + "]");
    c("tc-menu=p3");
    c("tc-action=types");
    click(".ndb-pop [data-kind=formula]");
    input("[data-formula-host] textarea", 'length(prop("title"))');
    c("apply");
    eq(totalEdits(), 0);
    eq(r1.p3, "Draft");
    eq(r2.p3, "Live");
    c("menu-back");
    eq(q("[data-formula-host] textarea").value, 'length(prop("title"))');
    c("apply");
    c("confirm-formula");
    eq(totalEdits(), 1);
    eq(r1.p3, undefined);
    const result = () => q("[data-row=r1] [data-result=p3]").textContent.trim();
    eq(result(), "1");
    const title = q("[data-row=r1] .ndb-title");
    title.focus();
    title.dispatchEvent(
      new w.KeyboardEvent("keydown", { key: "F2", bubbles: true }),
    );
    input("input.ndb-inline", "Hello");
    q("input.ndb-inline").blur();
    eq(result(), "5");
    c("ars-row=r1");
    c("ars-edit");
    eq(count("[data-ars-key=p3]"), 0);
  },
);
tableTest(
  "Cell context menu supports two-tap swaps and header selections on touch devices",
  (t) => {
    const { w, db, q, click, count, eq, r1, r2 } = setup(t);
    w.matchMedia = (query) => ({ matches: query.includes("coarse") });
    q("[data-row=r1] [data-edit=p3]").dispatchEvent(
      new w.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    click("[data-cell-action=exchange]");
    eq(count(".ct-moving"), 1);
    click("[data-row=r2] [data-edit=p3]");
    eq(r1.p3, "Live");
    eq(r2.p3, "Draft");
    click("[data-tc-menu=p1]");
    click("[data-tc-action=select]");
    click("[data-tc-menu=p2]");
    eq(count("th.ct-whole"), 2);
    click("[data-ct=clear]");
    click("[data-tc-menu=priority]");
    click("[data-tc-action=freeze]");
    eq(count("th.tc-pin"), 2);
    eq(count("tbody td.tc-pin"), 4);
    click("[data-tc-menu=priority]");
    click("[data-tc-action=freeze]");
    eq(count(".tc-pin"), 0);
  },
);
tableTest(
  "Rows move as a group while Shift + Arrow selects a rectangle for one formatting operation",
  (t) => {
    const { w, db, doc, init, q, click, eq, count, r1, r2, totalEdits } =
      setup(t);
    db.rows.push({ ...structuredClone(r2), id: "r3", title: "C" });
    init(false);
    click("[data-ars-row=r2]");
    click("[data-ars-row=r3]");
    const ev = new w.Event("drop", { bubbles: true, cancelable: true });
    ev.dataTransfer = { getData: () => r2.id };
    q("[data-row=r1] .ndb-title").dispatchEvent(ev);
    eq(
      db.rows.map((r) => r.id),
      ["r2", "r3", "r1"],
    );
    q("[data-row=r2] [data-edit=p1]").focus();
    const key = (k, options = {}) =>
      doc.activeElement.dispatchEvent(
        new w.KeyboardEvent("keydown", {
          key: k,
          bubbles: true,
          cancelable: true,
          ...options,
        }),
      );
    key("ArrowRight", { shiftKey: true });
    key("ArrowDown", { shiftKey: true });
    eq(count(".ct-mark"), 4);
    key("i", { ctrlKey: true });
    eq(totalEdits(), 2);
    eq(count(".ct-font-italic"), 4);
    eq(r1.cellStyles, undefined);
    key("Escape");
    eq(count(".ct-mark"), 0);
  },
);
function pasteText(w, target, text) {
  const event = new w.Event("paste", { bubbles: true, cancelable: true });
  event.clipboardData = {
    getData: (kind) => (kind === "text/plain" ? text : ""),
  };
  target.dispatchEvent(event);
  return event.defaultPrevented;
}

tableTest(
  "Paste validates a TSV matrix atomically including options, dates and booleans",
  (t) => {
    const { w, q, eq, r1, r2, totalEdits } = setup(t);
    const target = () => q("[data-row=r1] [data-edit=p1]");
    const before = JSON.stringify([r1, r2]);
    for (const bad of [
      "Cat\toui\nDog\tbad",
      "Cat\toui\nUnknown\tnon",
      "Cat\toui\nDog",
      "Cat\toui\nDog\toui\nCat\toui",
      "Dog\tno\tDraft\t2026-02-31",
    ]) {
      pasteText(w, target(), bad);
      eq(JSON.stringify([r1, r2]), before);
      eq(totalEdits(), 0);
    }
    eq(
      pasteText(
        w,
        target(),
        "Dog, Cat\toui\tLive\t2026-03-16T14:00\r\nCat\tfalse\tDraft\t2026-03-17T15:00\r\n",
      ),
      true,
    );
    eq(totalEdits(), 1);
    eq(
      [r1.p1, r1.p2, r1.p3, r1.p4],
      [["Dog", "Cat"], true, "Live", "2026-03-16T14:00"],
    );
    eq(
      [r2.p1, r2.p2, r2.p3, r2.p4],
      [["Cat"], false, "Draft", "2026-03-17T15:00"],
    );
  },
);

tableTest(
  "Paste skips filtered-out records and empty sources, blocks formula and read-only writes",
  (t) => {
    const { w, q, eq, r1, r2, db, init, count, totalEdits } = setup(t);
    db.properties.push(
      { id: "amt", name: "Amount", type: "number" },
      { id: "calc", name: "Double", type: "formula", formula: "[Amount]*2" },
    );
    const hidden = { id: "hide", title: "Outside", amt: 7 };
    db.query = { filters: [{ key: "title", op: "neq", value: "Outside" }] };
    db.rows.splice(1, 0, hidden, {
      id: "deleted",
      title: "Gone",
      deleted: true,
    });
    init(false);
    eq(count("[data-row=hide]"), 0);
    const start = () => q("[data-row=r1] [data-edit=amt]");
    pasteText(w, start(), "1\t99");
    eq(totalEdits(), 0);
    pasteText(w, start(), "3,5\n-4");
    eq([r1.amt, r2.amt, hidden.amt], [3.5, -4, 7]);
    eq(q("[data-row=r1] [data-result=calc]").textContent.trim(), "7");
    pasteText(w, start(), "\n17");
    eq([r1.amt, r2.amt, hidden.amt], [3.5, 17, 7]);
    init(true);
    const before = JSON.stringify(db);
    const title = q("[data-row=r1] .ndb-title");
    title.dispatchEvent(
      new w.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    eq(count("[data-cell-action=paste]"), 0);
    eq(count("[data-ct=paste]"), 0);
    eq(pasteText(w, title, "Injected"), false);
    eq(JSON.stringify(db), before);
    eq(totalEdits(), 2);
  },
);

tableTest(
  "Context Paste waits for an explicit clipboard read and cancels if selection changes",
  async (t) => {
    const { w, q, eq, click, r1, r2, totalEdits } = setup(t);
    let deliver;
    w.navigator.clipboard = {
      readText: () => new Promise((resolve) => (deliver = resolve)),
    };
    const open = (id) =>
      q("[data-row=" + id + "] [data-edit=p3]").dispatchEvent(
        new w.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
      );
    open("r1");
    eq(deliver, undefined);
    click("[data-cell-action=paste]");
    open("r2");
    deliver("Draft");
    await new Promise(setImmediate);
    eq(totalEdits(), 0);
    click("[data-cell-action=paste]");
    deliver("Draft");
    await new Promise(setImmediate);
    eq(totalEdits(), 1);
    eq([r1.p3, r2.p3], ["Draft", "Draft"]);
  },
);

tableTest(
  "Keyboard paste fills an explicit range and leaves text editors’ native paste intact",
  (t) => {
    const { w, q, eq, r1, r2, totalEdits } = setup(t);
    const target = (id) => q("[data-row=" + id + "] [data-edit=p3]");
    target("r1").dispatchEvent(
      new w.MouseEvent("click", { ctrlKey: true, bubbles: true }),
    );
    target("r2").dispatchEvent(
      new w.MouseEvent("click", { shiftKey: true, bubbles: true }),
    );
    pasteText(w, target("r2"), "Live");
    eq([r1.p3, r2.p3], ["Live", "Live"]);
    eq(totalEdits(), 1);
    const title = q("[data-row=r1] .ndb-title");
    title.focus();
    title.dispatchEvent(
      new w.KeyboardEvent("keydown", { key: "F2", bubbles: true }),
    );
    eq(pasteText(w, q("input.ndb-inline"), "New text"), false);
    eq(totalEdits(), 1);
  },
);
tableTest(
  "Paste with clipboard access disabled supports manual mobile input",
  async (t) => {
    const { w, q, eq, click, r1, totalEdits } = setup(t);
    q("[data-row=r1] [data-edit=p3]").dispatchEvent(
      new w.MouseEvent("contextmenu", { bubbles: true, cancelable: true }),
    );
    click("[data-cell-action=paste]");
    await new Promise(setImmediate);
    const field = q(".ct-paste textarea");
    eq(pasteText(w, field, "Live"), false);
    eq(totalEdits(), 0);
    field.value = "Live";
    click('.ct-paste button[type="submit"]');
    eq(r1.p3, "Live");
    eq(totalEdits(), 1);
  },
);
