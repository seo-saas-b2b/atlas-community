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

for (const [lang, scopeText, expired, unavailable] of [
  [
    "en",
    "add and update its records",
    "Expires within 72 hours",
    "Usage unavailable",
  ],
  ["fr", "modifier ses fiches", "Expire sous 72 h", "Suivi indisponible"],
  [
    "es",
    "actualizar registros",
    "Caduca en 72 h o menos",
    "Seguimiento no disponible",
  ],
]) {
  test("Database edit preview and grant activity in " + lang, (t) => {
    const { w, env, ui, root, q } = open(t, lang);
    const page = { id: "db1", title: "Public <draft>", db: { rows: [] } };
    const plain = { id: "plain", title: "Simple" };
    const expires = Date.now() + 60000;
    ui.connect({
      ...env,
      w: { name: "Example", restricted: ["private"] },
      me: {},
      p: page,
      pages: [page, plain, { id: "private", title: "Hidden", db: {} }],
      keys: [
        {
          role: "editor",
          label: "Robot",
          scope: "database",
          pid: page.id,
          expires,
          lastUsed: Date.now() - 120000,
          expiringSoon: true,
        },
        {
          role: "viewer",
          label: "Older",
          expires: expires + 604800000,
          lastUsed: null,
        },
        { role: "viewer", label: "Unknown", expires: expires + 864000000 },
      ],
    });
    const edit = q('[data-v="editor"]');
    assert.ok(!edit.hidden && !edit.disabled);
    assert.ok(q("#scope-note").textContent.includes(scopeText));
    assert.equal(q("#keyscope").options.length, 2);
    assert.equal(q("draft"), null);
    q("#keyscope").value = plain.id;
    q("#keyscope").dispatchEvent(new w.Event("change"));
    assert.ok(edit.hidden && edit.disabled);
    q('[data-tab="access"]').click();
    assert.equal(root.querySelectorAll(".agent-expiry").length, 1);
    assert.equal(q(".agent-expiry").textContent, expired);
    const usage = [...root.querySelectorAll(".agent-last-used")].map(
      (x) => x.textContent,
    );
    assert.equal(new Set(usage).size, 3);
    assert.equal(usage[2], unavailable);
    assert.ok(!root.textContent.includes("Hidden"));
  });
}
