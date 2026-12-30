import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

function setup(mode = "", lang = "en") {
  const w = { document: { documentElement: {} } };
  w.window = w;
  for (const name of [
    "i18n",
    "i18n-db",
    "i18n-record-templates",
    "clean",
    "row-content",
    "record-templates",
  ])
    runInNewContext(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
      w,
    );
  w.AtlasI18n.use(lang, false);
  const fields = {
    phase: "select",
    tags: "multi_select",
    amount: "number",
    done: "checkbox",
    person: "person",
    due: "date",
    url: "url",
    id: "text",
    thread: "text",
    history: "text",
    trackingId: "text",
    permissions: "text",
    attachments: "text",
    sourceId: "text",
    constructor: "text",
  };
  const db = {
    properties: Object.keys(fields).map((id) => ({
      id,
      name: id,
      options: [{ name: "A" }, { name: "B" }],
    })),
  };
  const state = { writes: 0, pops: 0, input: {}, msg: {}, checked: [] };
  const mod = w.AtlasTemplates.create({
    db,
    ro: mode === "ro",
    schemaLocked: !!mode,
    opts: { imported: true },
    uid: () => "saved",
    columns: () => Object.keys(fields),
    field: (k) => db.properties.find((p) => p.id === k),
    fieldType: (k) => fields[k],
    fieldName: (k) => k,
    optionLabel: (_, v) => v,
    display: (v) => v,
    yes: Boolean,
    tr: w.AtlasI18n.t,
    locale: w.AtlasI18n.locale,
    esc: (s) => String(s).replaceAll("<", "&lt;"),
    back: (s) => s,
    divider: "",
    navItem: (attr, icon, title) => attr + title,
    popup() {
      state.pops++;
    },
    closeMenu() {},
    paintMenu(html, back, click) {
      state.html = html;
      state.back = back;
      state.click = click;
      state.checked = [...html.matchAll(/data-rt-key="([^"]+)" checked/g)].map(
        ([, rtKey]) => ({ dataset: { rtKey } }),
      );
    },
    pop: {
      querySelector: (s) => (s === "[data-rt-name]" ? state.input : state.msg),
      querySelectorAll: () => state.checked,
    },
    notify: () => state.writes++,
    draw() {},
    addTemplate: (v) => (state.created = v),
    bodyText: (r) => r.notes,
  });
  const press = (key, value = "") => state.click({ [key]: value });
  const open = (id) => {
    mod.menu({});
    press("rtItem", id);
  };
  return { state, mod, db, fields, press, open };
}
const row = {
  id: "secret",
  title: "Old name",
  notesHTML:
    '<h2>Brief</h2><p><strong onclick="bad()">Plan</strong></p><img src="/media/secret"><a data-file="secret" href="/media/secret">secret</a><script>secret</script>',
  emoji: "★",
  background: "green",
  tags: ["A", "B", "stale"],
  phase: "A",
  amount: 0,
  done: false,
  person: "Someone",
  due: "2026-01-02",
  url: "https://example.test/secret",
  thread: "secret",
  attachments: "secret",
  sourceId: "secret",
  history: "secret",
  trackingId: "secret",
  permissions: "secret",
  constructor: "secret",
};
function save({ state, mod, press }) {
  mod.saveFrom({}, row);
  assert.equal(state.writes, 0);
  state.input.value = "Weekly";
  press("rtSave");
  assert.equal(state.writes, 1);
}
test("save, use, default, rename, delete and scoped data", () => {
  const env = setup(),
    { state, mod, db, press, open } = env;
  save(env);
  assert.doesNotMatch(
    JSON.stringify(db.templates),
    /secret|Old name|onclick|stale|Someone|2026-/,
  );
  open("saved");
  press("rtDefault");
  assert.equal(db.defaultTemplate, "saved");
  const x = mod.defaults();
  assert.equal(x.amount, 0);
  assert.equal(x.done, false);
  assert.equal(x.background, "green");
  assert.equal(x.emoji, "★");
  assert.match(x.notesHTML, /<strong>Plan<\/strong>/);
  x.tags.pop();
  open("saved");
  press("rtUse");
  assert.equal(state.created.tags.length, 2);
  open("saved");
  press("rtRename");
  state.input.value = "Next";
  press("rtSave");
  assert.equal(db.templates[0].name, "Next");
  open("saved");
  press("rtRemove");
  assert.equal(db.templates.length, 1);
  state.back();
  press("rtRemove");
  press("rtConfirm");
  assert.equal(db.templates.length, 0);
  assert.equal(db.defaultTemplate, undefined);
});
test("schema migrations and revalidation on read", () => {
  const env = setup(),
    { mod, db, fields, state } = env;
  save(env);
  db.defaultTemplate = "saved";
  fields.amount = "text";
  delete fields.done;
  db.properties.find((x) => x.id === "phase").options.shift();
  const x = mod.defaults();
  assert.equal(x.amount, undefined);
  assert.equal(x.done, undefined);
  assert.equal(x.phase, undefined);
  mod.renameOption("tags", "A", "B");
  assert.equal(mod.defaults().tags.join(), "B");
  mod.renameOption("tags", "B", "");
  assert.equal(mod.defaults().tags, undefined);
  mod.removeField("phase");
  assert.equal(db.templates[0].values.phase, undefined);
  assert.equal(state.writes, 1);
});
test("read-only users cannot apply or save, content editors can only apply", () => {
  const a = setup("ro");
  a.mod.menu({});
  a.mod.saveFrom({}, row);
  assert.equal(a.state.pops, 0);
  const b = setup("content");
  b.mod.saveFrom({}, row);
  assert.equal(b.state.pops, 0);
  b.open("starter-meeting");
  assert.doesNotMatch(b.state.html, /data-rt-(?:default|rename|remove)/);
  b.press("rtDefault");
  b.press("rtUse");
  assert.equal(b.state.writes, 0);
  assert.match(b.state.created.notes, /Agenda/);
});
test("starter content follows the current locale, explicit blank bypasses the default", () => {
  for (const [lang, heading] of [
    ["en", "Agenda"],
    ["fr", "Ordre du jour"],
    ["es", "Orden del día"],
  ]) {
    const { open, mod, press, state, db } = setup("", lang);
    open("starter-meeting");
    press("rtDefault");
    assert.equal(mod.defaults().notes.split("\n")[0], heading);
    press("rtBlank");
    assert.equal(Object.keys(state.created).length, 0);
    open("starter-meeting");
    press("rtDefault");
    assert.equal(db.defaultTemplate, undefined);
  }
});
