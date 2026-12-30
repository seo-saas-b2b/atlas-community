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
  // A synthetic MouseEvent has no OS pointer registered in jsdom.
  w.HTMLElement.prototype.setPointerCapture = () => {};
  w.HTMLElement.prototype.releasePointerCapture = () => {};
  w.Range.prototype.getBoundingClientRect = () => ({
    top: 200,
    left: 50,
    right: 100,
    bottom: 225,
    width: 50,
    height: 25,
  });
  for (const name of [
    "i18n",
    "i18n-editor",
    "inline-marks",
    "block-clipboard",
    "editor",
  ])
    w.eval(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    );
  w.AtlasI18n.use(lang);
  const changes = [],
    comments = [];
  const editor = w.renderEditor(host, markup, {
    readonly,
    comment: (anchor) => comments.push(anchor),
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
  function pointer(node, name, init = {}) {
    const e = new w.MouseEvent("pointer" + name, {
      bubbles: true,
      cancelable: true,
      ...init,
    });
    node.dispatchEvent(e);
    return e;
  }
  function selectText(body) {
    body.focus();
    const r = d.createRange();
    r.selectNodeContents(body);
    w.getSelection().removeAllRanges();
    w.getSelection().addRange(r);
    d.dispatchEvent(new w.Event("selectionchange"));
  }
  return {
    pointer,
    selectText,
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
    comments,
  };
}
tableTest(
  "Select a rectangle, edit text and fill, undo without writing transient markup",
  (t) => {
    const { q, cell, key, focus, click, editor, host } = setup(t);
    focus(1, 0);
    key("ArrowDown", { shiftKey: true });
    key("ArrowRight", { shiftKey: true });
    assert.equal(host.querySelectorAll("td[aria-selected]").length, 4);
    click("Bold");
    click("Color and background");
    click("Text · Green");
    click("Background · Yellow");
    assert.equal(
      host.querySelectorAll('td[data-bold][data-ink="green"][data-bg="gold"]')
        .length,
      4,
    );
    assert.doesNotMatch(editor.getHTML(), /aria-selected|ne-cell|data-drop/);
    key("Escape");
    key("Escape");
    focus(1, 0);
    assert.ok(key("z", { ctrlKey: true }));
    assert.equal(cell(2, 1).dataset.bg, undefined);
    assert.equal(cell(1, 0).dataset.ink, "green");
    assert.equal(q("strong").textContent, "C");
    assert.equal(cell(0, 0).dataset.ink, undefined);
  },
);
tableTest(
  "Move row and column using handles, preserve formatting, anchored comments and headers",
  (t) => {
    const { d, q, cell, values, editor, comments, pointer } = setup(t);
    const drag = (axis, source, target) => {
      pointer(source, "over");
      const b = q('[data-handle="' + axis + '"]');
      d.elementFromPoint = () => target;
      pointer(b, "down");
      pointer(b, "move");
      pointer(b, "up");
      b.click();
    };
    pointer(cell(1, 0), "over");
    q('[data-handle="comment"]').click();
    const id = comments[0].key;
    assert.equal(comments[0].kind, "table");
    assert.equal(comments[0].quote, "C");
    drag("row", cell(1, 0), cell(0, 0));
    assert.deepEqual(values(), ["C|D", "A|B", "E|F"]);
    assert.equal(cell(0, 0).tagName, "TH");
    assert.equal(cell(0, 0).dataset.cellId, id);
    drag("column", cell(0, 0), cell(0, 1));
    assert.deepEqual(values(), ["D|C", "B|A", "F|E"]);
    assert.equal(cell(0, 1).dataset.cellId, id);
    assert.match(editor.getHTML(), /<strong>C<\/strong>/);
    assert.doesNotMatch(editor.getHTML(), /aria-selected|data-drop/);
  },
);
tableTest(
  "Cell drag swaps content safely and touch extension selects entire columns",
  (t) => {
    const { d, q, cell, click, host, values, pointer } = setup(t);
    pointer(cell(1, 0), "over");
    const b = q('[data-handle="cell"]');
    d.elementFromPoint = () => cell(2, 1);
    pointer(b, "down");
    pointer(b, "move");
    pointer(b, "up");
    b.click();
    assert.deepEqual(values(), ["A|B", "F|D", "E|C"]);
    pointer(cell(0, 0), "over");
    q('[data-handle="column"]').click();
    click("Extend selection");
    pointer(cell(2, 1), "down");
    pointer(cell(2, 1), "up");
    assert.equal(host.querySelectorAll("[aria-selected]").length, 6);
    click("Italic");
    assert.equal(host.querySelectorAll("[data-italic]").length, 6);
  },
);
tableTest(
  "Inserting column blocks, editing each and flattening preserve text, task state and safe HTML",
  (t) => {
    const { q, host, w, click, editor, key, selectText } = setup(
      t,
      "<p>First</p><p>Second</p>",
    );
    const target = host.querySelectorAll(".ne-content")[1];
    target.textContent = "/3col";
    selectText(target);
    w.getSelection().collapse(target.firstChild, target.textContent.length);
    target.dispatchEvent(new w.Event("input", { bubbles: true }));
    click("3 columns");
    assert.equal(host.querySelectorAll(".ne-column").length, 3);
    const content = host.querySelectorAll(".ne-column .ne-content")[1];
    content.textContent = "Second";
    content.dispatchEvent(new w.Event("input", { bubbles: true }));
    selectText(content);
    w.getSelection().collapseToEnd();
    key("Enter");
    const second = q(".ne-column:nth-child(2)");
    assert.equal(second.children.length, 2);
    second.lastElementChild.body.textContent = "Third";
    second.lastElementChild.body.dispatchEvent(
      new w.Event("input", { bubbles: true }),
    );
    assert.match(
      editor.getHTML(),
      /<div data-column="true"><p>Second<\/p><p>Third<\/p><\/div>/,
    );
    assert.doesNotMatch(
      editor.getHTML(),
      /ne-row|button|aria-label|contenteditable/,
    );
    const restored = setup(t, editor.getHTML());
    assert.equal(restored.editor.getHTML(), editor.getHTML());
    q('[data-type="columns3"]>.ne-row-tools .ne-grip').click();
    click("Stack columns");
    assert.equal(editor.getHTML(), "<p>First</p><p>Second</p><p>Third</p>");
    const safe = w.safeHTML(
      '<div data-columns="999" onclick="x()"><td data-bg="invalid"></td></div>',
    );
    assert.doesNotMatch(safe, /columns|onclick|invalid/);
  },
);
tableTest(
  "Both editable and comment-only modes anchor a quote, without saving a change",
  (t) => {
    for (const readonly of [false, true]) {
      const { q, comments, changes, selectText, host } = setup(
        t,
        "<p>Hello world</p>",
        readonly,
      );
      selectText(q(readonly ? "p" : ".ne-content"));
      q(readonly ? ".ne-read-comment" : ".ne-selection-comment").click();
      assert.equal(comments[0].kind, "text");
      assert.equal(comments[0].quote, "Hello world");
      assert.deepEqual(changes, []);
      if (readonly) assert.equal(host.querySelector("[contenteditable]"), null);
    }
  },
);
tableTest(
  "A copied rectangle pastes safe formatting, extends the grid, and can be undone",
  (t) => {
    const { w, d, focus, cell, key, values, editor } = setup(t);
    const clip = new Map();
    function clipboard(type) {
      const event = new w.Event(type, { bubbles: true, cancelable: true });
      Object.defineProperty(event, "clipboardData", {
        value: {
          setData: (k, v) => clip.set(k, v),
          getData: (k) => clip.get(k) || "",
        },
      });
      d.activeElement.dispatchEvent(event);
      assert.ok(event.defaultPrevented);
    }
    focus(1, 0);
    key("ArrowDown", { shiftKey: true });
    key("ArrowRight", { shiftKey: true });
    clipboard("copy");
    assert.equal(clip.get("text/plain"), "C\tD\nE\tF");
    assert.doesNotMatch(clip.get("text/html"), /aria-|contenteditable|cell-id/);
    key("Escape");
    focus(2, 1);
    clipboard("paste");
    assert.deepEqual(values(), ["A|B|", "C|D|", "E|C|D", "|E|F"]);
    assert.ok(cell(2, 1).querySelector("strong"));
    key("z", { ctrlKey: true });
    assert.deepEqual(values(), ["A|B", "C|D", "E|F"]);
    clip.set("text/html", "");
    clip.set("text/plain", "X\tY\n<script>bad()</script>\tD");
    focus(1, 0);
    clipboard("paste");
    assert.doesNotMatch(editor.getHTML(), /<script>/);
    assert.match(editor.getHTML(), /&lt;script&gt;/);
  },
);
tableTest(
  "Drag to an edge creates columns, and block actions move tasks without losing the check",
  (t) => {
    const { q, host, w, click, editor } = setup(
      t,
      '<p>First</p><ul><li data-task="true"><input type="checkbox" checked>Task</li></ul><p>Last</p>',
    );
    const row = q(".ne-row"),
      grip = q('[data-type="task"] .ne-grip');
    row.getBoundingClientRect = () => ({
      top: 50,
      left: 0,
      width: 500,
      height: 30,
      bottom: 80,
      right: 500,
    });
    const send = (n, name) => {
      const e = new w.MouseEvent(name, {
        clientX: 480,
        clientY: 55,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(e, "dataTransfer", {
        value: { setData() {}, files: [] },
      });
      n.dispatchEvent(e);
    };
    send(grip, "dragstart");
    send(row, "dragover");
    send(row, "drop");
    assert.equal(host.querySelectorAll(".ne-column").length, 2);
    assert.ok(q(".ne-column:nth-child(2) .ne-check").checked);
    grip.click();
    click("Move to column");
    click("Column 1");
    assert.equal(q(".ne-column").children.length, 2);
    assert.ok(q(".ne-column .ne-check").checked);
    assert.match(editor.getHTML(), /checked disabled>Task/);
    q('[data-type="columns2"]>.ne-row-tools .ne-grip').click();
    click("Stack columns");
    assert.doesNotMatch(editor.getHTML(), /data-column/);
    assert.equal(host.querySelectorAll(".ne-row").length, 3);
  },
);
tableTest(
  "A read-only commenter can discuss a table without gaining an editing control",
  (t) => {
    const { cell, pointer, q, comments, changes, editor } = setup(
      t,
      html,
      true,
    );
    pointer(cell(1, 1), "over");
    q(".ne-read-comment").click();
    assert.equal(comments[0].kind, "table");
    assert.equal(comments[0].quote, "D");
    assert.equal(q(".ne-row-tools,.ne-cell-handle,[contenteditable]"), null);
    assert.deepEqual(changes, []);
    editor.destroy();
    assert.equal(q(".ne-read-comment"), null);
  },
);

tableTest(
  "Imported markers render as rich text on read and edit, with no automatic save",
  (t) => {
    const markup =
      "<p>**1** and *details* <code>**code**</code></p><table><tbody><tr><td>**Total**</td></tr></tbody></table>";
    for (const read of [true, false]) {
      const { q, changes } = setup(t, markup, read);
      assert.equal(q("strong").textContent, "1");
      assert.equal(q("em").textContent, "details");
      assert.equal(q("td strong").textContent, "Total");
      assert.equal(q("code").textContent, "**code**");
      assert.equal(changes.length, 0);
    }
  },
);
tableTest(
  "Convert a block into a layout without losing checked items, copy it and paste it into another page",
  async (t) => {
    const { q, click, editor, host, w, d } = setup(
      t,
      '<ul><li data-task="true"><input type="checkbox" checked>**Ready**</li></ul>',
    );
    q(".ne-grip").click();
    click("Columns");
    click("2 columns");
    assert.ok(q(".ne-column .ne-check").checked);
    assert.equal(q(".ne-column strong").textContent, "Ready");
    const copy = editor.getHTML();
    q("[data-type=columns2] > .ne-row-tools .ne-grip").click();
    click("Copy block");
    await new Promise((r) => setImmediate(r));
    assert.equal(w.AtlasClipboard.hasCopy(), true);
    const page = d.createElement("div");
    host.after(page);
    const another = w.renderEditor(page, "<p>New</p>");
    await another.pasteBlocks();
    assert.equal(another.getHTML(), "<p>New</p>" + copy);
    assert.ok(page.querySelector(".ne-check").checked);
    assert.equal(editor.getHTML(), copy);
  },
);
tableTest(
  "Header inserts columns and multi-column command is searchable in each language",
  (t) => {
    for (const [lang, label, slash] of [
      ["fr", "3 colonnes", "/multi colonnes"],
      ["en", "3 columns", "/multi-column"],
      ["es", "3 columnas", "/multicolumna"],
    ]) {
      const { q, editor, host, click, w, selectText } = setup(
        t,
        "<p>Old</p><p></p>",
        false,
        lang,
      );
      editor.columns(q(".ne-grip"));
      click(label);
      assert.equal(q(".ne-columns").dataset.columns, "3");
      assert.equal(q(".ne-content").textContent, "Old");
      const line = host.querySelector(".ne-blocks>.ne-row>.ne-content");
      line.textContent = slash;
      selectText(line);
      w.getSelection().collapse(line.firstChild, line.textContent.length);
      line.dispatchEvent(new w.Event("input", { bubbles: true }));
      click(label);
      assert.equal(host.querySelectorAll(".ne-columns").length, 2);
    }
  },
);
tableTest(
  "Typed and multi-line pasted Markdown survives a page save and reopen",
  (t) => {
    const { q, editor, selectText, w } = setup(t, "<p></p>");
    const body = q(".ne-content");
    body.textContent = "**1**";
    selectText(body);
    w.getSelection().collapse(body.firstChild, 5);
    body.dispatchEvent(
      new w.InputEvent("input", {
        inputType: "insertText",
        data: "*",
        bubbles: true,
      }),
    );
    assert.equal(q("strong").textContent, "1");
    const paste = new w.Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(paste, "clipboardData", {
      value: { getData: (m) => (m === "text/plain" ? " *new*\n**two**" : "") },
    });
    body.dispatchEvent(paste);
    const reloaded = setup(t, editor.getHTML());
    assert.equal(reloaded.q("em").textContent, "new");
    assert.equal(reloaded.host.querySelectorAll("strong").length, 2);
  },
);
