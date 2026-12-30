import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const code = [
  "i18n",
  "i18n-app",
  "i18n-db",
  "i18n-picker",
  "i18n-calendar-view",
  "calendar-view",
]
  .map((name) =>
    readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
  )
  .join("\n");
class Today extends Date {
  constructor(...args) {
    if (args.length) super(...args);
    else super(2024, 1, 29, 23, 55);
  }
}
const escaped = (value) =>
  String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll('"', "&quot;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
function setup(extra = {}, lang = "en") {
  const w = { document: { documentElement: {} }, Date: Today, AbortController };
  w.window = w;
  runInNewContext(code, w);
  const i = w.AtlasI18n;
  i.use(lang, false);
  const db = { view: "calendar", rows: [] },
    calls = [],
    events = new EventTarget();
  let select;
  const ctx = {
    el: { querySelector: (s) => (s === ".atlas-calendar" ? events : null) },
    db,
    locale: i.locale,
    tr: i.t,
    esc: escaped,
    svg: () => "",
    columns: () => ["due", "when", "text"],
    fieldType: (k) => ({ due: "date", when: "datetime", text: "text" })[k],
    fieldName: (k) => (k === "due" ? i.t("Échéance") : "Meeting"),
    display: (t) => t,
    bodyText: (r) => r.body,
    rowClass: () => "",
    tone: () => "ndb-tint-blue",
    iconButton: (attributes, icon, name) =>
      "<button " + attributes + ' title="' + escaped(name) + '"></button>',
    isLocal: () => false,
    draw: () => calls.push("draw"),
    notify: () => calls.push("notify"),
    popup: () => {},
    chooser: () => "",
    back: () => "",
    divider: "",
    typeIcon: () => "",
    closeMenu: () => {},
    paintMenu: (html, parent, callback) => {
      select = callback;
    },
    openRow: (id) => calls.push(["open", id]),
    addDated: (k, date) => calls.push(["add", k, date]),
    ...extra,
  };
  const calendar = w.AtlasCalendar.create(ctx);
  function event(type, dataset, closest = {}) {
    const e = new Event(type, { cancelable: true });
    const target = {
      dataset,
      classList: { add() {}, remove() {} },
      closest: (selector) => closest[selector] ?? target,
    };
    Object.defineProperty(e, "target", { value: target });
    e.dataTransfer = { setData() {} };
    events.dispatchEvent(e);
  }
  return {
    api: w.AtlasCalendar,
    ctx,
    db,
    calls,
    calendar,
    event,
    menuAction: (data) => select(data),
    settings: (data) => {
      calendar.settingsMenu(null);
      select(data);
    },
  };
}
test("civil date validation, leap year and DST-safe shifting with original range and time", () => {
  const {
    api: { parse, shift },
  } = setup();
  assert.ok(parse("2024-02-29"));
  for (const invalid of [
    "",
    "2023-02-29",
    "2024-04-31",
    "2024-01-01T24:00",
    "2024-02-15/2024-02-02",
    "2024-02-01T10:00/2024-02-01T09:00",
    "2024-01-01/",
    "<img>",
  ])
    assert.equal(parse(invalid), null);
  assert.equal(
    shift("2024-03-30T09:00/2024-04-01T18:45", "2024-03-31", "2024-04-01"),
    "2024-03-31T09:00/2024-04-02T18:45",
  );
  assert.equal(
    shift("2024-12-31T23:15:00.000+01:00", "2024-12-31", "2025-01-01"),
    "2025-01-01T23:15:00.000+01:00",
  );
  assert.equal(
    shift("2024-02-28/2024-02-29", "2024-02-28", "9999-12-31"),
    null,
  );
  assert.equal(shift("2024-01-01", "2024-02-29", "2024-04-01"), null);
  assert.equal(shift("", "", "2024-02-29"), "2024-02-29");
});
test("date range is clipped to the month grid, records sorted and escaped, undated last", () => {
  const { calendar, db, calls } = setup();
  db.rows = [
    { id: "unknown", due: "invalid" },
    {
      id: 'x" onfocus="no',
      title: "<img src=x>",
      body: "<script>",
      due: "2024-02-29T11:00",
    },
    { id: "a", due: "2024-02-29" },
    { id: "many", due: "1000-01-01/9999-12-31" },
    { id: "b", due: "2024-02-29T15:00" },
  ];
  const html = calendar.render(db.rows);
  assert.equal(html.match(/data-ac-date=/g).length, 35);
  assert.match(html, /data-ac-date="2024-01-29"/);
  assert.match(html, /data-ac-date="2024-03-03"/);
  assert.match(html, /data-ac-overflow="2024-02-29"/);
  assert.match(html, /data-ac-inbox/);
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img|<script| onfocus="no/);
  assert.deepEqual(
    Array.from(calendar.order(), (r) => r.id),
    ["many", "a", db.rows[1].id, "b", "unknown"],
  );
  assert.deepEqual(calls, []);
});
test("choosing a date field or week start obeys local and shared view permissions", () => {
  for (const [extra, edits] of [
    [{}, 2],
    [{ isLocal: () => true }, 0],
    [{ ro: true }, 0],
    [{ schemaLocked: true }, 0],
  ]) {
    const { calendar, db, calls, settings } = setup(extra);
    settings({ acField: "text" });
    settings({ acWeek: "4" });
    assert.equal(calls.length, 0);
    settings({ acField: "when" });
    settings({ acWeek: "0" });
    assert.equal(calendar.selected().key, "when");
    assert.equal(db.calendarWeekStart, 0);
    assert.match(
      calendar.render([{ id: "a", when: "2024-02-12" }]),
      /data-ac-date="2024-01-28"/,
    );
    assert.equal(calls.filter((v) => v === "notify").length, edits);
    db.calendarField = "deleted";
    assert.equal(calendar.selected().key, "due");
  }
});
test("month navigation, active day, agenda, add and open are session local", () => {
  const { calendar, db, event, calls } = setup();
  db.rows = [{ id: "a", title: "Later", due: "2025-01-05" }];
  calendar.attach(db.rows);
  assert.equal(calendar.selected().iso, "2024-02-29");
  assert.match(calendar.render(db.rows), /data-ac-jump="2025-01-05"/);
  event("click", { acNav: "1" });
  assert.equal(calendar.selected().iso, "2024-03-29");
  event("click", { acNav: "0" });
  assert.equal(calendar.selected().iso, "2024-02-29");
  event("click", { acDate: "2024-02-05" });
  assert.equal(calendar.selected().iso, "2024-02-05");
  event("click", { acNew: "2024-02-05" });
  event("click", { acRecord: "a" });
  assert.deepEqual(calls, [
    "draw",
    "draw",
    "draw",
    ["add", "due", "2024-02-05"],
    ["open", "a"],
  ]);
  calendar.cleanup();
  event("click", { acRecord: "a" });
  assert.equal(calls.length, 5);
});
test("read-only access can open cards without adding, scheduling or moving them", () => {
  const { calendar, db, event, calls } = setup({ ro: true });
  db.rows = [{ id: "a", due: "2024-02-09" }];
  assert.doesNotMatch(calendar.render(db.rows), /data-ac-new|draggable="true"/);
  calendar.attach(db.rows);
  event("click", { acRecord: "a" });
  event("click", { acNew: "2024-02-08" });
  event("dragstart", { acRecord: "a", acOrigin: "2024-02-09" });
  event("drop", { acDate: "2024-02-10" });
  assert.deepEqual(calls, [["open", "a"]]);
  assert.equal(db.rows[0].due, "2024-02-09");
});
test("only an internal, current drag updates the selected field, preserving range", () => {
  const { calendar, db, event, calls } = setup({ schemaLocked: true });
  db.calendarField = "when";
  db.rows = [
    { id: "a", due: "2024-02-09", when: "2024-02-09T15:00/2024-02-10T16:30" },
  ];
  calendar.attach(db.rows);
  event("drop", { acDate: "2024-02-11" });
  assert.deepEqual(calls, []);
  event("dragstart", { acRecord: "a", acOrigin: "2024-02-10" });
  event("drop", { acDate: "2024-02-11" });
  assert.equal(db.rows[0].due, "2024-02-09");
  assert.equal(db.rows[0].when, "2024-02-10T15:00/2024-02-11T16:30");
  event("dragstart", { acRecord: "a", acOrigin: "2024-02-10" });
  db.rows[0].when = "2024-02-12";
  event("drop", { acDate: "2024-02-11" });
  assert.equal(db.rows[0].when, "2024-02-12");
  assert.deepEqual(calls, ["notify", "draw"]);
});
test("calendar dates and controls follow each application language", () => {
  for (const [lang, month, label] of [
    ["en", "February", "Unscheduled"],
    ["es", "febrero", "Sin fecha"],
    ["fr", "février", "Sans date"],
  ]) {
    const { calendar } = setup({}, lang);
    const html = calendar.render([{ id: "a", due: "" }]);
    assert.ok(html.includes(month) && html.includes(label));
  }
});

test("month picker changes year and clamps leap days without writing preferences", () => {
  const { calendar, db, calls, event, menuAction } = setup();
  calendar.attach(db.rows);
  event("click", { acMonths: "" });
  menuAction({ acYear: "1" });
  menuAction({ acMonth: "1" });
  assert.equal(calendar.selected().iso, "2025-02-28");
  assert.deepEqual(calls, ["draw"]);
});
