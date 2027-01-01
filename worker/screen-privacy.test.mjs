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

test("Only a server recheck reveals the editor or changes identity after a tab signal", async (t) => {
  const w = client(t, "screen-privacy");
  const doc = w.document;
  doc.title = "Fictional page";
  let channel,
    exits = 0;
  const sent = [],
    pending = [];
  w.BroadcastChannel = class {
    constructor(name) {
      this.name = name;
      channel = this;
    }
    postMessage(data) {
      sent.push(data);
    }
    close() {
      this.closed = true;
    }
  };
  const privacy = w.AtlasScreenPrivacy({
    identity: "example",
    validate: () => new Promise((resolve) => pending.push(resolve)),
    exit: () => {
      exits++;
    },
  });
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const covered = () => doc.documentElement.hasAttribute("data-atlas-covered");
  assert.equal(channel.name, "atlas-session");
  privacy.notify();
  assert.deepEqual(sent, ["recheck"]);
  channel.onmessage({ data: "example" });
  assert.equal(pending.length, 0);
  channel.onmessage({ data: "recheck" });
  assert.ok(covered());
  assert.equal(doc.title, "Atlas");
  doc.title = "Updated title";
  await tick();
  assert.equal(doc.title, "Atlas");
  channel.onmessage({ data: "recheck" });
  pending.shift()("example");
  await tick();
  assert.ok(covered(), "A delayed success cannot uncover a newer check");
  pending.shift()("example");
  await tick();
  assert.ok(!covered());
  assert.equal(doc.title, "Updated title");
  Object.defineProperty(doc, "hidden", { value: true });
  doc.dispatchEvent(new w.Event("visibilitychange"));
  channel.onmessage({ data: "recheck" });
  pending.shift()("changed");
  await tick();
  assert.equal(exits, 1);
  assert.ok(covered());
  assert.equal(doc.title, "Atlas");
  privacy.stop();
  assert.ok(channel.closed);
  channel.onmessage({ data: "recheck" });
  assert.equal(pending.length, 0);
});

test("Vault background lock completes after a slow save and clears detached form fields", async (t) => {
  const w = client(t, "screen-privacy");
  const doc = w.document;
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  let lock, finish;
  w.setTimeout = (fn, delay) => {
    if (delay === 60000) lock = fn;
  };
  // Only test lifecycle here. The crypto code has separate round-trip checks.
  Object.defineProperty(w.crypto, "subtle", { value: crypto.subtle });
  w.AtlasVaultCrypto = {
    derive: async () => ({}),
    decrypt: async () => [],
    encrypt: async () => ({}),
    check() {},
  };
  w.eval(readFileSync(new URL("./ui/vault.js", import.meta.url), "utf8"));
  await w.AtlasVault.open({
    uid: "example",
    lang: "en",
    icon: () => "",
    api: async (_, data) =>
      data.record
        ? new Promise((resolve) => {
            finish = resolve;
          })
        : { record: { revision: 1 } },
  });
  doc.querySelector("[data-field=phrase]").value = "sample";
  doc.querySelector("[data-go]").click();
  await tick();
  doc.querySelector("[data-vault=create]").click();
  await tick();
  const field = doc.querySelector(".av-body");
  field.value = "Fictional draft";
  field.dispatchEvent(new w.Event("input", { bubbles: true }));
  Object.defineProperty(doc, "hidden", { value: true });
  doc.dispatchEvent(new w.Event("visibilitychange"));
  await tick();
  lock();
  assert.ok(doc.querySelector("#atlas-vault"), "Do not discard a pending save");
  finish();
  await tick();
  assert.equal(doc.querySelector("#atlas-vault"), null);
  assert.equal(field.value, "");
});
