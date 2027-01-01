import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";
import { frontend } from "../cloudflare/frontend.mjs";

function open(t, lang = "en") {
  const { window: w } = new JSDOM("<dialog open></dialog>", {
    url: "https://demo.example",
    runScripts: "outside-only",
  });
  t.after(() => w.close());
  for (const file of ["i18n", "i18n-app", "i18n-sharing", "agent-setup"])
    w.eval(
      readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
    );
  w.AtlasI18n.use(lang);
  const root = w.document.querySelector("dialog");
  const esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  const env = {
    box: (_, html) => (root.innerHTML = html),
    modal: root,
    mini: () => "",
    ico: () => "",
    esc,
    btn: (a, i, text, v) =>
      `<button data-a="${a}" data-v="${v}">${text}</button>`,
  };
  return {
    w,
    root,
    env,
    ui: w.AtlasAgentSetup,
    q: (s) => root.querySelector(s),
  };
}

for (const [lang, heading] of [
  ["en", "Connect"],
  ["fr", "Connexion"],
  ["es", "Conectar"],
]) {
  test(
    "Bounded agent page picker with explicit workspace access in " + lang,
    (t) => {
      const { w, root, env, ui, q } = open(t, lang);
      const pages = Array.from({ length: 156 }, (_, i) => ({
        id: "x" + i,
        title: "Page " + i,
      }));
      pages.push(
        { id: "child", parent: "x2", title: "Restricted child" },
        { id: "gone", deleted: true, title: "Removed" },
      );
      ui.connect({
        ...env,
        w: { restricted: ["x2"], name: "Test" },
        me: {},
        pages,
        p: pages[155],
        keys: [],
      });
      assert.equal(q('[data-tab="connect"]').textContent, heading);
      const scope = q("#keyscope");
      assert.equal(scope.value, "x155");
      assert.equal(scope.options.length, 80);
      const filter = q("#agent-filter");
      for (const term of ["Restricted child", "Removed", "Page 155"]) {
        filter.value = term;
        filter.dispatchEvent(new w.Event("input"));
        assert.equal(scope.options.length, term === "Page 155" ? 2 : 1);
        assert.ok(q('[data-v="viewer"]').disabled);
        assert.ok(q('[data-v="editor"]').disabled);
      }
      scope.value = "x155";
      scope.dispatchEvent(new w.Event("change"));
      assert.equal(q('[data-v="viewer"]').disabled, false);
      q("#agent-scope").value = "all";
      q("#agent-scope").dispatchEvent(new w.Event("change"));
      assert.equal(q('[data-v="editor"]').hidden, false);
      assert.equal(scope.value, "");
      assert.ok(!root.textContent.includes("Restricted child"));
    },
  );
}

test("A revealed credential is hidden on backgrounding and discarded when its panel closes", async (t) => {
  const { w, env, root, ui, q } = open(t);
  const fake = "ephemeral-" + crypto.randomUUID();
  ui.showToken({ ...env, token: fake, role: "viewer", pageId: "x" });
  const reveal = q("#token-show"),
    field = q("#link");
  assert.ok(!root.innerHTML.includes(fake));
  reveal.click();
  assert.equal(field.value, "Bearer " + fake);
  assert.ok(!root.innerHTML.includes(fake));
  w.document.dispatchEvent(new w.Event("visibilitychange"));
  assert.ok(field.hidden && !field.value);
  root.replaceChildren();
  await Promise.resolve();
  reveal.click();
  assert.equal(field.value.includes(fake), false);
  assert.equal(w.localStorage.length, 1); // Language preference only
  assert.equal(w.sessionStorage.length, 0);
});

test("Signed-in startup serves only four script and style assets and leaves the vault on demand", () => {
  const files = frontend(),
    index = files["/index.html"];
  const paths = Array.from(
    index.matchAll(/(?:href|src)="([^"]+\.(?:js|css))"/g),
    (x) => "/" + x[1],
  );
  assert.deepEqual(paths, [
    "/theme.js",
    "/style.css",
    "/atlas-ui.js",
    "/app.js",
  ]);
  for (const path of paths) assert.ok(files[path].length > 256);
  assert.ok(files["/vault.js"]);
  assert.ok(
    paths.reduce((total, path) => total + Buffer.byteLength(files[path]), 0) <
      1400000,
  );
});

for (const event of ["pagehide", "atlas-session-end"]) {
  test("Agent credentials are discarded immediately on " + event, async (t) => {
    const { w, root, ui, env, q } = open(t);
    root.close = () => {
      root.open = false;
    };
    Object.defineProperty(w.document, "hidden", { value: false });
    let decline;
    Object.defineProperty(w.navigator, "clipboard", {
      value: {
        writeText: () =>
          new Promise((_, reject) => {
            decline = reject;
          }),
      },
    });
    ui.showToken({
      ...env,
      token: crypto.randomUUID(),
      role: "viewer",
      pageId: "x",
    });
    const field = q("#link");
    const show = q("#token-show");
    show.click();
    assert.ok(field.value);
    q("#token-only").click();
    assert.ok(field.hidden && !field.value);
    show.click();
    assert.ok(field.value);
    w.dispatchEvent(new w.Event(event));
    assert.ok(!root.open && field.hidden && !field.value);
    decline(new Error());
    await Promise.resolve();
    show.click();
    assert.ok(field.hidden && !field.value);
  });
}
