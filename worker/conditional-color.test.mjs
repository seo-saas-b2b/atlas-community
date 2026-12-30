// Synthetic records only. Uses the real query editor and view serialization.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const types = {
  status: "status",
  tags: "multi_select",
  score: "number",
  due: "datetime",
  done: "checkbox",
};
const status = { key: "status", op: "eq", value: "Open", color: "red" };
const score = {
  key: "score",
  op: "between",
  value: 0,
  value2: 2,
  color: "blue",
};
const esc = (x) => String(x).replaceAll("<", "&lt;").replaceAll(">", "&gt;");
function setup(language = "en", overrides = {}) {
  const env = {
    window: {},
    document: { documentElement: {} },
    structuredClone,
  };
  for (const file of [
    "i18n",
    "i18n-db",
    "i18n-picker",
    "i18n-query-rules",
    "i18n-conditional-color",
    "query-rules",
    "conditional-color",
    "views",
  ]) {
    runInNewContext(
      readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
      env,
    );
  }
  const { AtlasQueryRules, AtlasConditionalColor, AtlasViews, AtlasI18n } =
    env.window;
  AtlasI18n.use(language, false);
  const db = {
    view: "table",
    rows: [
      {
        id: "1",
        status: "Open",
        score: 0,
        background: "red",
        tags: ["A", "B"],
      },
      { id: "2", status: "Closed", score: 1, due: "2026-03-10T12:00" },
    ],
    query: { filters: [{ key: "done", op: "checked" }] },
  };
  let saves = 0,
    draws = 0,
    html = "",
    back,
    click;
  const ctx = {
    db,
    tr: AtlasI18n.t,
    locale: AtlasI18n.locale,
    esc,
    palette: { default: "", red: "Rouge", blue: "Bleu", pink: "Rose" },
    columns: () => Object.keys(types),
    fieldType: (key) => types[key] || "text",
    field: (key) => ({ type: types[key] }),
    fieldName: (key) => key,
    value: (row, key) => row[key],
    display: (value) => value,
    optionLabel: (_, value) => value,
    yes: Boolean,
    filled: (x) => x !== undefined && x !== null && x !== "",
    splitValues: (x) => (Array.isArray(x) ? x : x ? [x] : []),
    back: (title) => title,
    navItem: (attr, icon, name, detail) => [attr, name, detail].join(" "),
    iconButton: (attr) => attr,
    chooser: (_, attr, arr) => arr.map(([id]) => attr + "-" + id).join(" "),
    swatch: (x) => x,
    svg: () => "",
    typeIcon: () => "",
    divider: "",
    pop: { querySelector: () => null, querySelectorAll: () => [] },
    paintMenu: (next, goBack, onClick) => {
      html = next;
      back = goBack;
      click = onClick;
    },
    closeMenu: () => {
      html = "";
    },
    draw: () => draws++,
    notify: () => saves++,
    ...overrides,
  };
  const ui = AtlasConditionalColor.create({
    ...ctx,
    rules: AtlasQueryRules.create(ctx),
  });
  return {
    db,
    ui,
    views: AtlasViews,
    click: (d) => click(d),
    back: () => back(),
    html: () => html,
    saves: () => saves,
    draws: () => draws,
  };
}

test("ordered rules follow typed values and are independent of filters or manual color", () => {
  const { db, ui } = setup();
  const original = JSON.stringify(db);
  const check = (rules, expected) => {
    db.conditionalColors = rules;
    assert.deepEqual(
      db.rows.map((r) => ui.className(r).split("ndb-tint-")[1] || ""),
      expected,
    );
  };
  check([status, score], ["red", "blue"]);
  check([score, status], ["blue", "blue"]);
  check(
    [
      { key: "tags", op: "includes", value: "B", color: "pink" },
      { key: "due", op: "on", value: "2026-03-10", color: "blue" },
    ],
    ["pink", "blue"],
  );
  check([{ key: "score", op: "gt", value: 0, color: "pink" }], ["", "pink"]);
  check(
    [
      { ...status, color: 'red" onclick="bad' },
      { ...status, color: "constructor" },
      null,
      { ...score, key: "invalid" },
      { ...score, op: "unknown" },
    ],
    ["", ""],
  );
  delete db.conditionalColors;
  assert.equal(JSON.stringify(db), original);
});

