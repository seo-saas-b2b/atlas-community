import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import "./ui/automations.js";

const rule = (key, value, target, next) => ({
  when: { key, value },
  set: { key: target, value: next },
});
const first = rule("status", "Closed", "priority", "Low");
const second = rule("priority", "Low", "approved", true);
function sample() {
  return {
    view: "table",
    properties: [
      { id: "approved", name: "Approved", type: "checkbox" },
      { id: "result", name: "Result", type: "text" },
    ],
    fieldOptions: {
      status: ["Open", "Closed"],
      priority: ["High", "Medium", "Low"],
    },
    rows: [
      {
        id: "a",
        title: "Test",
        notes: "Example text",
        status: "Open",
        priority: "High",
        result: "Original",
      },
      { id: "b", title: "Other", status: "Closed", priority: "High" },
    ],
  };
}
function create(rules, overrides = {}) {
  const db = { ...sample(), automations: rules };
  const ui = globalThis.AtlasAutomations.create({
    db,
    columns: () => [
      "status",
      "priority",
      "approved",
      "result",
      "id",
      "__proto__",
    ],
    fieldType: (key) =>
      ({
        status: "status",
        priority: "select",
        approved: "checkbox",
        result: "text",
      })[key],
    field: (key) => ({
      options: db.fieldOptions[key].map((name) => ({ name })),
    }),
    value: (row, key) => row[key],
    yes: Boolean,
    tr: (x) => x,
    draw() {},
    ...overrides,
  });
  return { db, ui, row: db.rows[0] };
}

test("edit transitions apply only to existing active rows, never by loading or chaining", () => {
  const { db, ui, row } = create([
    first,
    second,
    rule("status", "Closed", "priority", "Medium"),
  ]);
  assert.equal(ui.apply(), false);
  assert.equal(db.rows[1].priority, "High");
  db.rows.push({ ...db.rows[1], id: "c" });
  row.status = "Closed";
  assert.equal(ui.apply(), true);
  assert.equal(row.priority, "Low");
  assert.equal(db.rows[2].priority, "High");
  assert.equal(ui.apply(), false);
  assert.equal(row.approved, undefined);
  row.priority = "Medium";
  row.status = "Open";
  ui.apply();
  row.priority = "High";
  row.status = "Closed";
  ui.apply();
  assert.equal(row.priority, "High", "simultaneous user edits take precedence");
  row.atlasArchived = true;
  row.priority = "Low";
  assert.equal(ui.apply(), false);
  row.atlasArchived = false;
  assert.equal(ui.apply(), false);
});

test("permissions, disabled and invalid rules cannot alter content", () => {
  for (const opts of [
    { ro: true },
    { schemaLocked: true },
    { opts: { contentOnly: true } },
  ]) {
    const { row, ui } = create([first], opts);
    row.status = "Closed";
    assert.equal(ui.apply(), false);
    assert.equal(row.priority, "High");
    assert.doesNotThrow(() => ui.menu());
    assert.doesNotThrow(() => ui.autofill());
  }
  const { ui, row } = create([
    { ...first, disabled: true },
    null,
    rule("status", "Closed", "priority", "Missing"),
    rule("status", "Closed", "id", "Low"),
    rule("status", "Closed", "__proto__", "Low"),
    rule("status", "Closed", "status", "Open"),
  ]);
  assert.equal(ui.count(), 1);
  row.status = "Closed";
  assert.equal(ui.apply(), false);
  assert.equal(row.id, "a");
});

test("schema renames and deletion maintain triggers and actions without running rules", () => {
  const { db, ui, row } = create([first, second]);
  db.fieldOptions.priority[2] = "Later";
  ui.renameOption("priority", "Low", "Later");
  assert.equal(db.automations[0].set.value, "Later");
  assert.equal(db.automations[1].when.value, "Later");
  assert.equal(ui.apply(), false);
  row.status = "Closed";
  assert.equal(ui.apply(), true);
  assert.equal(row.priority, "Later");
  ui.removeField("approved");
  assert.equal(ui.count(), 1);
  ui.renameOption("status", "Closed", "");
  assert.equal(db.automations, undefined);
});

// Optional in-memory DOM, no browser sessions, live AI, accounts or network.
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const domTest = (title, fn) =>
  test(
    title,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );
