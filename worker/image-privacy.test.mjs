import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { JSDOM } from "jsdom";
import { cookie, cookieHash } from "../cloudflare/auth.mjs";
import { imagePrivacy, imagesAllowed } from "../cloudflare/image-privacy.mjs";

const origin = "https://atlas.test";
const newSession = (base = origin) =>
  cookie(new URL(base), randomBytes(32).toString("hex"), 60)["Set-Cookie"]
    .split(";")[0];
function request(session, choice = "allow", base = origin, extra = {}) {
  return new Request(base + "/api/imagePrivacy", {
    method: "POST",
    headers: {
      origin: base,
      cookie: session,
      "sec-fetch-site": "same-origin",
      "x-atlas-remote-images": choice,
      ...extra,
    },
  });
}

test("External image opt-in belongs to exactly one login and clears on request", async () => {
  const loggedIn = newSession();
  const req = request(loggedIn);
  assert.equal(await imagesAllowed(req), false);
  const allow = await imagePrivacy(req);
  assert.equal(allow.status, 204);
  assert.equal(allow.body, null);
  const set = allow.headers.get("set-cookie");
  assert.match(set, /^__Host-atlas-images=[0-9a-f]{64}; Path=\/; HttpOnly; SameSite=Strict; Secure$/);
  assert.ok(!set.includes(loggedIn.split("=")[1]));
  assert.ok(!set.includes(await cookieHash(req)));
  const flag = set.split(";")[0];
  const both = loggedIn + "; " + flag;
  assert.equal(await imagesAllowed(request(both)), true);
  for (const value of [
    flag,
    newSession() + "; " + flag,
    both + "; " + flag,
    both + "; " + newSession(),
    both + "1",
  ])
    assert.equal(await imagesAllowed(request(value)), false);
  const revoke = await imagePrivacy(request(both, "block"));
  assert.equal(revoke.status, 204);
  assert.match(revoke.headers.get("set-cookie"), /^__Host-atlas-images=; .*Max-Age=0$/);
});

test("Preference changes require a same-origin POST and an unambiguous choice", async () => {
  const session = newSession();
  for (const req of [
    new Request(origin + "/api/imagePrivacy", { headers: { cookie: session } }),
    request(""),
    request(session, "on"),
    request(session, "allow", origin, { origin: "https://other.test" }),
    request(session, "allow", origin, { "sec-fetch-site": "same-site" }),
    request(session, "allow", "http://atlas.test"),
  ]) {
    const response = await imagePrivacy(req);
    assert.ok([401, 403].includes(response.status));
    assert.equal(response.headers.get("set-cookie"), null);
  }
  const loopback = "http://127.0.0.1:8787";
  const allowed = await imagePrivacy(request(newSession(loopback), "allow", loopback));
  assert.match(allowed.headers.get("set-cookie"), /^atlas-images-local-8787=/);
});

const src = (file) =>
  readFileSync(new URL("./ui/" + file, import.meta.url), "utf8");
const app = src("app.js");
const scripts = ["dropdown", "i18n", "i18n-app", "i18n-decoration", "icons", "decoration"]
  .map((name) => src(name + ".js"))
  .join("\n");
function setup(t, policy = "off", language = "en") {
  const { window } = new JSDOM(src("index.html"), {
    url: origin,
    runScripts: "outside-only",
    pretendToBeVisual: true,
  });
  t.after(() => window.close());
  const q = (s) => window.document.querySelector(s);
  const meta = q('meta[name="atlas-remote-images"]');
  assert.equal(meta.content, "off");
  meta.content = policy;
  window.matchMedia = () => ({ matches: false });
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  const state = { allowSave: true, requests: [], reloads: 0 };
  window.testState = state;
  window.fetch = async (path, options) => {
    state.requests.push({ path, options });
    return new Response(null, { status: 204 });
  };
  // Mount the actual policy panel without booting a workspace.
  window.eval(scripts + `
    (() => {
      const tr = window.AtlasI18n.t;
      const modal = document.querySelector("#modal");
      const box = (title, html) => { modal.innerHTML = html; modal.open = true; };
      const flush = async () => window.testState.allowSave;
      const location = { reload() { window.testState.reloads++; } };
      const toast = (msg) => { window.testState.error = msg; };
      ${app.slice(app.indexOf("const imagePolicy ="), app.indexOf("function setupLanguage("))}
      window.settingsPanel = imagePrivacySettings;
      window.settingsEntry = imagePrivacyEntry;
    })();
  `);
  window.AtlasI18n.use(language);
  return { window, q, ui: window.AtlasDecoration, state, meta };
}

