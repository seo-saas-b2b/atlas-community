import "./ui/formulas.js";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {
  schema,
  customValues,
  validateRow,
  writeField,
} from "./agent_fields.mjs";
const fx = globalThis.AtlasFormulas;
function fixture() {
  const row = {
    id: "row",
    title: "Port",
    cost: 6.25,
    qty: 3,
    date: "2026-03-08",
    labels: ["Blue", "Gold"],
    q: 0,
  };
  const db = {
    properties: [
      { id: "cost", name: "Unit price", type: "number" },
      { id: "qty", name: "Qty", type: "number" },
      { id: "date", name: "Deadline", type: "date" },
      { id: "labels", name: "Tags", type: "multi_select" },
      {
        id: "total",
        name: "Total",
        type: "formula",
        formula: 'prop("Unit price") * [Qty]',
      },
      {
        id: "derived",
        name: "With tax",
        type: "formula",
        formula: "round([Total] * 1.20,2)",
      },
    ],
    rows: [row],
  };
  const field = (formula) => ({
    id: "test",
    name: "Test",
    type: "formula",
    formula,
  });
  return {
    row,
    db,
    field,
    evalFormula: (formula) => fx.run(db, row, field(formula)),
  };
}
test("Formulas recalculate with dependent fields, and respect parentheses and comparison precedence", () => {
  const { db, row, evalFormula } = fixture();
  assert.equal(fx.value(db, row, "derived"), 22.5);
  row.qty = 4;
  assert.equal(fx.value(db, row, "derived"), 30);
  assert.equal(
    evalFormula('if([Total]>=25 && !empty([Qty]), "Ready", 1/0)'),
    "Ready",
  );
  assert.equal(evalFormula("= 2 ^ 3 + (4 - 1) * 2"), 14);
  assert.equal(evalFormula('join([Tags], " + ")'), "Blue + Gold");
  assert.equal(evalFormula('contains([Tags], "Gold")'), true);
  assert.equal(
    evalFormula('concat(upper([Title]), " ", format(length([Tags])))'),
    "PORT 2",
  );
  assert.equal(
    evalFormula(
      'dateBetween(dateAdd([Deadline], 7, "days"),[Deadline],"hours")',
    ),
    168,
  );
  assert.equal(evalFormula('dateAdd([Deadline],1,"weeks")'), "2026-03-15");
  assert.equal(evalFormula("average(1,2,3) + max(3,4)"), 6);
});
test("Invalid expressions, cycles, internal fields and expensive inputs are bounded", () => {
  const { db, row, field } = fixture();
  for (const expression of [
    "",
    "fetch()",
    "window.alert(1)",
    "[notesHTML]",
    "[missing]",
    "prop(2)",
    'eval("1")',
    "1+",
    "if(1,2)",
    "[Test]",
    "(".repeat(60) + "1" + ")".repeat(60),
    "1".repeat(2001),
  ])
    assert.ok(fx.error(db, field(expression)), expression);
  db.properties[4].formula = "[With tax]";
  assert.match(fx.error(db, db.properties[4]), /circulaire/);
  assert.equal(fx.value(db, row, "derived"), "#CYCLE!");
  db.properties[4].formula = "1/0";
  assert.equal(fx.value(db, row, "total"), "#DIV/0!");
  db.properties[4].formula = "[Missing]";
  assert.equal(fx.value(db, row, "total"), "#REF!");
});
test("Agent schema exposes computed values, renames keep references and result columns reject writes", () => {
  const { db, row } = fixture();
  const added = writeField(
    db,
    { type: "formula", name: "Margin", formula: "[With tax] - [Total]" },
    true,
  );
  assert.equal(schema({ id: "p", db }, 1).fields.at(-1).readOnly, true);
  assert.equal(customValues(db, row)[added.id], 3.75);
  assert.throws(() => validateRow(db, { [added.id]: "fake" }), /lecture seule/);
  assert.throws(() =>
    writeField(db, { propertyId: "cost", formula: "3" }, false),
  );
  writeField(db, { propertyId: "cost", name: "Price" }, false);
  assert.equal(fx.value(db, row, "total"), 18.75);
  writeField(db, { propertyId: added.id, formula: "[Qty]*2" }, false);
  assert.equal(customValues(db, row)[added.id], 6);
  assert.equal(Object.hasOwn(row, added.id), false);
});
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch {}
test(
  "Formula editor previews the first active row, accepts inserts, rejects typos and displays escaped text",
  { skip: !JSDOM },
  () => {
    const { window } = new JSDOM("<section></section>", {
      runScripts: "outside-only",
    });
    window.AtlasI18n = { t: (s) => s };
    for (const file of ["formulas", "formula-editor"])
      window.eval(
        readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
      );
    const { db, field } = fixture();
    const host = window.document.querySelector("section");
    let last;
    window.AtlasFormulas.editor({
      host,
      db,
      proposal: field("[Total]"),
      fieldName: (k) => k,
      onChange: (...a) => (last = a),
    });
    const input = host.querySelector("textarea"),
      preview = host.querySelector(".af-preview");
    assert.match(preview.textContent, /18\.75/);
    input.value = "bad(";
    input.oninput();
    assert.ok(last[1]);
    input.value = '"<b>Test</b>"';
    input.oninput();
    assert.equal(preview.querySelector("b"), null);
    assert.match(preview.textContent, /<b>Test/);
    input.value = "";
    const picker = host.querySelector("select");
    picker.selectedIndex = 1;
    picker.onchange();
    assert.equal(last[0], 'prop("Unit price")');
    assert.equal(last[1], "");
    window.close();
  },
);
test("References to imported fields read the editable column, even after clearing or CSV creation", () => {
  const { db, row, evalFormula } = fixture();
  db.fieldAliases = { due: "date" };
  assert.equal(evalFormula("[Deadline]"), "2026-03-08");
  row.due = "2026-05-04";
  assert.equal(evalFormula("[Deadline]"), row.due);
  row.due = "";
  assert.equal(evalFormula("[Deadline]"), "");
  delete row.date;
  row.due = "2026-06-10";
  assert.equal(evalFormula("[Deadline]"), row.due);
});
test("Saved views sort numerical formulas numerically across the UI and API", async () => {
  const { applyView } = await import("./agent_views.mjs");
  const { db } = fixture();
  db.savedViews = [
    {
      id: "x",
      name: "Pricing",
      config: {
        view: "table",
        query: { sorts: [{ key: "total", dir: "asc" }] },
      },
    },
  ];
  const page = { id: "p", db };
  const rows = [-3, 1.2, -20, 1.04].map((cost, i) => ({
    cost,
    qty: 1,
    id: String(i),
  }));
  assert.deepEqual(
    applyView(page, schema(page, 1), rows, "x", [page]).map((r) => r.cost),
    [-20, -3, 1.04, 1.2],
  );
});
