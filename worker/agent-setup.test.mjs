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

const oauthProvider = {
  issuer: "https://identity.example.invalid/teams/alpine",
  resource: "https://demo.example/v1/mcp",
};

for (const [language, heading, mode] of [
  ["en", "Approve an OAuth client", "Read-only OAuth"],
  ["fr", "Autoriser un client OAuth", "OAuth en lecture seule"],
  ["es", "Autorizar un cliente OAuth", "OAuth de solo lectura"],
]) {
  test("OAuth approval confirms one page and opens Access in " + language, async (t) => {
    const { w, root, env, ui, q } = open(t, language);
    const page = { id: "project", title: "Project <draft>" };
    const database = { id: "records", title: "Project", db: {} };
    const hidden = { id: "hidden", title: "Private fixture" };
    const active = {
      hash: "oauth-revoke-id",
      label: "Team client",
      oauth: true,
      role: "viewer",
      pid: database.id,
      expires: Date.now() + 90 * 24 * 60 * 60 * 1000,
      lastUsed: null,
    };
    const old = { ...active, hash: "bearer-revoke-id", oauth: false, label: "Old connection" };
    let finish;
    const approve = t.mock.fn(() => new Promise((resolve) => { finish = resolve; }));
    const revoke = t.mock.fn(() => Promise.resolve());
    ui.connect({
      ...env,
      mini: (action, _icon, title, id) =>
        `<button type="button" data-a="${action}" data-v="${env.esc(id)}" aria-label="${env.esc(title)}"></button>`,
      w: { name: "Sample", restricted: [hidden.id] },
      me: {},
      pages: [page, database, hidden],
      p: page,
      keys: [old],
      oauth: oauthProvider,
      approveOAuth: approve,
      revoke,
    });
    const details = q(".agent-oauth");
    assert.equal(details.open, false);
    assert.equal(details.querySelector("summary").textContent, heading);
    details.open = true;
    assert.deepEqual([...details.querySelectorAll("code")].map((item) => item.textContent), [oauthProvider.issuer, oauthProvider.resource]);
    const form = details.querySelector("form");
    const { label, clientId, subject, days, confirmed } = form.elements;
    assert.deepEqual([...form.querySelectorAll("input")].map((field) => field.type), ["text", "text", "text", "checkbox"]);
    assert.deepEqual([...days.options].map((option) => option.value), ["1", "7", "30", "90"]);
    const button = form.querySelector('button[type="submit"]');
    assert.equal(button.disabled, true);
    assert.ok(confirmed.parentElement.textContent.includes(page.title));
    assert.equal(q("draft"), null);
    assert.ok(!root.textContent.includes(hidden.title));

    label.value = " Team client ";
    clientId.value = " registered-client ";
    subject.value = " subject-001 ";
    days.value = "90";
    confirmed.click();
    assert.equal(button.disabled, false);
    const scopeType = q("#agent-scope");
    scopeType.value = "all";
    scopeType.dispatchEvent(new w.Event("change"));
    assert.ok(confirmed.disabled && button.disabled);
    assert.equal(approve.mock.callCount(), 0);
    scopeType.value = "one";
    scopeType.dispatchEvent(new w.Event("change"));
    assert.ok(!confirmed.checked && button.disabled);
    confirmed.click();

    const picker = q("#keyscope");
    picker.value = database.id;
    picker.dispatchEvent(new w.Event("change"));
    assert.ok(confirmed.parentElement.textContent.includes(picker.selectedOptions[0].textContent));
    assert.ok(!confirmed.checked && button.disabled);
    confirmed.click();
    clientId.dispatchEvent(new w.Event("input", { bubbles: true }));
    assert.ok(!confirmed.checked && button.disabled);
    confirmed.click();
    button.click();
    button.click();
    assert.equal(approve.mock.callCount(), 1);
    const [payload] = approve.mock.calls[0].arguments;
    assert.deepEqual({ ...payload }, {
      clientId: "registered-client",
      subject: "subject-001",
      pageId: "records",
      label: "Team client",
      days: 90,
    });
    finish([old, { ...active, token: "synthetic-credential-not-for-the-ui" }]);
    await new Promise(setImmediate);
    assert.equal(q('[data-tab="access"]').getAttribute("aria-pressed"), "true");
    assert.equal(q('[data-pane="access"]').hidden, false);
    assert.ok(q('[data-tab="access"]').textContent.endsWith("(2)"));
    const entry = q('[data-v="oauth-revoke-id"]').closest(".agent-token");
    assert.equal(entry.querySelector(".agent-role").textContent, mode);
    assert.ok(entry.textContent.includes(database.title));
    assert.ok(!root.innerHTML.includes("synthetic-credential-not-for-the-ui"));
    assert.ok(!root.innerHTML.includes("subject-001"));
    assert.equal(form.elements.subject.value, "");
    assert.equal(w.localStorage.length, 1);
    assert.equal(w.sessionStorage.length, 0);
    w.confirm = () => true;
    q(".agent-bulk").click();
    assert.deepEqual([...revoke.mock.calls[0].arguments[0]], [old.hash, active.hash]);
  });
}

