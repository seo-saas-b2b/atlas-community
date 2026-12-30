import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { mergeScoped } from "./access.mjs";

const context = { window: {}, structuredClone };
for (const script of ["row-content", "reconcile"]) {
  runInNewContext(
    readFileSync(new URL("./ui/" + script + ".js", import.meta.url), "utf8"),
    context,
  );
}
const { AtlasReconcile, rowContentText } = context.window;
const merge = (base, mine, remote) =>
  structuredClone(AtlasReconcile.merge(base, mine, remote));
const plainDoc = {
  id: "doc",
  title: "Notes",
  html: "<p>First</p><p>Second</p>",
  atlasBlocks: true,
};
const makeBase = () => [
  structuredClone(plainDoc),
  {
    id: "db",
    title: "Board",
    db: {
      view: "table",
      properties: [{ id: "prop_1", type: "number", name: "Points" }],
      rows: [
        {
          id: "a",
          title: "Alpha",
          prop_1: 10,
          status: "To do",
          notes: "First\nSecond",
          notesHTML: plainDoc.html,
        },
        { id: "b", title: "Beta", prop_1: 2, status: "Done", notes: "" },
      ],
    },
  },
];
function branches() {
  const b = makeBase(),
    l = structuredClone(b),
    r = structuredClone(b);
  return { b, l, r, left: l[1].db, right: r[1].db };
}
function ok(b, l, r) {
  const before = structuredClone([b, l, r]);
  const { pages, conflicts } = merge(b, l, r);
  assert.deepEqual(conflicts, []);
  assert.deepEqual([b, l, r], before);
  return pages;
}
function conflict(b, l, r, field) {
  const { pages, conflicts } = merge(b, l, r);
  assert.ok(conflicts.length, "Expected conflicting edits");
  if (field) assert.equal(conflicts[0].field, field);
  assert.deepEqual(pages, r);
  assert.notEqual(pages, r);
  return conflicts[0];
}

