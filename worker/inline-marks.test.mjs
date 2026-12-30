import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import "./ui/inline-marks.js";

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND") throw e;
}

const { render, type } = globalThis.AtlasInlineMarks;
function check(name, run) {
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    (t) => {
      const { window } = new JSDOM(
        '<div id="body" contenteditable="true"></div>',
      );
      t.after(() => window.close());
      const d = window.document,
        body = d.getElementById("body");
      return run(body, d, d.getSelection());
    },
  );
}

check(
  "Markdown renders inside page blocks, table cells and columns, preserving structure and tints",
  (body) => {
    body.innerHTML =
      '<div data-columns="2"><div data-column="true"><p data-ink="blue">**1** *texte* and ***les deux***.</p></div><div data-column="true"><table><tbody><tr><td>_uno_ __dos__ ~~tres~~</td></tr></tbody></table></div></div>';
    const [p, td] = [body.querySelector("p"), body.querySelector("td")];
    assert.equal(render(body), true);
    assert.equal(
      p.outerHTML,
      '<p data-ink="blue"><strong>1</strong> <em>texte</em> and <strong><em>les deux</em></strong>.</p>',
    );
    assert.equal(td.innerHTML, "<em>uno</em> <strong>dos</strong> <s>tres</s>");
    assert.equal(body.querySelector("td"), td);
    assert.equal(render(body), false);
  },
);
check(
  "Nested bold and italic runs, inline code and accents are parsed without touching literal HTML",
  (body) => {
    body.textContent =
      "**été *en España*** and *a **b** c* then `**literal**` and **<img src=x onerror=alert()>**";
    render(body);
    assert.equal(
      body.innerHTML,
      "<strong>été <em>en España</em></strong> and <em>a <strong>b</strong> c</em> then <code>**literal**</code> and <strong>&lt;img src=x onerror=alert()&gt;</strong>",
    );
    assert.equal(body.querySelector("img"), null);
  },
);
check(
  "Links, raw URLs, code, escaped syntax, list prefixes, slash commands and math remain intact",
  (body) => {
    body.innerHTML =
      '<p><a href="/abc">**A**</a><code>*code*</code><span data-atlas-label="file">**doc**</span></p><pre>**raw**</pre><script type="text/plain">*data*</script><style>*hide*</style>';
    body.append(
      "https://a.test/p/**x** www.foo.test/_x_ file_path_here /_route_ * list 2*3*4 \\*escaped\\* /columns * extra *\n*another line",
    );
    const html = body.innerHTML;
    assert.equal(render(body), false);
    assert.equal(body.innerHTML, html);
  },
);
check(
  "Sanitized clipboard fragments work without introducing active tags",
  (_body, doc) => {
    const frag = doc.createDocumentFragment();
    frag.append(doc.createTextNode("**<script>**"));
    assert.ok(render(frag));
    assert.equal(frag.firstChild.outerHTML, "<strong>&lt;script&gt;</strong>");
  },
);
check(
  "Typing closes the current run only, preserving the suffix and the unformatted insertion point",
  (body, doc, sel) => {
    body.innerHTML = "<b>before</b>**earlier** /cmd **1** after";
    const n = body.lastChild;
    sel.collapse(n, n.data.indexOf(" after"));
    assert.equal(type(body), true);
    assert.equal(
      body.innerHTML,
      "<b>before</b>**earlier** /cmd <strong>1</strong> after",
    );
    assert.equal(sel.focusOffset, 0);
    assert.equal(sel.focusNode.parentNode, body);
    sel.getRangeAt(0).insertNode(doc.createTextNode("!"));
    assert.equal(
      body.innerHTML,
      "<b>before</b>**earlier** /cmd <strong>1</strong>! after",
    );
  },
);
check(
  "Each keystroke waits for a complete Markdown delimiter including triple bold and italic",
  (body, doc, sel) => {
    for (const [source, html] of [
      ["**1**", "<strong>1</strong>"],
      ["*abc*", "<em>abc</em>"],
      ["***1***", "<strong><em>1</em></strong>"],
      ["**a *b* c**", "<strong>a <em>b</em> c</strong>"],
      ["`**code**`", "<code>**code**</code>"],
      ["~~done~~", "<s>done</s>"],
      ["*bold **and italic***", "<em>bold <strong>and italic</strong></em>"],
    ]) {
      const n = doc.createTextNode("");
      body.replaceChildren(n);
      for (let i = 0; i < source.length; i++) {
        n.appendData(source[i]);
        sel.collapse(n, n.length);
        assert.equal(
          type(body),
          i === source.length - 1,
          source.slice(0, i + 1),
        );
      }
      assert.equal(body.innerHTML, html);
      assert.equal(sel.focusNode.parentNode, body);
      assert.equal(sel.focusNode.length, 0);
    }
  },
);
check(
  "Never change marked-up text outside the editing target, in code, or during selection",
  (body, doc, sel) => {
    body.innerHTML = "<p>**test**</p><pre>**code**</pre>";
    const p = body.firstChild,
      pre = body.lastChild;
    sel.collapse(pre.firstChild, pre.firstChild.length);
    assert.equal(type(p), false);
    assert.equal(type(body), false);
    sel.selectAllChildren(p);
    assert.equal(type(body), false);
    assert.equal(body.innerHTML, "<p>**test**</p><pre>**code**</pre>");
  },
);
