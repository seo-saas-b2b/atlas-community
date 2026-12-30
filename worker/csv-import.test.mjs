import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const code = ["i18n", "i18n-app", "i18n-db", "i18n-csv-import", "csv-import"]
  .map((name) =>
    readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
  )
  .join("\n");
function setup(lang = "en") {
  const w = { document: { documentElement: {} }, URL, TextEncoder };
  w.window = w;
  runInNewContext(code, w);
  const i18n = w.AtlasI18n;
  i18n.use(lang, false);
  const kinds = {
    title: "text",
    status: "status",
    qty: "number",
    tags: "multi_select",
    due: "date",
    checked: "checkbox",
    body: "text",
    level: "select",
    email: "email",
    url: "url",
  };
  const names = {
    title: i18n.t("Nom"),
    status: i18n.t("Statut"),
    due: i18n.t("Échéance"),
  };
  const options = {
    tags: ["A", "B", "A, B, C"],
    status: ["Terminé", "En cours"],
    level: ["High", "Low"],
  };
  const ctx = {
    tr: i18n.t,
    columns: () => Object.keys(kinds).slice(1),
    fieldName: (k) => names[k] || k,
    fieldType: (k) => kinds[k],
    field: (k) => ({ options: options[k]?.map((name) => ({ name })) }),
    optionLabel: (k, v) => i18n.label({}, k, v),
    db: Object.freeze({ rows: Object.freeze([]) }),
    createRow: () => assert.fail("no row allocation during review"),
    notify: () => assert.fail("no writes during review"),
  };
  const { parse, prepare, suggest, open } = w.AtlasCSV;
  const review = (text, mapping) => {
    const data = parse(text);
    return prepare(ctx, data, mapping ?? suggest(ctx, data.headers));
  };
  return { ctx, parse, prepare, suggest, open, review };
}

test("BOM, CRLF, escaped quotes, quoted newlines, separators, Excel directive, physical line numbers", () => {
  const { parse } = setup();
  const data = parse(
    '\uFEFFsep=;\r\n"Name, test";Body;Tag\r\n"A;1";"x""y\r\nz";\r\n\r\nB;5;hello\r\n',
  );
  assert.equal(data.separator, ";");
  assert.deepEqual([...data.headers], ["Name, test", "Body", "Tag"]);
  assert.deepEqual([...data.rows[0].cells], ["A;1", 'x"y\nz', ""]);
  assert.equal(data.rows[1].line, 6);
  assert.equal(data.rows.length, 2);
  for (const s of [";", "\t", ",", "|"]) {
    const sample = parse('"Name,one,two,three"' + s + "B\rX" + s + "Y");
    assert.equal(sample.separator, s);
    assert.deepEqual([...sample.rows[0].cells], ["X", "Y"]);
  }
  assert.equal(parse("\tName\nfirst\tExample").separator, "\t");
  assert.equal(parse("Name;X\nA;10", ",").headers.length, 1);
  assert.equal(parse("one\ntwo", "", false).rows.length, 2);
});

test("malformed input and size bounds reject the file before writing", () => {
  const { parse } = setup();
  assert.throws(
    () => parse('a,b\n"bad,b'),
    (e) => e.args[0] === 2 && /Guillemets/.test(e.message),
  );
  assert.throws(
    () => parse('a,b\n"bad"x,b'),
    (e) => e.args[0] === 2 && /Guillemets/.test(e.message),
  );
  assert.throws(() => parse("name\n\0"), /UTF-8/);
  assert.throws(() => parse("name\n"), /Aucune/);
  assert.throws(() => parse("x".repeat(20001)), /20 000/);
  assert.throws(() => parse("é".repeat(524289)), /1 Mo/);
  assert.throws(() => parse(",".repeat(100) + "\nabc"), /100 colonnes/);
  assert.equal(parse("name\n" + "a\n".repeat(1000)).rows.length, 1000);
  assert.throws(() => parse("name\n" + "a\n".repeat(1001)), /1 000/);
  assert.throws(() => parse(("a,".repeat(50) + "x\n").repeat(1000)), /50 000/);
});

test("mapping is explicit for unknown titles, unique and restricted to properties", () => {
  const { ctx, review, suggest, open } = setup();
  assert.deepEqual(
    [...suggest(ctx, ["foo", "status", "status", "Name", "tags"])],
    ["", "status", "", "title", "tags"],
  );
  assert.throws(() => review("foo,qty\nA,1"), /Associez/);
  assert.throws(() => review("a,b\nA,B", ["title", "title"]), /une fois/);
  for (const name of ["__proto__", "id", "notesHTML", "missing"])
    assert.throws(() => review("a,b\nA,B", ["title", name]), /propriétés/);
  assert.equal(open({ ...ctx, ro: true }), undefined);
  assert.equal(open({ ...ctx, schemaLocked: true }), undefined);
});

test("dates, decimal commas, booleans, multi-select, canonical status, phone-like text", () => {
  const { review } = setup();
  const result = review(
    "Name;qty;checked;tags;status;due;body;level\nExample;1 250,5;no;A,B,A;Done;2028-02-29 12:00/2028-03-01;+33123;high\nB;0;X;A, B, C;In progress;;;",
  );
  assert.equal(result.errors.length, 0);
  assert.deepEqual(structuredClone(result.valid), [
    {
      title: "Example",
      qty: 1250.5,
      checked: false,
      tags: ["A", "B"],
      status: "Terminé",
      due: "2028-02-29T12:00/2028-03-01",
      body: "+33123",
      level: "High",
    },
    {
      title: "B",
      qty: 0,
      checked: true,
      tags: ["A, B, C"],
      status: "En cours",
    },
  ]);
});
test("per-row errors include actual line and field, invalid values never partially applied", () => {
  const { review } = setup();
  const result = review(
    'Name,qty,status\n"Good\nname",3,Done\nbad,5%,Done\n,5,Done\na,5,missing\nX,Y\nOK,4,Done',
  );
  assert.equal(result.valid.length, 2);
  assert.match(result.errors[0], /Line 4 · qty · invalid number/);
  assert.match(result.errors[1], /Line 5 · missing name/);
  assert.match(result.errors[2], /unknown option/);
  assert.match(result.errors[3], /column count/);
  for (const [key, value] of [
    ["qty", "1e999"],
    ["qty", "9999999999999999999"],
    ["due", "2026-02-29"],
    ["due", "2026-01-01T24:00"],
    ["due", "2026-01-02/2026-01-01"],
    ["checked", "maybe"],
    ["tags", "A|C"],
    ["url", "javascript:alert(1)"],
    ["email", "me@"],
  ]) {
    const r = review("Name," + key + "\nA," + value);
    assert.equal(r.valid.length, 0, key);
    assert.equal(r.errors.length, 1, key);
  }
  const raw = review(
    "Name,body,email,url\n<a>,<script>test</script>,test@example.test,https://example.test",
  );
  assert.equal(raw.valid[0].body, "<script>test</script>");
});
test("Spanish and French translated statuses and feedback", () => {
  for (const [lang, name, status, yes, issue] of [
    ["es", "Nombre", "Completado", "sí", "falta el nombre"],
    ["fr", "Nom", "Terminé", "oui", "nom manquant"],
  ]) {
    const { review } = setup(lang);
    const r = review(
      name + ",status,checked\nX," + status + "," + yes + "\n,Done,yes",
    );
    assert.equal(r.valid[0].status, "Terminé");
    assert.equal(r.valid[0].checked, true);
    assert.ok(r.errors[0].includes(issue));
  }
});
