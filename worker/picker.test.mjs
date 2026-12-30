import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

// The same renderer supplies values in board, list, table and record views.
const window = {};
runInNewContext(
  readFileSync(new URL("./ui/picker.js", import.meta.url), "utf-8"),
  { window },
);
const { display, tag } = window.AtlasPicker;

test("trusted palette, escaped option names and status dot", () => {
  const name = 'Urgent" onclick="document.write(1)"><script>alert(1)</script>';
  const badge = tag(name, 'blue" data-c="unsafe', "status");
  assert.doesNotMatch(badge, /<script>| onclick="| data-c="/);
  assert.match(badge, /&lt;script&gt;/);
  assert.match(badge, /ap-tag-status/);
  assert.match(badge, /<i><\/i>/);
  assert.match(display({ type: "status" }, "Terminé"), /data-color="green"/);
  assert.match(
    display(
      { type: "status", options: [{ name: "Terminé", color: "purple" }] },
      "Terminé",
    ),
    /data-color="purple"/,
  );
  assert.equal(tag("", "red"), "");
});

test("supports stored arrays, string lists and imported multi-select JSON", () => {
  const options = [
    { name: "R&D", color: "blue" },
    { name: "A,B", color: "gray" },
  ];
  const field = { type: "multi_select", options };
  const chips = display(field, ["R&D", "A,B"]);
  assert.match(chips, /R&amp;D/);
  assert.match(chips, /data-color="gray"/);
  assert.equal(display(field, '["R&D","A,B","R&D"]'), chips);
  assert.equal(display(field, "A,B"), display(field, ["A,B"]));
  assert.equal(display(field, "Design, QA"), display(field, ["Design", "QA"]));
  assert.equal(display(field, []), "");
});

test("calendar dates retain local civil day and optional times on both ends", () => {
  const field = { type: "date" };
  assert.match(display(field, "2024-02-29"), /29 févr\. 2024/);
  assert.match(
    display(field, "2026-03-29T01:30/2026-03-29T03:30"),
    /29 mars 2026 · 01:30 → 03:30/,
  );
  assert.match(
    display({ type: "datetime" }, "2026-12-31T23:15/2027-01-01T00:15"),
    /31 déc\. 2026 · 23:15 → 1 janv\. 2027 · 00:15/,
  );
  assert.equal(display(field, "2025-02-29"), "2025-02-29");
  assert.equal(display(field, "<gone>"), "&lt;gone&gt;");
  assert.equal(display(field, null), "");
});

test("person names and both checkbox states", () => {
  assert.match(display({ type: "person" }, "Anne Martin"), />AM<\/i>/);
  assert.doesNotMatch(display({ type: "person" }, "<img src=x>"), /<img/);
  for (const on of [true, 1, "1", "true", "__YES__"])
    assert.match(display({ type: "checkbox" }, on), /data-checked="true"/);
  for (const off of [false, null, 0, "0", "false", "__NO__"])
    assert.match(display({ type: "checkbox" }, off), /data-checked="false"/);
});
