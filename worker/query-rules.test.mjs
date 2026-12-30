// Run with node --test worker/query-rules.test.mjs. No DOM or network required.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const js = (name) =>
  readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8");
const plain = (x) => JSON.parse(JSON.stringify(x));
const rows = [
  {
    id: "a",
    title: "École 10",
    status: "New",
    tags: ["Event", "Site"],
    cost: 2,
    date: "2026-12-30",
    checked: true,
    priority: "First",
    person: "a@example.test",
  },
  {
    id: "b",
    title: "ecole 2",
    status: "Draft",
    tags: ["Site"],
    cost: 0,
    date: "2026-12-29T11:00",
    checked: false,
    priority: "Second",
    person: "b@example.test",
  },
  {
    id: "c",
    title: "Example",
    status: "Draft",
    tags: ["Other"],
    cost: 6,
    date: "2026-12-29T08:13/2026-12-31T10:00",
    checked: "yes",
    priority: "Last",
    person: "b@example.test",
  },
  {
    id: "d",
    title: "Last",
    status: "Done",
    tags: [],
    cost: null,
    date: "",
    checked: false,
    priority: "First",
  },
  {
    id: "e",
    title: "White Space",
    tags: [],
    cost: " ",
    date: "2027-01-03T11:00",
    priority: "First",
  },
];
const types = {
  title: "text",
  status: "status",
  tags: "multi_select",
  cost: "number",
  date: "datetime",
  checked: "checkbox",
  priority: "select",
  person: "person",
};
const data = {
  status: ["New", "Draft", "Done"],
  priority: ["First", "Second", "Last"],
  tags: ["Event", "Site", "Other"],
};
const rule = (key, op, value, value2) => ({ key, op, value, value2 });
const sr = (key, dir = "asc") => ({ key, dir });
const names = (result) => Array.from(result, (row) => row.id).join("");
const esc = (v) =>
  String(v ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function factory({ locked = false, language = "en", overrides = {} } = {}) {
  class FixedDate extends Date {
    constructor(...args) {
      if (args.length) super(...args);
      else super(2026, 11, 29, 12, 30, 0);
    }
  }
  const context = {
    window: {},
    document: { documentElement: {} },
    Date: FixedDate,
  };
  for (const file of [
    "i18n",
    "i18n-db",
    "i18n-picker",
    "i18n-query-rules",
    "query-rules",
  ])
    runInNewContext(js(file), context);
  const { AtlasI18n, AtlasQueryRules } = context.window;
  AtlasI18n.use(language, false);
  const db = { rows };
  let count = 0;
  const ui = AtlasQueryRules.create({
    db,
    schemaLocked: locked,
    columns: () => Object.keys(types).filter((k) => k !== "title"),
    field: (k) => ({
      type: types[k],
      name: k,
      options: data[k]?.map((name) => ({ name })),
    }),
    fieldType: (k) => types[k],
    fieldName: (k) => k,
    value: (row, key) => row[key] ?? "",
    display: (x) => x,
    esc,
    tr: AtlasI18n.t,
    locale: AtlasI18n.locale,
    yes: (v) => ["true", "yes", "1"].includes(String(v)),
    filled: (x) =>
      x !== null &&
      x !== undefined &&
      x !== "" &&
      (!Array.isArray(x) || !!x.length),
    splitValues: (x) => (Array.isArray(x) ? x : [x]),
    optionLabel: (k, v) => v,
    notify: () => count++,
    ...overrides,
  });
  function match(...filters) {
    db.query = { logic: "and", filters };
    return names(ui.apply(rows));
  }
  return { db, ui, match, notifications: () => count };
}

test("filters compare typed data and distinguish blank values from zero or unchecked", () => {
  const { match } = factory();
  assert.equal(match(rule("title", "starts", "éCOLE")), "ab");
  assert.equal(match(rule("title", "ends", "10")), "a");
  assert.equal(match(rule("title", "contains", "amp")), "c");
  assert.equal(match(rule("title", "excludes", "ecol")), "cde");
  assert.equal(match(rule("cost", "eq", 0)), "b");
  assert.equal(match(rule("cost", "between", 0, 2)), "ab");
  assert.equal(match(rule("cost", "gte", 2)), "ac");
  assert.equal(match(rule("cost", "lt", 2)), "b");
  assert.equal(match(rule("cost", "empty")), "de");
  assert.equal(match(rule("cost", "filled")), "abc");
  assert.equal(match(rule("checked", "unchecked")), "bde");
  assert.equal(match(rule("tags", "includes", "Site")), "ab");
  assert.equal(match(rule("tags", "omits", "Site")), "c");
  assert.equal(match(rule("tags", "empty")), "de");
  assert.equal(match(rule("person", "eq", "b@example.test")), "bc");
});
test("local day filter, date ranges and relative weeks work across month/year boundaries", () => {
  const { match } = factory();
  assert.equal(match(rule("date", "on", "2026-12-29")), "bc");
  assert.equal(
    match(rule("date", "between", "2026-12-29", "2026-12-30")),
    "abc",
  );
  assert.equal(match(rule("date", "before", "2026-12-30")), "bc");
  assert.equal(match(rule("date", "after", "2026-12-30")), "e");
  assert.equal(match(rule("date", "week")), "abce");
  assert.equal(match(rule("date", "today")), "bc");
  assert.equal(match(rule("date", "tomorrow")), "a");
  assert.equal(match(rule("date", "month")), "abc");
  assert.equal(match(rule("date", "past7")), "bc");
  assert.equal(match(rule("date", "next7")), "abce");
});
test("AND and OR groups, typed defaults, choice renames and column removal", () => {
  const { db, ui } = factory();
  const group = {
    logic: "or",
    rules: [rule("status", "eq", "Draft"), rule("status", "eq", "Done")],
  };
  db.query = {
    logic: "and",
    filters: [group, rule("checked", "checked")],
    sorts: [sr("status")],
  };
  assert.equal(names(ui.apply(rows)), "c");
  assert.equal(ui.count(), 4);
  assert.deepEqual(plain(ui.defaults()), { checked: true });
  const prior = structuredClone(db.query);
  ui.renameOption("status", "Draft", "New");
  assert.equal(names(ui.apply(rows)), "a");
  assert.equal(group.rules[0].value, "Draft");
  ui.removeField("status");
  assert.deepEqual(plain(ui.defaults()), { checked: true });
  assert.equal(ui.count(), 1);
  assert.equal(ui.hasSorts(), false);
  db.query = { ...prior, logic: "or" };
  assert.deepEqual(plain(ui.defaults()), {});
  assert.equal(names(ui.apply(rows)), "abcd");
  db.query = {
    filters: [
      rule("tags", "includes", "Site"),
      rule("tags", "includes", "Event"),
      rule("date", "tomorrow"),
      rule("cost", "eq", "0"),
      rule("title", "eq", "abc"),
    ],
  };
  assert.deepEqual(plain(ui.defaults()), {
    tags: ["Site", "Event"],
    cost: 0,
    date: "2026-12-30",
  });
});
test("sorting is stable, locale-aware, respects option order, and leaves missing cells at the end", () => {
  const { db, ui, notifications } = factory();
  db.query = { sorts: [sr("priority"), sr("title", "desc")] };
  const old = db.query,
    result = ui.apply(rows);
  assert.equal(names(result), "edabc");
  assert.equal(names(rows), "abcde");
  assert.equal(ui.getSort("title"), "desc");
  assert.equal(ui.getSort("status"), null);
  ui.sortBy("cost", true);
  assert.equal(names(ui.apply(rows)), "cabed");
  assert.deepEqual(old.sorts, [sr("priority"), sr("title", "desc")]);
  assert.equal(notifications(), 1);
  ui.clearSorts();
  assert.equal(ui.count(), 0);
  ui.sortBy("date", false);
  assert.equal(names(ui.apply(rows)), "cbaed");
  db.query = { sorts: [sr("title")] };
  assert.equal(names(ui.apply(rows)), "bacde");
  db.query = { sorts: [sr("checked")] };
  assert.equal(names(ui.apply(rows)), "bdeac");
  ui.clear();
  assert.equal(Object.hasOwn(db, "query"), false);
});
test("view switch and local locked preferences never mutate shared rules or send edits", () => {
  const { db, ui, notifications } = factory({ locked: true });
  const q = { filters: [rule("checked", "checked")], sorts: [sr("title")] };
  db.query = q;
  ui.sortBy("date", true);
  assert.equal(q.sorts.length, 1);
  assert.equal(names(ui.apply(rows)), "ac");
  db.query = { logic: "and", filters: [rule("cost", "lt", 2)] };
  assert.equal(names(ui.apply(rows)), "b");
  ui.clear();
  assert.equal(notifications(), 0);
  db.query = q;
  assert.equal(names(ui.apply(rows)), "ac");
});
test("invalid saved settings are ignored, labels are localized and escaped", () => {
  for (const [language, txt] of [
    ["fr", "2 filtres"],
    ["en", "2 filters"],
    ["es", "2 filtros"],
  ]) {
    const { db, ui } = factory({ language });
    db.query = {
      sorts: [sr("ghost"), null],
      filters: [
        null,
        { key: "__proto__", op: "empty" },
        { rules: "bad" },
        rule("cost", "gte", "Infinity"),
        rule("title", "unsupported", "x"),
      ],
    };
    assert.equal(ui.count(), 0);
    assert.equal(names(ui.apply(rows)), "abcde");
    db.query = { filters: [rule("title", "contains", "<a>")] };
    assert.match(ui.filterLabel(), /&lt;a&gt;/);
    db.query = {
      filters: [rule("title", "contains", "<a>"), rule("cost", "empty")],
    };
    assert.equal(ui.filterLabel(), txt);
  }
});
