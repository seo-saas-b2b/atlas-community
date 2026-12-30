import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND") throw e;
}
const check = (title, fn) =>
  test(
    title,
    { skip: JSDOM ? false : "Install jsdom for clipboard tests" },
    fn,
  );
const no = () => Promise.reject(new Error("Disabled in this browser"));
const table =
  '<table><tbody><tr><th>Title</th><th>Cost</th></tr><tr><td data-bold="true" data-ink="blue" data-cell-id="11111111-2222-3333-4444-555555555555">A</td><td><i>5</i></td></tr></tbody></table>';
const cols =
  '<div data-columns="2"><div data-column="true"><p><strong>Left</strong></p><p>Row two</p></div><div data-column="true"><p>Right</p></div></div>';
function setup(t, system = {}) {
  const { window: w } = new JSDOM(
    '<main><div id="a"></div><div id="b"></div></main>',
    {
      pretendToBeVisual: true,
      runScripts: "outside-only",
      url: "https://test.invalid",
    },
  );
  t.after(() => w.close());
  Object.defineProperty(w.navigator, "clipboard", { value: system });
  w.Blob = Blob;
  w.ClipboardItem = class {
    constructor(payload) {
      this.payload = payload;
      this.types = Object.keys(payload);
    }
    async getType(name) {
      assert.ok(this.types.includes(name));
      return this.payload[name];
    }
  };
  w.HTMLElement.prototype.scrollIntoView = () => {};
  for (const name of ["block-clipboard", "editor"])
    w.eval(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    );
  return { w, clip: w.AtlasClipboard };
}
check(
  "Rich block copy writes an HTML table plus spreadsheet-compatible text without sharing cell discussions",
  async (t) => {
    let clipboard = [],
      reads = 0;
    const { clip, w } = setup(t, {
      write: async (items) => {
        clipboard = items;
      },
      read: async () => {
        reads++;
        return clipboard;
      },
    });
    const a = w.document.querySelector("#a");
    a.innerHTML = table;
    assert.equal(await clip.copy(a.innerHTML), "rich");
    assert.equal(reads, 0);
    assert.equal(clipboard.length, 1);
    const bytes = await clipboard[0].getType("text/html");
    assert.equal(bytes.type, "text/html");
    assert.match(await bytes.text(), /data-bold="true" data-ink="blue"/);
    assert.doesNotMatch(await bytes.text(), /cell-id/);
    assert.match(await bytes.text(), /font-weight: bold/);
    assert.match(await bytes.text(), /color: rgb/);
    assert.match(a.innerHTML, /cell-id/);
    const { html, text } = await clip.paste();
    assert.equal(reads, 1);
    assert.equal(text, "Title\tCost\nA\t5");
    assert.match(html, /<td><i>5<\/i><\/td>/);
  },
);
check(
  "Failed writes stay in memory across editor remounts without reading unrelated clipboard contents",
  async (t) => {
    let read = false;
    const { clip, w } = setup(t, {
      write: no,
      writeText: no,
      read: async () => {
        read = true;
        return [];
      },
    });
    const editor = w.renderEditor(w.document.querySelector("#a"), cols);
    assert.equal(await clip.copy(editor.getHTML()), "memory");
    editor.destroy();
    assert.ok(clip.hasCopy());
    const { html, text } = await clip.paste();
    assert.equal(read, false);
    assert.equal(html, cols);
    assert.equal(text, "Left\tRight\nRow two\t");
    const second = w.renderEditor(w.document.querySelector("#b"), html);
    assert.equal(second.getHTML(), cols);
    assert.equal(w.document.querySelectorAll("#b .ne-column").length, 2);
    assert.equal(w.localStorage.length, 0);
    assert.equal(w.sessionStorage.length, 0);
    w.document.dispatchEvent(new w.Event("copy"));
    assert.equal(clip.hasCopy(), false);
  },
);
check(
  "Inline selection preserves its explicit alternative. A newer system clipboard overrides the saved copy",
  async (t) => {
    let value = "";
    const { clip } = setup(t, {
      write: no,
      writeText: async (s) => (value = s),
      read: no,
      readText: async () => value,
    });
    assert.equal(await clip.copy("<em>Sample</em>", "plain selection"), "text");
    assert.equal(value, "plain selection");
    assert.equal((await clip.paste()).html, "<em>Sample</em>");
    value = "Something else";
    const fresh = await clip.paste();
    assert.equal(fresh.html, "");
    assert.equal(fresh.text, value);
    value = "";
    assert.equal((await clip.paste()).text, "");
  },
);
check(
  "External rich clipboard keeps task state and column layouts, strips fragment comments and unsafe attributes",
  async (t) => {
    let input;
    const { clip, w } = setup(t, { read: async () => [input] });
    const imported =
      '<!--StartFragment--><p onclick="oops()">Sample</p><script>bad()</script><a href="javascript:bad()">X</a>' +
      cols.replace('2">', '2">\n  ') +
      table.replace("data-cell-id=", 'data-comment="1" data-cell-id=') +
      "<!--EndFragment-->";
    input = new w.ClipboardItem({ "text/html": new Blob([imported]) });
    const { html } = await clip.paste();
    assert.ok(html.includes(cols));
    assert.doesNotMatch(html, /script|onclick|Fragment|cell-id|comment/);
    const tasks = clip.normalize(
      '<ul><li data-task="true"><input type="checkbox" checked>One</li></ul><ol start="4"><li>Two</li></ol>',
    );
    assert.equal(tasks.text, "- [x] One\n4. Two");
    assert.match(tasks.html, /data-task="true"/);
    assert.equal(clip.hasCopy(), false);
  },
);
check(
  "Workspace changes clear the menu fallback and invalidate pending clipboard reads",
  async (t) => {
    let resolve;
    const { clip, w } = setup(t, {
      write: async () => {},
      readText: () => new Promise((done) => (resolve = done)),
    });
    await clip.copy("<p>First workspace</p>");
    const pending = clip.paste();
    clip.clear();
    resolve("From first workspace");
    const result = await pending;
    assert.equal(result.html, "");
    assert.equal(result.text, "");
    assert.equal(clip.hasCopy(), false);
    await clip.copy("<p>Second</p>");
    w.dispatchEvent(new w.Event("pagehide"));
    assert.equal(clip.hasCopy(), false);
    assert.equal(await clip.copy("<script>bad()</script>"), false);
  },
);
