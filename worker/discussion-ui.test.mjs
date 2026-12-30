import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

// Use the same optional DOM harness as the database view tests.
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const options = { skip: JSDOM ? false : "Install jsdom to run UI tests" };

function setup(t, lang = "en") {
  const win = new JSDOM("", {
    url: "https://example.test/",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  }).window;
  t.after(() => win.close());
  const doc = win.document;
  win.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  win.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  win.HTMLElement.prototype.scrollIntoView = function () {
    this.dataset.scrolled = "yes";
  };
  win.esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  for (const file of [
    "i18n",
    "i18n-app",
    "i18n-picker",
    "i18n-db",
    "i18n-discussion",
    "discussion",
  ])
    win.eval(
      readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
    );
  win.AtlasI18n.use(lang);
  win.w = { id: "space" };
  win.p = { id: "page", title: "Sample" };
  win.me = { user: { id: "me" } };
  win.shared = false;
  const calls = [];
  function comment(id, body, other = {}) {
    return {
      id,
      author: "Ana",
      uid: "other",
      body,
      created: 1,
      mentions: [],
      ...other,
    };
  }
  const comments = [
    comment("root", "Question"),
    comment("answer", "Préparer <img> le devis", {
      parent: "root",
      author: "Émile",
      uid: "me",
    }),
    comment("done", "Final", { resolved: 100 }),
    comment("mention", "@Test validation", {
      parent: "done",
      mentions: ["me"],
    }),
    comment("deleted", "confidential", {
      deleted: 5,
      uid: "me",
      mentions: ["me"],
    }),
    comment("visible", "Visible", { parent: "deleted" }),
  ];
  win.api = async (action, target) => {
    calls.push([action, target.rowId]);
    return { comments, mentionable: [], canComment: false, canModerate: false };
  };
  const q = (s) => doc.querySelector(s);
  const btn = (id) => q('[data-disc="' + id + '"]');
  const key = (el, key, props = {}) =>
    el.dispatchEvent(
      new win.KeyboardEvent("keydown", {
        bubbles: true,
        cancelable: true,
        key,
        ...props,
      }),
    );
  const search = (s) => {
    const input = q(".ad-query");
    input.value = s;
    input.dispatchEvent(new win.Event("input"));
  };
  return { win, doc, calls, q, btn, key, search };
}

test(
  "local filters count threads, retain reply context and exclude deleted posts",
  options,
  async (t) => {
    const { win, doc, calls, q, btn, key, search } = setup(t);
    await win.AtlasDiscussion.open();
    const counts = () =>
      ["open", "resolved", "all"].map((k) =>
        Number(btn(k).querySelector("span").textContent),
      );
    assert.deepEqual(counts(), [2, 1, 3]);
    assert.equal(btn("reopen"), null);
    assert.equal(q(".ad-write").hidden, true);
    btn("all").click();
    assert.ok(q(".ad-resolved"));
    btn("mine").click();
    assert.deepEqual(counts(), [0, 1, 1]);
    assert.equal(q(".ad-thread").dataset.thread, "done");
    btn("participated").click();
    assert.deepEqual(counts(), [1, 0, 1]);
    assert.equal(btn("mine").getAttribute("aria-pressed"), "false");
    assert.equal(q(".ad-thread").dataset.thread, "root");
    assert.equal(key(btn("all"), "f", { metaKey: true }), false);
    assert.equal(doc.activeElement, q(".ad-query"));
    search("devis emile prepa");
    assert.equal(q(".ad-hit").dataset.comment, "answer");
    assert.ok(q("[data-comment=root]"));
    assert.equal(q("img"), null);
    key(q(".ad-query"), "Enter");
    assert.equal(q(".ad-hit").dataset.scrolled, "yes");
    btn("clear").click();
    assert.equal(doc.activeElement, q(".ad-query"));
    key(q(".ad-query"), "Escape");
    assert.equal(doc.activeElement, btn("search"));
    assert.equal(q(".ad-find").hidden, true);
    btn("reset").click();
    assert.deepEqual(counts(), [2, 1, 3]);
    btn("search").click();
    search("confidential");
    assert.deepEqual(counts(), [0, 0, 0]);
    assert.equal(q(".ad-results").textContent, "0 threads");
    btn("reset-empty").click();
    assert.equal(doc.activeElement, btn("all"));
    assert.equal(q(".ad-results").textContent, "3 threads");
    assert.deepEqual(calls, [["discussionList", undefined]]);
  },
);

test(
  "search stays within the open record and works with earlier comments in French and Spanish",
  options,
  async (t) => {
    for (const [lang, all, reset] of [
      ["fr", "Tous", "Réinitialiser les filtres"],
      ["es", "Todos", "Restablecer filtros"],
    ]) {
      const { win, calls, q, btn, key, search } = setup(t, lang);
      await win.AtlasDiscussion.open({
        id: "row",
        title: "Card",
        comments: [{ text: "Ancienne note", name: "Auteur" }],
      });
      assert.ok(btn("all").textContent.includes(all));
      key(btn("open"), "f", { ctrlKey: true });
      search("ancienne");
      assert.equal(q(".ad-hit").dataset.comment, "history0");
      btn("participated").click();
      assert.equal(btn("reset-empty").textContent, reset);
      assert.deepEqual(calls, [["discussionList", "row"]]);
    }
  },
);

test(
  "losing access while searching drops results and prevents reopening the local index",
  options,
  async (t) => {
    const { win, doc, q, btn, key, search } = setup(t);
    const get = win.api;
    win.api = async (...args) => ({
      ...(await get(...args)),
      canComment: true,
    });
    await win.AtlasDiscussion.open();
    btn("search").click();
    search("devis");
    assert.ok(q(".ad-hit"));
    win.api = async () => {
      throw Object.assign(Error("Denied"), { status: 403 });
    };
    btn("resolve").click();
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(q(".ad-feed").children.length, 0);
    assert.equal(doc.activeElement, btn("back"));
    key(btn("back"), "f", { ctrlKey: true });
    search("question");
    assert.equal(q(".ad-find").hidden, true);
    assert.equal(q(".ad-thread"), null);
    assert.equal(q(".ad-write").hidden, true);
  },
);