test("cancel, add, reorder, edit, delete and switch saved views", () => {
  const { db, ui, click, html, back, saves, views } = setup();
  const original = views.capture(db);
  ui.menu();
  assert.match(html(), /Conditional color/);
  click({ criterion: "status" });
  click({ filterValue: "0" });
  assert.match(html(), /cc-color-red/);
  back();
  back();
  back();
  assert.equal(saves(), 0);
  ui.menu();
  click({ criterion: "status" });
  click({ filterValue: "0" });
  click({ ccColor: "red" });
  assert.equal(saves(), 1);
  click({ ccAdd: "" });
  click({ criterion: "done" });
  click({ ruleOp: "unchecked" });
  click({ ccColor: "blue" });
  assert.match(html(), /first matching rule/);
  assert.match(ui.className(db.rows[0]), /red$/);
  click({ ccUp: "1" });
  assert.match(ui.className(db.rows[0]), /blue$/);
  click({ ccEdit: "0" });
  click({ ccPaint: "" });
  click({ ccColor: "pink" });
  assert.match(ui.className(db.rows[0]), /pink$/);
  const saved = views.capture(db);
  click({ ccRemove: "0" });
  click({ ccEdit: "0" });
  click({ ccDelete: "" });
  assert.ok(!("conditionalColors" in db));
  assert.equal(saves(), 6);
  views.apply(db, saved);
  assert.match(ui.className(db.rows[0]), /pink$/);
  views.apply(db, original);
  assert.equal(ui.className(db.rows[0]), "");
});

test("renaming options, removing fields and invalid markup leave no stale or unsafe rules", () => {
  const { db, ui, html } = setup();
  db.conditionalColors = [status, score];
  ui.renameOption("status", "Open", "<b>Renamed</b>");
  assert.match(ui.className(db.rows[0]), /blue$/);
  ui.menu();
  assert.doesNotMatch(html(), /<b>Renamed/);
  assert.match(html(), /&lt;b&gt;Renamed/);
  ui.removeField("score");
  ui.renameOption("status", "<b>Renamed</b>", "");
  assert.equal(db.conditionalColors, undefined);
});

test("an inline edit repaints list, board, gallery, table and calendar occurrences in place", () => {
  const { db, ui } = setup();
  db.conditionalColors = [status];
  const nodes = ["tr", "list", "board", "gallery", "event"].map((kind) => {
    const classes = new Set([kind, "focused"]);
    return {
      dataset: kind === "event" ? { acRecord: "1" } : { row: "1" },
      classList: Object.assign(classes, {
        contains: (c) => classes.has(c),
        remove: (c) => classes.delete(c),
        add: (...names) =>
          names.forEach((name) => Set.prototype.add.call(classes, name)),
      }),
    };
  });
  const content = { querySelectorAll: () => nodes };
  ui.refresh(content);
  for (const { classList } of nodes)
    assert.ok(classList.has("ndb-conditional"));
  db.rows[0].status = "Closed";
  ui.refresh(content);
  for (const { classList } of nodes) {
    assert.ok(!classList.has("ndb-conditional"));
    assert.ok(classList.has("ndb-tint-red"));
    assert.ok(classList.has("focused"));
  }
});

test("locked and temporary views allow local changes only and use the selected language", () => {
  for (const [language, overrides, name] of [
    ["fr", { schemaLocked: true }, "Couleur conditionnelle"],
    ["es", { isLocal: () => true }, "Color condicional"],
  ]) {
    const { ui, click, draws, saves } = setup(language, overrides);
    assert.ok(ui.item().includes(name));
    ui.menu();
    click({ criterion: "status" });
    click({ filterValue: "0" });
    click({ ccColor: "blue" });
    assert.equal(draws(), 1);
    assert.equal(saves(), 0);
  }
});