test("Disabled OAuth hides approval but existing connections can still be revoked", (t) => {
  const { env, q, ui } = open(t);
  ui.connect({
    ...env,
    mini: (action) => `<button type="button" data-a="${action}"></button>`,
    w: { name: "Sample" },
    me: {},
    pages: [],
    keys: [{ oauth: true, role: "viewer", label: "Old OAuth client", expires: Date.now() + 60000 }],
    approveOAuth: () => assert.fail("OAuth is disabled"),
    start: "access",
  });
  assert.equal(q(".agent-oauth"), null);
  assert.equal(q(".agent-role").textContent, "Read-only OAuth");
  assert.ok(q('[data-pane="access"] [data-a="unkey"]'));
});

test("OAuth approval from an eligible page shows a private-data-free error and requires reconfirmation", async (t) => {
  const { w, env, ui, root, q } = open(t);
  const page = { id: "sample", title: "Sample page" };
  const approve = t.mock.fn(async () => {
    throw Object.assign(Error("sensitive-looking upstream diagnostic"), { status: 409 });
  });
  ui.connect({
    ...env,
    w: { name: "Sample" },
    me: {},
    pages: [page],
    p: page,
    keys: [],
    oauth: oauthProvider,
    approveOAuth: approve,
  });
  q(".agent-oauth").open = true;
  const form = q(".agent-oauth form");
  const { label, clientId, subject, confirmed } = form.elements;
  const button = form.querySelector('button[type="submit"]');
  label.value = "Sample client";
  clientId.value = "client-fixture";
  subject.value = "incomplete\tvalue";
  confirmed.click();
  assert.equal(button.disabled, true);
  assert.equal(approve.mock.callCount(), 0);
  subject.value = "subject-fixture";
  subject.dispatchEvent(new w.Event("input", { bubbles: true }));
  confirmed.click();
  button.click();
  await new Promise(setImmediate);
  assert.equal(approve.mock.callCount(), 1);
  assert.equal(q('[data-tab="connect"]').getAttribute("aria-pressed"), "true");
  assert.match(q(".agent-oauth-status").textContent, /Revoke the existing approval/);
  assert.ok(!root.textContent.includes("sensitive-looking upstream diagnostic"));
  assert.ok(!confirmed.checked && button.disabled);
  assert.equal(clientId.value, "client-fixture");
});

for (const lang of ["en", "fr", "es"]) {
  test("Restricted database fields require selection and preserve read access in " + lang, (t) => {
    const { w, env, ui, q, root } = open(t, lang);
    const page = { id: "db", title: "Tasks", db: { rows: [], fieldAliases: { status: "alias", title: "custom" }, properties: [
      { id: "alias", name: "Alias", type: "status" },
      { id: "custom", name: "Custom <field>", type: "datetime" },
      { id: "calc", name: "Computed", type: "formula" },
    ] } };
    ui.connect({ ...env, w: { name: "Workspace" }, me: {}, pages: [page], p: page,
      keys: [{ role: "editor", scope: "database", pid: "db", label: "Limited", writeFields: ["custom"], expires: Date.now() + 60000 }] });
    assert.equal(ui.selectedFields(root), undefined);
    assert.equal(q('[value="alias"]'), null);
    assert.equal(q('[value="calc"]'), null);
    assert.ok(q('[value="custom"]'));
    assert.equal(q("field"), null);
    q("#agent-restrict").click();
    assert.deepEqual([...ui.selectedFields(root)], []);
    assert.ok(q('[data-v="editor"]').disabled);
    assert.ok(!q('[data-v="viewer"]').disabled);
    q('#agent-field-scope [value="custom"]').click();
    assert.deepEqual([...ui.selectedFields(root)], ["custom"]);
    assert.ok(!q('[data-v="editor"]').disabled);
    q('[data-tab="access"]').click();
    assert.ok(q(".agent-token").textContent.includes("Custom <field> (custom)"));
    ui.showToken({ ...env, token: "fake", pageId: "db", role: "editor", page, writeFields: ["custom"] });
    assert.ok(q("#agent-secret").textContent.includes("Custom <field> (custom)"));
  });
}

test("Grant check accepts only update_row when title is excluded", async (t) => {
  const { w, ui } = open(t);
  const names = ["list_pages", "get_schema", "update_row"];
  w.fetch = async (_url, request) => {
    const { id, method, params } = JSON.parse(request.body);
    const base = { resultType: "complete", _meta: { "io.modelcontextprotocol/serverInfo": { name: "atlas" } } };
    const result = method === "server/discover" ? { ...base, supportedVersions: ["2026-07-28"], capabilities: { tools: {} } }
      : method === "tools/list" ? { ...base, tools: names.map((name) => ({ name, annotations: { readOnlyHint: name !== "update_row" } })) }
      : { ...base, content: [{ text: JSON.stringify(params.name === "get_schema"
        ? { writeFields: ["status"] }
        : [{ id: "db" }]) }] };
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id, result }) };
  };
  await ui.check("fake", "db", "editor", () => {}, undefined, ["status"]);
  await assert.rejects(ui.check("fake", "db", "editor", () => {}, undefined, ["due"]));
  await assert.rejects(ui.check("fake", "db", "editor", () => {}, undefined, ["title"]));
});