test("independent page, property and cell writes survive the retry in both directions", () => {
  const { b, l, r, left, right } = branches();
  l[0].title = "Meeting notes";
  left.rows[0].prop_1 = 0;
  right.rows[0].status = "Done";
  right.rows[1].title = "Beta 2";
  r[0].html = "<p>Revised</p>";
  const pages = ok(b, l, r);
  assert.deepEqual(pages, ok(b, r, l));
  assert.equal(pages[0].title, l[0].title);
  assert.equal(pages[0].html, r[0].html);
  assert.deepEqual(pages[1].db.rows, [
    { ...right.rows[0], prop_1: 0 },
    right.rows[1],
  ]);
  const persisted = mergeScoped(
    { pages: r },
    { pages },
    { doc: "owner", db: "owner" },
    "owner",
  );
  assert.deepEqual(persisted.pages, pages);
  pages[1].db.rows[0].title = "mutated";
  assert.equal(right.rows[0].title, "Alpha");
  assert.equal(left.rows[0].title, "Alpha");
});
test("shared or identical edits do not create a needless conflict", () => {
  const { b, l, r, left, right } = branches();
  left.rows[0].status = right.rows[0].status = "Done";
  left.rows[0].assignee = "User";
  right.rows[0].priority = "Low";
  left.rows[1].prop_1 = null;
  delete right.rows[1].notes;
  const pages = ok(b, l, r);
  assert.deepEqual(pages[1].db.rows[0], { ...left.rows[0], priority: "Low" });
  assert.equal(pages[1].db.rows[1].prop_1, null);
  assert.ok(!Object.hasOwn(pages[1].db.rows[1], "notes"));
});
test("same-cell conflicts identify the exact record and never expose the values in diagnostics", () => {
  const { b, l, r, left, right } = branches();
  left.rows[0].title = "Local";
  right.rows[0].title = "Remote";
  assert.deepEqual(conflict(b, l, r), {
    pageId: "db",
    rowId: "a",
    field: "title",
  });
  left.rows[0].title = right.rows[0].title;
  left.rows[0].tags = ["Red", "Green"];
  right.rows[0].tags = ["Blue"];
  conflict(b, l, r, "tags");
});
test("honour a remote reorder with edited local cells, or the reverse", () => {
  const { b, l, r, left, right } = branches();
  left.rows[0].title = "Alpha edited";
  right.rows.reverse();
  r.reverse();
  const pages = ok(b, l, r);
  assert.equal(pages[0].id, "db");
  assert.equal(pages[0].db.rows[1].title, "Alpha edited");
  assert.deepEqual(ok(b, r, l), pages);
});
test("unrelated insertions retain both sides in deterministic gaps", () => {
  const { b, l, r, left, right } = branches();
  left.rows.unshift({ id: "l1" }, { id: "l2" });
  left.rows.push({ id: "l3" });
  right.rows.unshift({ id: "r1" });
  right.rows.splice(2, 0, { id: "r2" });
  right.rows.push({ id: "r3" });
  l.push({ id: "p1", title: "One" });
  r.unshift({ id: "p2", title: "Two" });
  const result = ok(b, l, r);
  assert.deepEqual(
    result.map((p) => p.id),
    ["p2", "doc", "db", "p1"],
  );
  assert.deepEqual(
    result[2].db.rows.map((r) => r.id),
    ["r1", "l1", "l2", "a", "r2", "b", "r3", "l3"],
  );
});
test("refuse cross-reorders, replacement IDs, hidden pages and edited deletions", () => {
  {
    const { b, l, r, left, right } = branches();
    left.rows.reverse();
    right.rows.push({ id: "c" });
    conflict(b, l, r, "rows.order");
  }
  {
    const { b, l, r } = branches();
    b.push({ id: "p3" });
    l.push({ id: "p3" });
    r.unshift({ id: "p3" });
    l.reverse();
    conflict(b, l, r, "pages.order");
  }
  for (const action of ["replace", "deleted", "remove"]) {
    const { b, l, r, left, right } = branches();
    left.rows[0].title = "Draft";
    if (action === "replace") right.rows[0].id = "other";
    if (action === "deleted") right.rows[0].deleted = true;
    if (action === "remove") right.rows.shift();
    conflict(b, l, r, "deleted");
  }
  const { b, l, r } = branches();
  r.shift();
  l[0].title = "Draft";
  conflict(b, l, r, "deleted");
});
test("new IDs cannot collide, duplicate or impersonate prototypes", () => {
  for (const id of ["a", "", "__proto__", "prototype", "toString", 34]) {
    const { b, l, r, left } = branches();
    left.rows.push({ id });
    conflict(b, l, r, "id");
  }
  const { b, l, r, left, right } = branches();
  left.rows.push({ id: "new", title: "Alpha" });
  right.rows.push({ id: "new", title: "Beta" });
  conflict(b, l, r, "id");
});
test("permission, parent or trash changes are never collapsed into ordinary edits", () => {
  for (const field of [
    "parent",
    "sourceRow",
    "deleted",
    "role",
    "accessVersion",
    "acl",
  ]) {
    const { b, l, r } = branches();
    r[0][field] = "changed";
    l[1].title = "New name";
    conflict(b, l, r);
  }
});
test("saved view controls remain atomic and can accompany other people's row edits", () => {
  const { b, l, r, left, right } = branches();
  left.query = { rules: [{ key: "priority", op: "eq", value: "High" }] };
  left.savedViews = [{ id: "v", name: "Urgent" }];
  left.tableLayout = { widths: { title: 218 } };
  right.rows[0].priority = "High";
  const updated = ok(b, l, r)[1].db;
  assert.equal(updated.rows[0].priority, "High");
  assert.deepEqual(updated.tableLayout, left.tableLayout);
  right.view = "board";
  conflict(b, l, r, "view");
});
test("schema conversions and option changes conflict with concurrent writes in their database", () => {
  for (const update of [
    (db) => db.properties.pop(),
    (db) => (db.properties[0].type = "text"),
    (db) => (db.fieldOptions = { status: [{ name: "Done" }] }),
    (db) => (db.fieldAliases = { status: "prop_1" }),
  ]) {
    const { b, l, r, left, right } = branches();
    update(left);
    right.rows[0].prop_1 = 11;
    conflict(b, l, r, "schema");
  }
});
test("built-in and imported aliases cannot hide a concurrent update", () => {
  const { b, l, r, left, right } = branches();
  for (const pages of [b, l, r]) {
    pages[1].db.fieldAliases = { status: "prop_2" };
    pages[1].db.rows[0].prop_2 = "To do";
  }
  left.rows[0].status = "In progress";
  right.rows[0].prop_2 = "Done";
  conflict(b, l, r, "status");
});
test("preserve rich block markup and regenerate the searchable plain text for cards", () => {
  const { b, l, r, left, right } = branches();
  const first = '<p data-ink="green"><b>Started &amp; reviewed</b></p>';
  const last = '<p><a href="https://example.test/a?x=a>b">Note</a></p>';
  l[0].html = left.rows[0].notesHTML = first + "<p>Second</p>";
  r[0].html = right.rows[0].notesHTML = "<p>First</p>" + last;
  for (const db of [left, right])
    db.rows[0].notes = rowContentText(db.rows[0].notesHTML);
  const pages = ok(b, l, r);
  assert.equal(pages[0].html, first + last);
  assert.equal(pages[1].db.rows[0].notesHTML, first + last);
  assert.equal(pages[1].db.rows[0].notes, rowContentText(first + last));
});
test("void tags, lists and tables remain whole editor blocks", () => {
  const { b, l, r } = branches();
  const first =
    '<ul><li data-task="true"><input type="checkbox" disabled>Review</li></ul>';
  const last = "<table><tbody><tr><td>12<br>items</td></tr></tbody></table>";
  for (const p of [b, l, r]) p[0].html = first + "<hr>" + last;
  l[0].html = l[0].html.replace("disabled", "checked disabled");
  r[0].html = r[0].html.replace("12", "22");
  assert.equal(ok(b, l, r)[0].html, l[0].html.replace("12", "22"));
});
test("no positional guessing for same block edits, insertions, moves or unsafe/invalid markup", () => {
  for (const local of [
    "<p>Other</p><p>Changed</p>",
    "<p>Other</p><p>Second</p><p>Third</p>",
    "<p>Second</p><p>First</p>",
    "<p><b>Other</p><p>Second</p>",
    "<script>ignored()</script><p>Second</p>",
    "plain<p>Other</p><p>Second</p>",
  ]) {
    const { b, l, r } = branches();
    l[0].html = local;
    r[0].html = "<p>First</p><p>Edited</p>";
    conflict(b, l, r, "html");
  }
});
test("plain text and HTML projections cannot overwrite one another", () => {
  const { b, l, r, left, right } = branches();
  left.rows[0].notesHTML = "<p>Edited</p><p>Second</p>";
  right.rows[0].notes = "External update";
  delete right.rows[0].notesHTML;
  conflict(b, l, r, "notesHTML");
  right.rows[0].notesHTML = "<p>First</p><p>Other</p>";
  conflict(b, l, r, "notesHTML");
});
test("an independently edited subpage cannot outlive a concurrently deleted source card", () => {
  const { b, l, r, right } = branches();
  for (const pages of [b, l, r])
    pages.push({ id: "sub", parent: "db", sourceRow: "a", title: "Old title" });
  l[2].title = "New title";
  right.rows.shift();
  assert.deepEqual(conflict(b, l, r), {
    pageId: "db",
    rowId: "a",
    field: "deleted",
  });
});
test("converting a legacy import to editor HTML is atomic with setting its source marker", () => {
  const { b, l, r } = branches();
  for (const pages of [b, l, r])
    pages[0] = { id: "doc", title: "Old", html: "", sourceText: "Imported" };
  l[0].html = "<p>Edited</p>";
  delete l[0].sourceText;
  l[0].atlasBlocks = true;
  r[0].title = "Renamed";
  const merged = ok(b, l, r);
  assert.deepEqual(merged[0], { ...l[0], title: "Renamed" });
  r[0].sourceText = "Another import";
  conflict(b, l, r, "html");
});
test("a wide database retains every unmodified field and row on a same-card merge", () => {
  const fields = Array.from({ length: 40 }, (_, i) => ({
    id: "col_" + i,
    type: "number",
    name: "Field " + i,
  }));
  const rows = Array.from({ length: 320 }, (_, i) => ({
    id: "item" + i,
    title: "Item " + i,
    ...Object.fromEntries(fields.map((f, j) => [f.id, 100 * i + j])),
  }));
  const b = [{ id: "list", title: "Wide", db: { properties: fields, rows } }];
  const l = structuredClone(b),
    r = structuredClone(b);
  l[0].db.rows[250].col_0 = 0;
  r[0].db.rows[250].col_39 = 98;
  const expected = structuredClone(r);
  expected[0].db.rows[250].col_0 = 0;
  assert.deepEqual(ok(b, l, r), expected);
});
