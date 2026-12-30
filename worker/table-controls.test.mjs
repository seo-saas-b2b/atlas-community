import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const code = ["i18n", "i18n-db", "i18n-table-controls", "table-controls"]
  .map((name) =>
    readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
  )
  .join("\n");
function setup(lang = "en", initial = {}) {
  const window = { document: { documentElement: {} } };
  window.window = window;
  runInNewContext(code, window);
  const i18n = window.AtlasI18n;
  i18n.use(lang, false);
  const fields = {
    title: "text",
    cost: "number",
    date: "date",
    due: "datetime",
    tags: "multi_select",
    done: "checkbox",
    text: "text",
  };
  const db = { tableLayout: initial };
  const hidden = new Set();
  const controls = window.AtlasTableControls.create({
    db,
    hidden,
    el: { clientWidth: 1250 },
    locale: i18n.locale,
    tr: i18n.t,
    filled: (v) => v != null && v !== "" && (!Array.isArray(v) || v.length > 0),
    yes: (v) => [true, 1, "1", "yes", "__YES__"].includes(v),
    value: (r, k) => r[k] ?? "",
    esc: (x) =>
      String(x)
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;"),
    fieldType: (k) => fields[k],
    fieldName: (k) => (k === "text" ? '<b title="Demo">' : k),
    columns: () => Object.keys(fields).filter((k) => k !== "title"),
    svg: () => "",
    typeIcon: () => "",
    iconButton: () => "",
    draw: () => assert.fail("Rendering must not trigger drawing"),
    notify: () => assert.fail("Rendering must not trigger a write"),
  });
  const result = (key, mode, values) => {
    db.tableLayout = { calculations: { [key]: mode } };
    const html = controls.footer(
      values.map((v) => ({ [key]: v })),
      key === "title" ? [] : [key],
    );
    return html.match(/<b>(.*?)<\/b>/)?.[1];
  };
  return { db, controls, hidden, result };
}
test("Order is independent from schema, skips hidden and stale IDs, and adapts to switching views", () => {
  const layout = Object.freeze({
    order: Object.freeze(["tags", "missing", "cost", "title", "date", "tags"]),
    widths: Object.freeze({ cost: 10000, date: -1, done: '" onclick="x' }),
  });
  const { controls, hidden, db } = setup("en", layout);
  hidden.add("cost");
  assert.deepEqual(
    [...controls.keys()],
    ["tags", "date", "due", "done", "text"],
  );
  hidden.delete("cost");
  assert.deepEqual(
    [...controls.keys()],
    ["tags", "cost", "date", "due", "done", "text"],
  );
  const html = controls.header(controls.keys());
  assert.match(html, /width:800px" data-tc="cost"/);
  assert.match(html, /width:80px" data-tc="date"/);
  assert.match(html, /data-property="cost"/);
  assert.match(html, /data-new-property|class="tc-add"/);
  assert.match(html, /Column options for &lt;b title=&quot;Demo&quot;>/);
  assert.doesNotMatch(html, /<b title=|onclick/);
  assert.equal(db.tableLayout, layout);
  db.tableLayout = { order: ["text", "due", "cost"] };
  assert.deepEqual([...controls.keys()].slice(0, 3), ["text", "due", "cost"]);
  db.tableLayout = { order: "invalid" };
  assert.equal(controls.keys()[0], "cost");
});
test("Numeric summaries include zero, omit empty and invalid values, and use every filtered record", () => {
  const { result } = setup();
  const amounts = [
    null,
    "",
    false,
    0,
    4,
    "5.5",
    -3.5,
    " ",
    undefined,
    "invalid",
    Infinity,
  ];
  for (const [op, expected] of Object.entries({
    sum: "6",
    average: "1.5",
    median: "2",
    min: "-3.5",
    max: "5.5",
    range: "9",
  }))
    assert.equal(result("cost", op, amounts), expected, op);
  assert.equal(result("cost", "median", [1, 2, 2, 9, 10]), "2");
  assert.equal(
    result(
      "cost",
      "sum",
      Array.from({ length: 101 }, (_, i) => i),
    ),
    "5,050",
  );
  assert.equal(result("cost", "sum", []), "0");
  assert.equal(result("cost", "average", []), "—");
  assert.equal(result("cost", "earliest", [3]), undefined);
  assert.equal(result("cost", "toString", [3]), undefined);
});
test("Counts distinguish cells from selected values, while checkbox percentages include unchecked rows", () => {
  const { result } = setup();
  const tags = [["A", "B"], ["B"], null, [], ["C"]];
  for (const [op, expected] of Object.entries({
    count: "5",
    values: "4",
    unique: "3",
    empty: "2",
    filled: "3",
    emptyPct: "40%",
    filledPct: "60%",
  }))
    assert.equal(result("tags", op, tags), expected, op);
  const checks = [true, false, "__YES__", undefined, "yes", "no"];
  assert.equal(result("done", "checked", checks), "3");
  assert.equal(result("done", "unchecked", checks), "3");
  assert.equal(result("done", "checkedPct", checks), "50%");
  assert.equal(result("done", "uncheckedPct", [true, true, false]), "33.3%");
  assert.equal(result("done", "checkedPct", []), "—");
  assert.equal(result("title", "unique", ["A", "A", "B"]), "2");
});
test("Date operations use local calendar days, ranges, and preserve times across DST boundaries", () => {
  const { result } = setup();
  const dates = [
    "2026-03-29",
    "2026-03-28/2026-03-30",
    "2026-02-31",
    "invalid",
    "",
  ];
  assert.equal(result("date", "span", dates), "2");
  assert.match(result("date", "earliest", dates), /28 Mar 2026/);
  assert.match(result("date", "latest", dates), /30 Mar 2026/);
  assert.match(
    result("due", "latest", [
      "2026-03-28T13:00/2026-03-28T21:30",
      "2026-03-28T08:00",
    ]),
    /21:30/,
  );
  assert.equal(result("date", "earliest", ["2026-02-29", null]), "—");
  assert.equal(result("date", "span", ["2024-02-28/2024-03-01"]), "2");
});
test("Table menus and summaries respect the selected interface locale", () => {
  for (const [lang, label, decimal] of [
    ["en", "Calculate", "5.5"],
    ["fr", "Calculer", "5,5"],
    ["es", "Calcular", "5,5"],
  ]) {
    const { controls, result } = setup(lang);
    assert.ok(controls.footer([], ["cost"]).includes(label));
    assert.equal(result("cost", "average", [1, 10]), decimal);
  }
});
