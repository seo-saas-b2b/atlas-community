import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const check = (name, fn) =>
  test(name, { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" }, fn);

function setup(t, html, readonly = false) {
  const { window: w } = new JSDOM('<main><div id="host"></div></main>', {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://editor.test",
  });
  t.after(() => w.close());
  const d = w.document,
    host = d.querySelector("#host");
  if (!("contentEditable" in w.HTMLElement.prototype)) {
    Object.defineProperty(w.HTMLElement.prototype, "contentEditable", {
      set(value) {
        this.setAttribute("contenteditable", value);
        this.tabIndex = 0;
      },
      get() {
        return this.getAttribute("contenteditable");
      },
    });
  }
  w.HTMLElement.prototype.scrollIntoView = () => {};
  w.Range.prototype.getBoundingClientRect = () => ({ top: 0, bottom: 20, height: 20 });
  for (const name of ["i18n", "i18n-editor", "block-clipboard", "editor"])
    w.eval(readFileSync(new URL(`./ui/${name}.js`, import.meta.url), "utf8"));
  w.AtlasI18n.use("en");
  const changes = [];
  const editor = w.renderEditor(host, html, { readonly, change: (value) => changes.push(value) });
  const q = (selector) => host.querySelector(selector);
  const rows = [...host.querySelectorAll(".ne-blocks > .ne-row")];
  const marked = () => [...host.querySelectorAll("[data-block-selected]")];
  const grip = (row) => row.querySelector(":scope > .ne-row-tools > .ne-grip");
  const key = (key, init = {}) =>
    d.activeElement.dispatchEvent(new w.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...init }));
  function clipboard(event, data = new Map()) {
    const e = new w.Event(event, { bubbles: true, cancelable: true });
    Object.defineProperty(e, "clipboardData", {
      value: { getData: (type) => data.get(type) || "", setData: (type, value) => data.set(type, value) },
    });
    d.activeElement.dispatchEvent(e);
    assert.ok(e.defaultPrevented);
    return data;
  }
  return { w, d, q, rows, marked, grip, key, editor, changes, clipboard };
}

check("Handle selection extends and contracts in either direction without changing the document", (t) => {
  const { w, d, q, rows, marked, grip, key, editor, changes } = setup(t, "<h2>First</h2><p>Second</p><hr><p>Fourth</p>");
  const initial = editor.getHTML();
  grip(rows[1]).click();
  assert.deepEqual(marked(), [rows[1]]);
  assert.equal(q(".ne-pop").hidden, false);
  key("ArrowDown", { shiftKey: true });
  assert.deepEqual(marked(), rows.slice(1, 3));
  key("ArrowUp", { shiftKey: true });
  key("ArrowUp", { shiftKey: true });
  assert.deepEqual(marked(), rows.slice(0, 2));
  grip(rows[3]).dispatchEvent(new w.MouseEvent("click", { bubbles: true, shiftKey: true }));
  assert.deepEqual(marked(), rows.slice(1));
  assert.equal(editor.getHTML(), initial);
  assert.deepEqual(changes, []);
  key("Escape");
  assert.deepEqual(marked(), []);
  assert.equal(d.activeElement, rows[3].body);
  assert.ok(w.getSelection().isCollapsed);
});

check("Cross-block native selections promote only when the boundary rows are complete", (t) => {
  const { w, d, rows, marked, key } = setup(t, "<h2><em>First</em></h2><hr><p>Third</p>");
  const first = rows[0].body.querySelector("em").firstChild,
    last = rows[2].body.firstChild;
  rows[0].body.focus();
  const native = w.getSelection();
  native.setBaseAndExtent(first, 1, last, last.length);
  d.dispatchEvent(new w.Event("selectionchange"));
  assert.deepEqual(marked(), []);
  assert.equal(native.toString(), "irstThird");
  native.setBaseAndExtent(last, last.length, first, 0);
  d.dispatchEvent(new w.Event("selectionchange"));
  assert.deepEqual(marked(), rows);
  assert.ok(native.isCollapsed);
  key("ArrowDown", { shiftKey: true });
  assert.deepEqual(marked(), rows.slice(1));
});

