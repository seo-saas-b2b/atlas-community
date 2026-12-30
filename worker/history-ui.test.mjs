// DOM tests use only local fixtures. Supply jsdom through NODE_PATH.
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
const historyTest = (name, fn) =>
  test(
    name,
    { skip: JSDOM ? false : "Install jsdom to run history DOM tests" },
    fn,
  );
const tick = () => new Promise((resolve) => setImmediate(resolve));
const entries = [2, 1].map((version) => ({
  version,
  author: "Alex <img src=x>",
  at: Date.UTC(2025, 1, 1, 13, version),
  title: "Draft " + version,
  fields: ["title", "body"],
}));
const current = { title: "Final", text: "One\nTwo <em>three</em>" };
const fixture = (version) =>
  version == null
    ? { entries, current }
    : {
        previous: { title: "Draft " + version, text: "Old <script>1</script>" },
        current,
      };
async function setup(t, options = {}, lang = "en") {
  const { window: w } = new JSDOM('<dialog id="base" open>Item</dialog>', {
    runScripts: "outside-only",
    pretendToBeVisual: true,
    url: "https://atlas.test",
  });
  t.after(() => w.close());
  for (const name of [
    "i18n",
    "i18n-app",
    "i18n-picker",
    "i18n-sharing",
    "i18n-db",
    "i18n-history",
    "history",
  ]) {
    w.eval(
      readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8"),
    );
  }
  w.AtlasI18n.use(lang);
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  const writes = [];
  const cleanup = w.AtlasHistory.open({
    title: "<img>",
    load: async (version) => fixture(version),
    restore: async (version) => {
      writes.push(version);
      return true;
    },
    canRestore: true,
    ...options,
  });
  const find = (sel) => w.document.querySelector(sel);
  async function click(sel) {
    assert.ok(find(sel), sel);
    find(sel).click();
    await tick();
  }
  await tick();
  return { w, find, click, writes, cleanup };
}
historyTest(
  "Plain preview, author attribution, back, cancel and explicit confirmation over another sheet",
  async (t) => {
    const { find, click, writes } = await setup(t);
    assert.equal(find(".ah-heading").textContent, "Version history");
    assert.match(find(".ah-retention").textContent, /30.*entire workspace/);
    assert.match(find(".ah-author").textContent, /Before the edit by Alex/);
    assert.equal(find(".ah-info").textContent.endsWith("TitleText"), true);
    await click(".ah-entry");
    assert.equal(
      find(".ah-pane:first-child .ah-body").textContent,
      "Old <script>1</script>",
    );
    assert.equal(
      find(".ah-pane:last-child .ah-body").textContent,
      current.text,
    );
    assert.equal(find(".ah-dialog :is(em,img,script)"), null);
    await click(".ah-back");
    assert.equal(find(".ah-entry[aria-current]"), null);
    await click(".ah-entry:last-of-type");
    await click(".ah-begin");
    assert.match(
      find(".ah-warning").textContent,
      /Properties and files will stay unchanged/,
    );
    await click(".ah-cancel");
    assert.equal(find(".ah-submit"), null);
    assert.deepEqual(writes, []);
    await click(".ah-begin");
    await click(".ah-submit");
    assert.deepEqual(writes, [1]);
    assert.equal(find(".ah-dialog"), null);
    assert.ok(find("#base").open);
  },
);
historyTest(
  "Read-only, three languages and no writes on navigation",
  async (t) => {
    for (const [lang, label] of [
      ["en", "Current version"],
      ["fr", "Version actuelle"],
      ["es", "Versión actual"],
    ]) {
      const { w, find, click, writes } = await setup(
        t,
        { canRestore: false },
        lang,
      );
      await click(".ah-entry");
      assert.equal(find(".ah-pane:last-child .ah-caption").textContent, label);
      assert.equal(find(".ah-begin"), null);
      find(".ah-dialog").dispatchEvent(
        new w.Event("cancel", { cancelable: true }),
      );
      assert.equal(find(".ah-dialog.ah-selected"), null);
      await click(".ah-close");
      assert.deepEqual(writes, []);
    }
  },
);
historyTest(
  "A conflict never retries a write, even with a double click",
  async (t) => {
    let attempts = 0;
    const { find, click } = await setup(t, {
      restore: async () => {
        attempts++;
        await tick();
        return false;
      },
    });
    await click(".ah-entry");
    await click(".ah-begin");
    const submit = find(".ah-submit");
    submit.click();
    submit.click();
    await tick();
    await tick();
    assert.match(
      find(".ah-footer [role=alert]").textContent,
      /content has changed/,
    );
    assert.equal(find(".ah-submit"), null);
    await click(".ah-retry");
    assert.ok(find(".ah-entry"));
    assert.equal(attempts, 1);
  },
);
historyTest(
  "Old requests cannot replace a newer preview or reopen a closed sheet",
  async (t) => {
    let finish;
    const { find, click, cleanup } = await setup(t, {
      load: (v) =>
        v === 2
          ? new Promise((resolve) => {
              finish = () => resolve(fixture(v));
            })
          : fixture(v),
    });
    await click(".ah-entry");
    await click(".ah-entry:last-of-type");
    finish();
    await tick();
    assert.equal(find(".ah-title").textContent, "Draft 1");
    await click(".ah-entry");
    cleanup();
    finish();
    await tick();
    assert.equal(find(".ah-dialog"), null);
  },
);
historyTest(
  "Failed loads allow retry and an empty list has no restore action",
  async (t) => {
    let offline = true;
    const { find, click } = await setup(t, {
      load: async () => {
        if (offline) throw Error("private");
        return { entries: [], current };
      },
    });
    assert.match(find(".ah-list").textContent, /Could not load/);
    offline = false;
    await click(".ah-retry");
    assert.match(find(".ah-list").textContent, /No earlier versions/);
    assert.equal(find(".ah-begin"), null);
  },
);
historyTest(
  "Only lines missing from the other version are marked and text stays copyable",
  async (t) => {
    const { find, click } = await setup(t, {
      load: (v) =>
        v === undefined
          ? fixture()
          : { previous: { title: "Final", text: "One\nOld" }, current },
    });
    await click(".ah-entry");
    assert.equal(find(".ah-pane:first-child mark").textContent, "Old");
    assert.equal(
      find(".ah-pane:last-child mark").textContent,
      "Two <em>three</em>",
    );
    assert.equal(
      find(".ah-pane:last-child .ah-body").textContent,
      current.text,
    );
    assert.equal(find(".ah-title.ah-changed"), null);
  },
);