const remote = Object.freeze({
  cover: true,
  coverImage: "https://images.unsplash.com/photo-sample",
});

test("Blocked cover, icon and Unsplash controls keep the upload route available", (t) => {
  const { ui, q, window } = setup(t);
  const launch = { onPick() {}, upload: async () => ({ url: "/media/local" }) };
  const page = q("#root");
  page.innerHTML = ui.cover(remote, false);
  assert.doesNotMatch(page.innerHTML, /unsplash|<img|download|position"/);
  assert.match(page.textContent, /External image blocked/);
  assert.match(ui.cover({ cover: true, coverImage: "/media/demo" }, true), /src="\/media\/demo"/);
  assert.match(ui.icon("/media/test"), /src="\/media\/test"/);
  ui.bindCover({ ...launch, element: page, current: remote });
  q('[data-dec="change"]').click();
  q('button[data-tab="unsplash"]').click();
  assert.equal(q(".dec-menu img"), null);
  assert.equal(q("[data-photo-query]"), null);
  assert.match(q(".dec-tip").textContent, /Settings → External images/);
  q('[data-dec="local"]').click();
  assert.ok(q('input[type="file"]'));
  ui.close();
  ui.chooseIcon({ ...launch, anchor: page, current: "" });
  q('button[data-tab="link"]').click();
  assert.equal(q('input[type="url"]'), null);
  assert.match(q(".dec-tip").textContent, /Settings → External images/);
  assert.equal(window.testState.requests.length, 0);
});

test("Each session can opt in from Settings after saving, and restore the private policy", async (t) => {
  for (const mode of ["off", "on"]) {
    const { window, q, ui, state } = setup(t, mode);
    const active = mode === "on";
    assert.equal(ui.cover(remote, true).includes(remote.coverImage), active);
    assert.match(window.settingsEntry(), active ? /Allowed/ : /Blocked/);
    window.settingsPanel();
    assert.match(q("#modal").textContent, /IP address/);
    const change = q("[data-change-images]");
    state.allowSave = false;
    await change.onclick();
    assert.equal(state.requests.length, 0);
    assert.equal(change.disabled, false);
    state.allowSave = true;
    await change.onclick();
    assert.equal(state.reloads, 1);
    assert.equal(state.requests.length, 1);
    const { path, options } = state.requests[0];
    assert.equal(path, "/api/imagePrivacy");
    assert.equal(options.method, "POST");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.headers["X-Atlas-Remote-Images"], active ? "block" : "allow");
    assert.equal(options.body, undefined);
    assert.equal(state.error, undefined);
    if (active) {
      assert.match(q("meta[http-equiv]").content, /img-src 'self' blob: data:/);
      assert.doesNotMatch(ui.cover(remote, true), /unsplash/);
    }
  }
});

test("The administrator's local-only setting removes the opt-in for every language", (t) => {
  for (const [language, phrase] of [["en", /administrator/], ["es", /administrador/], ["fr", /administrateur/]]) {
    const { window, q, ui, state } = setup(t, "locked", language);
    window.settingsPanel();
    assert.match(q("#modal").textContent, phrase);
    assert.equal(q("[data-change-images]"), null);
    ui.chooseCover({ current: {}, onPick() {}, anchor: q("#root") });
    q('button[data-tab="unsplash"]').click();
    assert.match(q(".dec-tip").textContent, phrase);
    assert.equal(q(".dec-menu img"), null);
    assert.equal(state.requests.length, 0);
  }
});
