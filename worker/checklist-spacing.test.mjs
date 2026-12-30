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
const listTest = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run editor DOM tests" },
    fn,
  );

function setup(t, html, readonly = false, record = false) {
  const { window: w } = new JSDOM(
    record
      ? '<dialog open><div class="record-scroll"><div class="record-body" id="host"></div></div></dialog>'
      : '<main><div id="host"></div></main>',
    {
      runScripts: "outside-only",
      pretendToBeVisual: true,
      url: "https://example.test",
    },
  );
  t.after(() => w.close());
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
  const host = w.document.getElementById("host");
  const changes = [];
  w.renderEditor(host, html, { readonly, change: (v) => changes.push(v) });
  const saved = () => {
    const template = w.document.createElement("template");
    template.innerHTML = changes.at(-1);
    return template.content;
  };
  return { host, changes, saved };
}

const mixed = `
  <ul>
    <li>
      [ ]   <strong>Alpha</strong> <em>Beta</em>
      <ul>
        <li>[x]  Done </li>
        <li>[ ]  Next </li>
      </ul>
    </li>
    <li>[ ] </li>
    <li data-task="true"><p><input type="checkbox" checked>    Last</p></li>
  </ul>`;

listTest(
  "tasks keep one gutter, inline spaces, blank tasks and independently editable children",
  (t) => {
    const { host, changes, saved } = setup(t, mixed);
    const checks = host.querySelectorAll(".ne-check");
    assert.equal(changes.length, 0);
    assert.deepEqual(
      [...checks].map((c) => c.checked),
      [false, false, true],
    );
    const labels = [
      ...host.querySelectorAll(".ne-row[data-type=task] > .ne-content"),
    ];
    assert.match(
      labels[0].innerHTML,
      /^<strong>Alpha<\/strong> <em>Beta<\/em><ul>/,
    );
    assert.equal(labels[1].textContent, "");
    assert.equal(labels[2].innerHTML, "Last");
    const children = labels[0].querySelectorAll(
      "li[data-task] > input:first-child",
    );
    assert.deepEqual(
      [...children].map((c) => c.checked),
      [true, false],
    );
    assert.equal(children[0].nextSibling.data, "Done");
    children[0].click();
    checks[0].click();
    assert.equal(changes.length, 2);
    assert.deepEqual(
      [...saved().querySelectorAll("input")].map((c) => c.checked),
      [true, false, false, false, true],
    );
  },
);

listTest(
  "read-only record tasks have compact labels and disabled controls",
  (t) => {
    const { host, changes } = setup(t, mixed, true, true);
    const tasks = host.querySelectorAll("li[data-task]");
    assert.equal(tasks.length, 5);
    for (const li of tasks) {
      assert.ok(li.firstChild.matches("input[type=checkbox]:disabled"));
      li.firstChild.click();
      assert.doesNotMatch(li.innerHTML, /\n/);
    }
    assert.equal(tasks[0].querySelector("strong").nextSibling.data, " ");
    assert.equal(tasks[4].textContent, "Last");
    assert.equal(changes.length, 0);
  },
);

listTest(
  "editing a record checklist retains block colors, table formatting and literal code",
  (t) => {
    const { host, saved } = setup(
      t,
      `<h2 data-ink="green">Title</h2>
  <p data-bg="violet"><span data-ink="red"><strong><em><u>Text</u></em></strong></span></p>
  <blockquote data-bg="gray">Note</blockquote>
  <table data-bg="blue"><tbody><tr><td data-bg="gold" data-ink="brown" data-bold="true" data-italic="true" data-underline="true">Cell</td></tr></tbody></table>
  <ul><li data-ink="pink" data-bg="orange">[X]   <span data-bg="green">Action</span></li>
  <li><code> [x]  literal  </code></li></ul>
  <pre><code>  [ ] code\n    next</code></pre>`,
      false,
      true,
    );
    host.querySelector(".ne-check").click();
    const result = saved();
    for (const selector of [
      'h2[data-ink="green"]',
      'p[data-bg="violet"] > span[data-ink="red"] > strong > em > u',
      'blockquote[data-bg="gray"]',
      'table[data-bg="blue"] td[data-bg="gold"][data-ink="brown"][data-bold][data-italic][data-underline]',
      'li[data-task][data-ink="pink"][data-bg="orange"] > input:not(:checked) + span[data-bg="green"]',
    ])
      assert.ok(result.querySelector(selector), selector);
    assert.equal(
      result.querySelector("li:not([data-task]) code").textContent,
      " [x]  literal  ",
    );
    assert.equal(
      result.querySelector("pre").textContent,
      "  [ ] code\n    next",
    );
  },
);