check("A second Select All promotes native paragraph text, and a third selects sibling blocks", (t) => {
  const { w, d, rows, marked, key } = setup(t, "<p>First</p><p><strong>Second</strong> row</p><p>Third</p>");
  const body = rows[1].body;
  body.focus();
  const native = w.getSelection(), range = d.createRange();
  range.selectNodeContents(body);
  range.collapse(true);
  native.addRange(range);
  assert.equal(key("a", { ctrlKey: true }), true);
  assert.deepEqual(marked(), []);
  range.selectNodeContents(body);
  native.removeAllRanges();
  native.addRange(range);
  assert.equal(native.toString(), "Second row");
  assert.equal(key("a", { ctrlKey: true }), false);
  assert.deepEqual(marked(), [rows[1]]);
  assert.equal(key("a", { ctrlKey: true }), false);
  assert.deepEqual(marked(), rows);
});

check("Clipboard cut and paste move rich blocks in a single change per edit", (t) => {
  const { rows, grip, key, marked, clipboard, editor, changes } = setup(t,
    '<h2><em>Title</em></h2><ul><li data-task="true"><input type="checkbox" checked>Finish</li></ul><p>Destination</p>',
  );
  grip(rows[0]).click();
  key("ArrowDown", { shiftKey: true });
  const data = clipboard("copy");
  assert.equal(data.get("text/plain"), "Title\n- [x] Finish");
  assert.match(data.get("text/html"), /<h2><em>Title<\/em><\/h2>/);
  assert.doesNotMatch(data.get("text/html"), /data-block-selected|ne-row/);
  assert.deepEqual(marked(), rows.slice(0, 2));
  clipboard("cut");
  assert.equal(editor.getHTML(), "<p>Destination</p>");
  grip(rows[2]).click();
  clipboard("paste", data);
  assert.match(editor.getHTML(), /^<h2><em>Title<\/em><\/h2><ul><li data-task="true"><input type="checkbox" checked disabled>Finish<\/li><\/ul>$/);
  assert.deepEqual(marked(), []);
  assert.equal(changes.length, 2);
});

check("Range deletion keeps empty columns editable, and a cross-column range includes the layout once", (t) => {
  const { w, q, rows, grip, key, marked, editor } = setup(t,
    '<p>Intro</p><div data-columns="2"><div data-column="true"><p>Left one</p><p>Left two</p></div><div data-column="true"><p>Right</p></div></div><p>End</p>',
  );
  const left = q(".ne-column"), right = left.nextElementSibling;
  grip(left.firstElementChild).click();
  key("ArrowDown", { shiftKey: true });
  assert.deepEqual(marked(), [...left.children]);
  key("Backspace");
  assert.equal(left.children.length, 1);
  assert.ok(left.firstElementChild.body.matches('[contenteditable="true"]'));
  grip(left.firstElementChild).click();
  grip(right.firstElementChild).dispatchEvent(new w.MouseEvent("click", { bubbles: true, shiftKey: true }));
  assert.deepEqual(marked(), [rows[1]]);
  key("Delete");
  assert.equal(editor.getHTML(), "<p>Intro</p><p>End</p>");
  const read = setup(t, "<p>Readonly</p>", true);
  assert.equal(read.q(".ne-grip,[contenteditable],[data-block-selected]"), null);
});

check("IME composition does not trigger block editing shortcuts", (t) => {
  const { w, d, rows, key, editor } = setup(t, "<p>First</p><p>Second</p>");
  const body = rows[0].body;
  body.focus();
  const range = d.createRange();
  range.selectNodeContents(body);
  range.collapse(false);
  w.getSelection().removeAllRanges();
  w.getSelection().addRange(range);
  const initial = editor.getHTML();
  body.dispatchEvent(new w.CompositionEvent("compositionstart", { bubbles: true }));
  assert.equal(key("Enter"), true);
  const before = new w.InputEvent("beforeinput", {
    bubbles: true, cancelable: true, inputType: "insertParagraph",
  });
  body.dispatchEvent(before);
  assert.equal(before.defaultPrevented, false);
  assert.equal(editor.getHTML(), initial);
  body.dispatchEvent(new w.CompositionEvent("compositionend", { bubbles: true }));
  assert.equal(key("Enter", { keyCode: 229 }), true);
  assert.equal(editor.getHTML(), initial);
  assert.equal(key("Enter"), false);
  assert.equal(d.querySelectorAll(".ne-blocks > .ne-row").length, 3);
});