for (const lang of ["en", "fr", "es"]) {
  test(
    "Restricted reads require an explicit writable subset in " + lang,
    (t) => {
      const { env, ui, q, root } = open(t, lang);
      const page = {
        id: "db",
        title: "Tasks",
        db: {
          fieldAliases: { status: "alias" },
          properties: [
            { id: "custom", name: "Custom", type: "text" },
            { id: "alias", type: "text" },
            { id: "formula", type: "formula" },
            { id: "attachments", type: "text" },
          ],
        },
      };
      ui.connect({
        ...env,
        w: { name: "Workspace" },
        me: {},
        pages: [page],
        p: page,
        keys: [
          {
            role: "viewer",
            scope: "database",
            pid: "db",
            label: "Limited",
            readFields: ["custom"],
            expires: Date.now() + 60000,
          },
        ],
      });
      for (const id of [
        "notes",
        "emoji",
        "background",
        "alias",
        "formula",
        "attachments",
      ])
        assert.equal(q(`#agent-read-fields [value="${id}"]`), null);
      q("#agent-read-restrict").click();
      assert.deepEqual([...ui.selectedReadFields(root)], []);
      assert.ok(
        q('[data-v="viewer"]').disabled && q('[data-v="editor"]').disabled,
      );
      q('#agent-read-fields [value="custom"]').click();
      assert.ok(
        !q('[data-v="viewer"]').disabled && q('[data-v="editor"]').disabled,
      );
      q("#agent-restrict").click();
      assert.ok(q('#agent-field-scope [value="status"]').disabled);
      assert.ok(q('[data-v="editor"]').disabled);
      q('#agent-field-scope [value="custom"]').click();
      assert.ok(!q('[data-v="editor"]').disabled);
      q('[data-tab="access"]').click();
      assert.match(q(".agent-token").textContent, /Custom \(custom\)/);
      ui.showToken({
        ...env,
        token: "fake",
        pageId: "db",
        role: "viewer",
        page,
        readFields: ["custom"],
      });
      assert.match(q("#agent-secret").textContent, /Custom \(custom\)/);
    },
  );
}

test("Grant check verifies readable schema for a viewer", async (t) => {
  const { w, ui } = open(t);
  w.fetch = async (_url, request) => {
    const { id, method, params } = JSON.parse(request.body);
    const base = {
      resultType: "complete",
      _meta: { "io.modelcontextprotocol/serverInfo": { name: "atlas" } },
    };
    const result =
      method === "server/discover"
        ? {
            ...base,
            supportedVersions: ["2026-07-28"],
            capabilities: { tools: {} },
          }
        : method === "tools/list"
          ? {
              ...base,
              tools: ["list_pages", "get_schema"].map((name) => ({
                name,
                annotations: { readOnlyHint: true },
              })),
            }
          : {
              ...base,
              content: [
                {
                  text: JSON.stringify(
                    params.name === "get_schema"
                      ? { readFields: ["status"] }
                      : [{ id: "db" }],
                  ),
                },
              ],
            };
    return { ok: true, json: async () => ({ jsonrpc: "2.0", id, result }) };
  };
  await ui.check("fake", "db", "viewer", () => {}, undefined, undefined, [
    "status",
  ]);
  await assert.rejects(
    ui.check("fake", "db", "viewer", () => {}, undefined, undefined, ["due"]),
  );
});

test("OAuth column consent follows the selected readable fields", async (t) => {
  const { env, q, ui, w } = open(t);
  const database = { id: "db", title: "Tasks", db: { rows: [] } };
  const approve = t.mock.fn(async () => []);
  ui.connect({ ...env, w: { name: "Sample" }, me: {}, pages: [database], p: database, keys: [], oauth: oauthProvider, approveOAuth: approve });
  const form = q(".agent-oauth form");
  const { label, clientId, subject, confirmed } = form.elements;
  label.value = "Reader";
  clientId.value = "client";
  subject.value = "subject";
  q("#agent-read-restrict").click();
  assert.equal(q(".agent-oauth").hidden, false);
  confirmed.click();
  assert.equal(form.querySelector('button[type="submit"]').disabled, true);
  q('#agent-read-fields input[value="status"]').click();
  assert.equal(confirmed.checked, false);
  assert.match(confirmed.parentElement.textContent, /status/i);
  confirmed.click();
  form.querySelector('button[type="submit"]').click();
  assert.deepEqual({ ...approve.mock.calls[0].arguments[0], readFields: [...approve.mock.calls[0].arguments[0].readFields] }, {
    label: "Reader", clientId: "client", subject: "subject", pageId: "db", days: 7,
    scope: "database-columns", readFields: ["status"],
  });
  await new Promise(setImmediate);
});
