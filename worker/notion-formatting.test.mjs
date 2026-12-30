import test from "node:test";
import assert from "node:assert/strict";
import "./ui/clean.js";
import "./ui/row-content.js";

const {
  cleanAtlasHTML: clean,
  rowContentHTML,
  rowContentText,
  atlasNotionTints,
} = globalThis;
const show = (notes) => rowContentHTML({ notes });
function verify(source, expected) {
  const html = show(source);
  assert.equal(html, expected);
  assert.equal(
    clean(html),
    html,
    "a second sanitation pass must preserve annotations",
  );
  return html;
}

test("Notion block colors, mixed inline styles and punctuation", () => {
  verify(
    '<h1 color="green_bg">\n<b><span color="purple">X X</span></b><span color="purple">: </span>X\n</h1>\n' +
      '<p color="gray">\nTest <u>under</u> <i>italics</i> <s>strike</s> <mark color="red">mark</mark>\n</p>\n' +
      '<callout color="orange_bg">\nText\n</callout>',
    '<h1 data-bg="green"><b><span data-ink="violet">X X</span></b><span data-ink="violet">: </span>X</h1>' +
      '<p data-ink="gray">Test <u>under</u> <i>italics</i> <s>strike</s> <span data-ink="red">mark</span></p>' +
      '<blockquote data-bg="orange">Text</blockquote>',
  );
});

test("Existing escaped imports keep styled link labels and safe destinations", () => {
  const item = "[<b>Label</b> <i>2</i>](https://example.test/a?x=1&y=2)";
  const target =
    '<p><a href="https://example.test/a?x=1&amp;y=2"><b>Label</b> <i>2</i></a></p>';
  for (const source of [
    item,
    item.replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
  ]) {
    assert.equal(clean("<p>" + source + "</p>"), target);
    verify(source, target);
  }
  assert.equal(
    clean(
      "<p>&lt;span color=&quot;blue_bg&quot;&gt;&lt;b&gt;Hello&lt;/b&gt;&lt;/span&gt;</p>",
    ),
    '<p><span data-bg="blue"><b>Hello</b></span></p>',
  );
  assert.doesNotMatch(
    show("[<b>Label</b>](javascript:alert(1))"),
    /href|javascript:/i,
  );
});

test("Markdown spans styled runs and links and ignores code and escaped markers", () => {
  verify(
    "[**Docs** and `**literal**`](https://example.test)",
    '<p><a href="https://example.test"><strong>Docs</strong> and <code>**literal**</code></a></p>',
  );
  verify(
    '**[link](https://example.test)** **<span color="red">text</span>** `**literal**` \\*literal\\*',
    '<p><strong><a href="https://example.test">link</a></strong> <strong><span data-ink="red">text</span></strong> <code>**literal**</code> \\*literal\\*</p>',
  );
  assert.equal(
    clean("<pre>&lt;b&gt;literal&lt;/b&gt;</pre>"),
    "<pre><code>&lt;b&gt;literal&lt;/b&gt;</code></pre>",
  );
  const notesHTML = "<p>Already edited: *plain*</p>";
  assert.equal(
    rowContentHTML({ notes: "**overwritten**", notesHTML }),
    notesHTML,
  );
});

test("Nested and adjacent multiline todos preserve states and indentation", () => {
  const html = verify(
    '<todo checked="false" color="yellow_bg">\nParent\n <todo checked="true">\n Child\n </todo>\n</todo>\n<todo checked="false">\nSibling\n</todo>',
    '<ul><li data-task="true" data-bg="gold"><input type="checkbox" disabled>Parent<ul><li data-task="true"><input type="checkbox" checked disabled>Child</li></ul></li><li data-task="true"><input type="checkbox" disabled>Sibling</li></ul>',
  );
  assert.equal(rowContentText(html), "[ ] Parent\n  [x] Child\n[ ] Sibling");
});

test("Nested lists close at the parent boundary and have one checkbox per task", () => {
  const html = verify(
    "<ul>\n<li>[ ] X\n<ul>\n<li>Y</li></ul></li>\n<li>[x] Changed</li>\n</ul>",
    '<ul><li data-task="true"><input type="checkbox" disabled>X<ul><li>Y</li></ul></li><li data-task="true"><input type="checkbox" checked disabled>Changed</li></ul>',
  );
  assert.equal(rowContentText(html), "[ ] X\n  - Y\n[x] Changed");
  assert.equal(
    show("<li>[ ] X\n<ul>\n<li>Y</li></ul></li>\n<li>[x] Changed</li>"),
    html,
  );
});

test("Table header conversion retains colors, cell emphasis and inline styles", () => {
  verify(
    '<table header-row="true"><tr><td color="yellow_bg">H</td></tr><tr><td data-bold="true" color="purple"><i>T</i></td></tr></table>',
    '<table><tr><th data-bg="gold">H</th></tr><tr><td data-bold="true" data-ink="violet"><i>T</i></td></tr></table>',
  );
});

test("Only palette colors are imported, with Atlas overrides preserved", () => {
  assert.equal(
    atlasNotionTints('class="x highlight-grey highlight-yellow_background"'),
    ' data-ink="gray" data-bg="gold"',
  );
  assert.equal(
    atlasNotionTints('data-ink="pink" color="red" data-bg="brown"'),
    ' data-ink="pink" data-bg="brown"',
  );
  assert.equal(
    atlasNotionTints('color="red; display:none" data-bg="script"'),
    "",
  );
  assert.equal(
    clean(
      '<span style="display:none" color="unknown" onclick="x()">hello</span>',
    ),
    "<span>hello</span>",
  );
});

test("A second pass keeps table comment anchors and tinted task paragraphs", () => {
  const table =
    '<table><tr><th scope="col" colspan="2" data-bg="violet">H</th></tr>' +
    '<tr><td data-cell-id="12345678-1234-1234-1234-123456789012" rowspan="2" data-bold="true">T</td></tr></table>';
  assert.equal(clean(table), table);
  assert.equal(
    clean(
      '<ul><li color="yellow_bg"><p color="purple"> [x] Done</p></li></ul>',
    ),
    '<ul><li data-task="true" data-bg="gold"><input type="checkbox" checked disabled><p data-ink="violet">Done</p></li></ul>',
  );
  assert.equal(
    clean(
      '<p data-bg="gold"><todo checked="false" color="red"> Todo</todo></p>',
    ),
    '<ul><li data-task="true" data-ink="red" data-bg="gold"><input type="checkbox" disabled>Todo</li></ul>',
  );
});
