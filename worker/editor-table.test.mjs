import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Run with jsdom available on NODE_PATH. Keep the editor dependency-free.
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const tableTest = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );
const html =
  '<p>Intro</p><table data-bg="blue"><caption>Title</caption><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td><strong>C</strong></td><td>D</td></tr><tr><td>E</td><td>F</td></tr></tbody></table><p>End</p>';
function setup(t, markup = html, readonly = false, lang = "en") {
  const { window: w } = new JSDOM('<main><div id="host"></div></main>', {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://example.test",
  });
  t.after(() => w.close());
  const d = w.document,
    host = d.getElementById("host");
  if (!("contentEditable" in w.HTMLElement.prototype))
    Object.defineProperty(w.HTMLElement.prototype, "contentEditable", {
      set(value) {
        this.setAttribute("contenteditable", value);
        this.tabIndex = 0;
      },
      get() {
        return this.getAttribute("contenteditable");
      },
    });
  w.HTMLElement.prototype.scrollIntoView = () => {};
  for (const name of ["i18n", "i18n-editor", "editor"])
    w.eval(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    );
  w.AtlasI18n.use(lang);
  const changes = [];
  const editor = w.renderEditor(host, markup, {
    readonly,
    change: (v) => changes.push(v),
  });
  const q = (s) => host.querySelector(s),
    cell = (y, x) => q("table").rows[y].cells[x];
  function key(key, init = {}) {
    const e = new w.KeyboardEvent("keydown", {
      key,
      bubbles: true,
      cancelable: true,
      ...init,
    });
    d.activeElement.dispatchEvent(e);
    return e.defaultPrevented;
  }
  function focus(y, x, end = true) {
    const el = cell(y, x);
    el.focus();
    const range = d.createRange();
    range.selectNodeContents(el);
    range.collapse(!end);
    w.getSelection().removeAllRanges();
    w.getSelection().addRange(range);
  }
  function click(name) {
    const button = q('.ne-pop button[aria-label="' + name + '"]');
    assert.ok(button, name + " missing in " + q(".ne-pop")?.textContent);
    button.click();
  }
  function choose(y, x, ...actions) {
    focus(y, x);
    q(".ne-table-action").click();
    actions.forEach(click);
  }
  const values = () =>
    [...q("table").rows].map((r) =>
      [...r.cells].map((c) => c.textContent).join("|"),
    );
  return {
    w,
    d,
    host,
    q,
    editor,
    cell,
    focus,
    key,
    click,
    choose,
    values,
    changes,
  };
}
tableTest(
  "Rows, columns and headers keep rich content, captions, tints and surrounding blocks",
  (t) => {
    const { q, cell, choose, values, editor, changes } = setup(t);
    choose(1, 0, "Row 2", "Insert above");
    assert.deepEqual(values(), ["A|B", "|", "C|D", "E|F"]);
    choose(2, 0, "Row 3", "Duplicate row");
    choose(2, 0, "Row 3", "Move down");
    choose(2, 0, "Column 1", "Duplicate column");
    choose(2, 2, "Column 3", "Move left");
    assert.deepEqual(values(), ["A|B|A", "||", "C|D|C", "C|D|C", "E|F|E"]);
    choose(2, 0, "Header column");
    assert.equal(cell(2, 0).tagName, "TH");
    assert.equal(cell(2, 0).scope, "row");
    choose(2, 0, "Header row");
    assert.equal(cell(0, 1).tagName, "TD");
    assert.equal(cell(0, 0).tagName, "TH");
    choose(0, 0, "Column 1", "Insert left");
    assert.equal(cell(0, 0).tagName, "TH");
    assert.equal(cell(0, 1).tagName, "TD");
    choose(1, 0, "Row 2", "Delete row");
    assert.equal(q("table").querySelectorAll("strong").length, 4);
    assert.match(
      editor.getHTML(),
      /^<p>Intro<\/p><table data-bg="blue"><caption>Title<\/caption>/,
    );
    assert.match(editor.getHTML(), /<\/table><p>End<\/p>$/);
    assert.doesNotMatch(
      editor.getHTML(),
      /contenteditable|ne-table-action|aria-label|tabindex|button/,
    );
    assert.equal(changes.length, 9);
  },
);
tableTest(
  "Undo, redo, guarded native undo and keyboard range navigation",
  (t) => {
    const { w, d, q, focus, key, click, cell, values, choose, editor } =
      setup(t);
    const initial = editor.getHTML();
    focus(1, 0);
    assert.equal(key("ArrowRight"), true);
    assert.equal(d.activeElement, cell(1, 1));
    assert.equal(key("ArrowUp"), true);
    assert.equal(d.activeElement, cell(0, 1));
    assert.equal(key("F10", { shiftKey: true }), true);
    key("ArrowRight");
    assert.ok(q(".ne-return"));
    key("ArrowLeft");
    click("Column 2");
    click("Delete column");
    assert.deepEqual(values(), ["A", "C", "E"]);
    assert.ok(key("z", { ctrlKey: true }));
    assert.equal(editor.getHTML(), initial);
    assert.ok(key("z", { metaKey: true, shiftKey: true }));
    assert.deepEqual(values(), ["A", "C", "E"]);
    choose(1, 0, "Undo table edit");
    focus(2, 1);
    assert.ok(key("Tab"));
    assert.deepEqual(values(), ["A|B", "C|D", "E|F", "|"]);
    assert.equal(d.activeElement, cell(3, 0));
    cell(3, 0).textContent = "later";
    cell(3, 0).dispatchEvent(new w.Event("input", { bubbles: true }));
    assert.equal(key("z", { ctrlKey: true }), false);
    assert.match(editor.getHTML(), /later/);
  },
);
tableTest("Single cell, translated actions, and sanitized input", (t) => {
  const { choose, q, editor, click } = setup(
    t,
    '<table><tr><td onclick="bad()">Hello<script>bad()</script></td></tr></table>',
    false,
    "es",
  );
  choose(0, 0, "Fila 1");
  assert.equal(q('button[aria-label="Eliminar fila"]'), null);
  click("Insertar debajo");
  choose(0, 0, "Columna 1", "Insertar a la derecha");
  assert.equal(q("table").rows.length, 2);
  assert.equal(q("table").rows[1].cells.length, 2);
  assert.doesNotMatch(editor.getHTML(), /onclick|bad|script/);
});
tableTest(
  "Readonly tables and complex imports never expose structural actions",
  (t) => {
    const ro = setup(t, html, true);
    assert.equal(ro.q("button,[contenteditable=true]"), null);
    const merged = setup(
      t,
      '<table><tr><td colspan="2">AB</td></tr><tr><td>C</td><td>D</td></tr></table>',
    );
    assert.equal(merged.q(".ne-table-action"), null);
    merged.q(".ne-grip").click();
    assert.equal(merged.q('button[aria-label="Add row"]'), null);
    assert.match(merged.editor.getHTML(), /colspan="2"/);
  },
);