listTest(
  "orphaned sublists attach to their parent while inline checkboxes stay inline",
  (t) => {
    const { host } = setup(
      t,
      `<ul><li>[ ] Parent</li>
  <ul><li>[X] Child</li></ul>
  <li>Item [x] <input type="checkbox"> suffix</li>
  <li>[x]literal</li></ul>`,
    );
    assert.equal(host.querySelectorAll(".ne-row").length, 3);
    assert.equal(host.querySelectorAll(".ne-check").length, 1);
    assert.equal(
      host.querySelector(".ne-row[data-type=task] li[data-task] > input")
        .checked,
      true,
    );
    assert.equal(
      host.querySelector(".ne-row[data-type=ul] .ne-content input")
        .previousSibling.data,
      "Item [x] ",
    );
    assert.equal(
      host.querySelector(".ne-row:last-child .ne-content").textContent,
      "[x]literal",
    );
  },
);

listTest(
  "empty parent retains a line above its nested task after a round trip",
  (t) => {
    const { host, saved } = setup(
      t,
      "<ul><li>[ ] <ul><li>[ ] Nested</li></ul></li></ul>",
    );
    host.querySelector(".ne-check").click();
    const result = saved();
    assert.ok(result.querySelector("li > input + br + ul > li[data-task]"));
    const second = setup(t, result.querySelector("ul").outerHTML, true);
    assert.equal(second.host.querySelectorAll("br").length, 1);
  },
);

function styles(host) {
  const doc = host.ownerDocument;
  const append = (css) => {
    const style = doc.createElement("style");
    style.textContent = css;
    doc.head.append(style);
    return [...style.sheet.cssRules];
  };
  const rules = ["style", "editor", "record"].flatMap((name) =>
    append(
      readFileSync(new URL("./ui/" + name + ".css", import.meta.url), "utf8"),
    ),
  );
  const styleOf = (node) => doc.defaultView.getComputedStyle(node);
  return { doc, rules, append, styleOf };
}

listTest(
  "page and record checkboxes share a responsive gutter and wrapping rules",
  (t) => {
    const { host } = setup(t, mixed, false, true);
    const { rules, append, styleOf } = styles(host);
    const get = (selector) => styleOf(host.querySelector(selector));
    for (const mobile of [false, true]) {
      // jsdom does not implement viewport layout. Apply the real mobile rules directly.
      if (mobile)
        for (const rule of rules) {
          if (rule.media?.mediaText.startsWith("(max-width: 780px)"))
            append([...rule.cssRules].map((r) => r.cssText).join("\n"));
        }
      const row = get('.ne-row[data-type="task"]');
      const top = get(".ne-check");
      const nested = get("li input");
      assert.equal(row.paddingInlineStart, top.width);
      assert.equal(top.width, nested.width);
      assert.equal(top.height, nested.height);
      assert.equal(top.position, "absolute");
      assert.equal(nested.position, "absolute");
      assert.equal(row.lineHeight, get("li").lineHeight);
      assert.equal(get("li").whiteSpace, "pre-wrap");
      assert.equal(get("li").overflowWrap, "anywhere");
      assert.equal(
        styleOf(host).getPropertyValue("--ne-list-pad"),
        mobile ? "3px" : "2px",
      );
    }
  },
);

listTest(
  "all 81 text and highlight pairs stay legible on both editor themes",
  (t) => {
    const { host } = setup(t, "<p>Text</p>");
    const { doc, styleOf } = styles(host);
    const colors = "gray brown orange gold green blue violet pink red".split(
      " ",
    );
    const rgb = (hex) =>
      hex
        .slice(1)
        .replace(/^(.)(.)(.)$/, "$1$1$2$2$3$3")
        .match(/../g)
        .map((pair) => parseInt(pair, 16));
    const luminance = (channels) =>
      channels
        .map((c) => c / 255)
        .map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
        .reduce((y, v, i) => y + v * [0.2126, 0.7152, 0.0722][i], 0.05);
    for (const theme of ["light", "dark"]) {
      doc.documentElement.dataset.theme = theme;
      const base = rgb(styleOf(doc.documentElement).getPropertyValue("--bg"));
      const editor = styleOf(host);
      const alpha = parseFloat(editor.getPropertyValue("--ne-highlight")) / 100;
      const tone = (name) => rgb(editor.getPropertyValue("--ne-" + name));
      for (const ink of colors)
        for (const bg of colors) {
          const foreground = luminance(tone(ink));
          const background = luminance(
            tone(bg).map((v, i) =>
              Math.round(v * alpha + base[i] * (1 - alpha)),
            ),
          );
          const contrast =
            Math.max(foreground, background) / Math.min(foreground, background);
          assert.ok(
            contrast >= 4.5,
            theme + " " + ink + " on " + bg + " (" + contrast + ")",
          );
        }
    }
  },
);