function editor(t, options = {}) {
  const w = new JSDOM('<main id="db"></main>', {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://site.test",
  }).window;
  t.after(() => w.close());
  w.HTMLElement.prototype.showPopover = function () {
    this.dataset.isOpen = "1";
  };
  w.HTMLElement.prototype.hidePopover = function () {
    delete this.dataset.isOpen;
    this.ontoggle?.();
  };
  const matches = w.Element.prototype.matches;
  w.Element.prototype.matches = function (sel) {
    return sel === ":popover-open"
      ? !!this.dataset.isOpen
      : matches.call(this, sel);
  };
  w.matchMedia = () => ({ matches: false });
  w.structuredClone = structuredClone;
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.addEventListener("error", (e) => assert.fail(e.error));
  for (const f of [
    "i18n",
    "i18n-db",
    "i18n-picker",
    "i18n-table-controls",
    "i18n-formulas",
    "i18n-query-rules",
    "i18n-conditional-color",
    "i18n-automations",
    "i18n-view-settings",
    "i18n-row-selection",
    "i18n-editor",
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
    "conditional-color",
    "views",
    "row-selection",
    "csv-import",
    "calendar-view",
    "gallery-view",
    "record-templates",
    "automations",
    "db",
  ])
    w.eval(readFileSync(new URL("./ui/" + f + ".js", import.meta.url), "utf8"));
  w.AtlasI18n.use("en");
  const db = sample();
  const q = (selector) => {
    const node = w.document.querySelector(selector);
    assert.ok(node, "missing " + selector);
    return node;
  };
  let saves = 0;
  w.renderDB(q("#db"), db, {
    owner: true,
    change() {
      saves++;
    },
    ...options,
  });
  return {
    db,
    q,
    click: (...sels) => sels.forEach((s) => q(s).click()),
    saves: () => saves,
  };
}

domTest(
  "create and pause automation in settings, reevaluate color after inline checkbox edit",
  async (t) => {
    const { db, click, q, saves } = editor(t);
    click(
      "[data-tools]",
      "[data-automations]",
      "[data-au-add]",
      '[data-au-key="2"]',
      '[data-au-val="0"]',
      '[data-au-key="1"]',
      '[data-au-val="2"]',
      "[data-au-save]",
    );
    assert.equal(saves(), 1);
    assert.equal(db.automations[0].set.value, "Low");
    click(
      "[data-menu-back]",
      "[data-conditional-color]",
      "[data-criterion=priority]",
      '[data-filter-value="2"]',
      "[data-cc-color=blue]",
    );
    q(".ndb-pop").hidePopover();
    click("[data-row=a] [data-edit=approved]");
    await Promise.resolve();
    assert.equal(db.rows[0].priority, "Low");
    assert.equal(db.rows[1].priority, "High");
    assert.ok(q("[data-row=a]").classList.contains("ndb-tint-blue"));
    click(
      "[data-tools]",
      "[data-automations]",
      "[data-au-edit]",
      "[data-au-toggle]",
      "[data-au-save]",
    );
    assert.equal(db.automations[0].disabled, true);
    q(".ndb-pop").hidePopover();
    click("[data-row=b] [data-edit=approved]");
    assert.equal(db.rows[1].priority, "High");
  },
);

domTest(
  "autofill sends selected text only on Generate, previews, then applies edited text",
  async (t) => {
    const calls = [];
    const { db, click, q, saves } = editor(t, {
      autofill: async (...args) => {
        calls.push(args);
        return "Draft </textarea><script>1</script>";
      },
    });
    click(
      "[data-tools]",
      "[data-ai-autofill]",
      "[data-ai-row]",
      "[data-ai-key]",
    );
    assert.equal(calls.length, 0);
    q("[data-ai-prompt]").value = "Summarize";
    assert.equal(q("[data-ai-excerpt]").value, "Test\n\nExample text");
    q("[data-ai-excerpt]").value = "Example text";
    click("[data-ai-generate]");
    await new Promise((resolve) => setImmediate(resolve));
    assert.deepEqual(calls, [["Example text", "Summarize"]]);
    assert.equal(db.rows[0].result, "Original");
    assert.equal(q(".ndb-pop").querySelector("script"), null);
    q("[data-ai-result]").value = "Edited";
    click("[data-ai-apply]");
    assert.equal(db.rows[0].result, "Edited");
    assert.equal(db.rows[1].result, undefined);
    assert.equal(saves(), 1);
  },
);

domTest(
  "a delayed model answer cannot overwrite an intervening edit",
  async (t) => {
    const { db, click, q, saves } = editor(t, {
      autofill: async () => "Draft",
    });
    click(
      "[data-tools]",
      "[data-ai-autofill]",
      "[data-ai-row]",
      "[data-ai-key]",
      "[data-ai-generate]",
    );
    db.rows[0].result = "Intervening edit";
    await new Promise((resolve) => setImmediate(resolve));
    assert.match(q(".ndb-pop").textContent, /record changed/);
    assert.equal(db.rows[0].result, "Intervening edit");
    assert.equal(saves(), 0);
  },
);