tableTest(
  "Imported header group stays aligned through moves, insertion, deletion and undo",
  (t) => {
    const { q, choose, values, key, cell } = setup(t);
    choose(0, 0, "Row 1", "Insert above");
    assert.deepEqual(values(), ["|", "A|B", "C|D", "E|F"]);
    assert.equal(q("thead").rows.length, 1);
    assert.equal(q("tbody").rows[0].cells[0].tagName, "TD");
    choose(0, 0, "Row 1", "Delete row");
    assert.equal(q("thead").rows[0].textContent, "AB");
    choose(0, 0, "Row 1", "Move down");
    assert.deepEqual(values(), ["C|D", "A|B", "E|F"]);
    assert.equal(q("thead").rows[0].textContent, "CD");
    assert.equal(cell(0, 0).tagName, "TH");
    choose(0, 0, "Header row");
    assert.equal(q("thead"), null);
    assert.equal(q("tbody").rows.length, 3);
    assert.ok(key("z", { ctrlKey: true }));
    assert.equal(q("thead").rows[0].textContent, "CD");
  },
);
tableTest("Single-dimension headers and mobile undo stay independent", (t) => {
  const { q, choose, cell, w, values, editor } = setup(
    t,
    "<table><tr><td>First</td><td>Last</td></tr></table>",
  );
  choose(0, 0, "Header column");
  choose(0, 0, "Header row");
  choose(0, 1, "Row 1", "Duplicate row");
  assert.equal(cell(1, 0).scope, "row");
  assert.equal(cell(1, 1).tagName, "TD");
  choose(1, 1, "Column 2", "Delete column");
  cell(1, 0).dispatchEvent(
    new w.InputEvent("beforeinput", {
      inputType: "historyUndo",
      bubbles: true,
      cancelable: true,
    }),
  );
  assert.deepEqual(values(), ["First|Last", "First|Last"]);
  assert.match(editor.getHTML(), /scope="row"/);
  assert.equal(q("table").rows[0].cells[1].scope, "col");
});
