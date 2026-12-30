import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
function client(t, file) {
  const { window: w } = new JSDOM(
    "<!doctype html><html lang='en'><body><main>Example</main></body></html>",
    { runScripts: "outside-only", pretendToBeVisual: true },
  );
  t.after(() => w.close());
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  w.eval(
    readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
  );
  return w;
}
test("Review edits only the outbound copy, including when a reference looks like markup", async (t) => {
  const w = client(t, "send-review"),
    doc = w.document;
  const source = "person@example.invalid </textarea><img alt=sample>";
  const result = w.AtlasSendReview.review(
    "Contact team@example.invalid",
    source,
  );
  assert.equal(doc.querySelector("img"), null);
  assert.equal(await w.AtlasSendReview.review("duplicate", "request"), null);
  doc.querySelector("[data-mask]").click();
  assert.equal(
    doc.querySelectorAll("textarea")[1].value,
    "[email] </textarea><img alt=sample>",
  );
  doc.querySelector("[data-clear]").click();
  doc.querySelector("[data-send]").click();
  const copy = await result;
  assert.equal(copy.text, "");
  assert.equal(copy.prompt, "Contact [email]");
  assert.equal(copy.reviewed, true);
  assert.equal(doc.querySelector("dialog"), null);
});
test("Cancellation never returns approved text in any supported language", async (t) => {
  const w = client(t, "send-review"),
    doc = w.document;
  for (const [lang, action] of [
    ["en", "Cancel"],
    ["fr", "Annuler"],
    ["es", "Cancelar"],
  ]) {
    doc.documentElement.lang = lang;
    const pending = w.AtlasSendReview.review("Question", "Private draft");
    const button = doc.querySelector("[data-cancel]");
    assert.equal(button.textContent, action);
    button.click();
    assert.equal(await pending, null);
    assert.ok(!doc.body.innerHTML.includes("Private draft"));
  }
});
test("A restored editor stays covered offline and exits on a different identity", async (t) => {
  const w = client(t, "screen-privacy"),
    doc = w.document;
  let calls = 0,
    exited = false;
  w.AtlasScreenPrivacy({
    identity: "first",
    validate: async () => {
      if (!calls++) throw Error("offline");
      return calls === 2 ? "first" : "second";
    },
    exit: () => {
      exited = true;
    },
  });
  const tick = () => new Promise((r) => setImmediate(r));
  const covered = () => doc.documentElement.hasAttribute("data-atlas-covered");
  w.dispatchEvent(new w.PageTransitionEvent("pagehide", { persisted: true }));
  assert.equal(covered(), true);
  w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted: true }));
  await tick();
  assert.equal(covered(), true);
  assert.equal(doc.querySelector("button").hidden, false);
  doc.querySelector("button").click();
  await tick();
  assert.equal(covered(), false);
  assert.equal(exited, false);
  w.dispatchEvent(new w.PageTransitionEvent("pageshow", { persisted: true }));
  await tick();
  assert.equal(exited, true);
  assert.equal(covered(), true);
});
