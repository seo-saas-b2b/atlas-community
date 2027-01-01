import assert from "node:assert/strict";
import { test } from "node:test";
import { randomBytes, pbkdf2Sync } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const origin = "https://workspace.test";
const fixture = readFileSync(
  new URL("../cloudflare/login.html", import.meta.url),
  "utf8",
);
const source = readFileSync(
  new URL("./ui/members.js", import.meta.url),
  "utf8",
);
const salt = randomBytes(32).toString("base64");
const password = randomBytes(18).toString("hex");
const email = "reader@example.invalid";
const derived = (p) =>
  pbkdf2Sync(p, salt + ":collaborator:" + email, 600000, 32, "sha256").toString(
    "hex",
  );
function fakeBrowser(t, html) {
  const { window: w } = new JSDOM(html, {
    url:
      origin + "/?otp=discard&invite=discard#page=sample&member_code=discard",
    runScripts: "dangerously",
    beforeParse(window) {
      Object.defineProperty(window, "crypto", { value: crypto });
      window.TextEncoder = TextEncoder;
    },
  });
  t.after(() => w.close());
  const q = (selector) => w.document.querySelector(selector);
  const calls = [];
  const post = (route) => {
    w.fetch = async (path, options) => {
      calls.push({ path, body: JSON.parse(options.body), options });
      assert.equal(options.redirect, "error");
      assert.equal(options.mode, "same-origin");
      assert.equal(options.cache, "no-store");
      return route(path);
    };
  };
  return { w, q, calls, post };
}
const login = (t) =>
  fakeBrowser(
    t,
    fixture.replace("%%ACTIVATING%%", "no").replace("%%SALT%%", salt),
  );
const submit = async (q) => q("form").onsubmit({ preventDefault() {} });
test("Member login uses a separate normalized derivation and discards credentials on switching identities", async (t) => {
  const { w, q, calls, post } = login(t);
  assert.equal(w.location.href, origin + "/#page=sample");
  assert.equal(q("#owner-login").getAttribute("aria-pressed"), "true");
  assert.equal(q("#email").disabled, true);
  post(() => Response.json({ ok: false }, { status: 401 }));
  q("#member-login").click();
  q("#email").value = email.toUpperCase();
  q("#password").value = password;
  await submit(q);
  assert.equal(calls[0].path, "/_atlas/member-login");
  assert.ok(calls[0].body.password === derived(password));
  assert.deepEqual(Object.keys(calls[0].body).sort(), ["email", "password"]);
  assert.equal(q("#otp").disabled, true);
  q("#lang").value = "es";
  q("#lang").onchange();
  assert.match(q("#status").textContent, /correo/);
  q("#owner-login").click();
  assert.equal(q("#password").value, "");
  assert.equal(q("#email").value, "");
  assert.equal(w.localStorage.length, 1);
  assert.equal(w.localStorage.key(0), "atlas.language");
});
test("An existing account accepting a new invitation must complete the MFA challenge and can correct a failed code", async (t) => {
  const { q, calls, post } = login(t);
  const code = randomBytes(32).toString("hex");
  post(() =>
    Response.json(
      { ok: false, mfaRequired: calls.length === 1 },
      { status: 401 },
    ),
  );
  q("#member-login").click();
  q("#member-join").click();
  q("#email").value = email;
  q("#display-name").value = "Sample member";
  q("#code").value = code;
  q("#password").value = password;
  q("#confirm").value = password;
  await submit(q);
  assert.equal(calls[0].path, "/_atlas/member-claim");
  assert.equal(q("#otp").disabled, false);
  assert.ok(q("#password").value === password);
  const otp = "012345";
  q("#otp").value = otp;
  await submit(q);
  assert.equal(calls[1].body.otp, otp);
  assert.ok(calls[1].body.code === code);
  assert.equal(q("#otp").value, "");
  assert.match(q("#status").textContent, /authenticator/);
  q("#member-join").click();
  for (const id of ["otp", "code", "display-name", "password", "confirm"])
    assert.equal(q("#" + id).value, "");
  assert.equal(q("#otp").disabled, true);
});
test("Owner sign-in reveals the authenticator only on server challenge and still offers recovery", async (t) => {
  const { q, post } = login(t);
  post(() => Response.json({ ok: false, mfaRequired: true }, { status: 401 }));
  assert.equal(q("#otp").disabled, true);
  q("#password").value = password;
  await submit(q);
  assert.equal(q("#otp").disabled, false);
  q("#lang").value = "fr";
  q("#lang").onchange();
  assert.match(q("#otpLabel").textContent, /authentification/);
  q("#toggle").click();
  assert.equal(q("#otp").disabled, true);
  assert.equal(q("#password").value, "");
  assert.match(q("#intro").textContent, /deux étapes/);
});
async function idle(q) {
  for (let attempt = 0; attempt < 400; attempt++) {
    if (!q("#atlas-members[aria-busy]")) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.fail("Member UI did not finish");
}
function dialog(t, member = false, factor = false) {
  const env = fakeBrowser(t, "<main></main>");
  const { w, q, calls } = env;
  w.AtlasI18n = { lang: "en" };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.eval(source);
  const signedOut = { count: 0 };
  return {
    ...env,
    signedOut,
    open: () =>
      w.AtlasMembers.open({
        member,
        factor,
        workspace: { id: "workspace", name: "Sample" },
        icon: () => "",
        esc: (x) => String(x).replaceAll("<", "&lt;").replaceAll(">", "&gt;"),
        onSignOut() {
          signedOut.count++;
        },
        onClose() {},
      }),
  };
}
test("The invite dialog escapes identity data, masks the code, handles revocation and clears secrets on close", async (t) => {
  const { w, q, calls, post, open } = dialog(t);
  const code = randomBytes(32).toString("hex");
  let waiting = [];
  post((path) => {
    if (path.endsWith("list"))
      return Response.json({ ok: true, invites: waiting });
    if (path.endsWith("revoke")) {
      waiting = [];
      return Response.json({ ok: true });
    }
    waiting = [
      {
        email: "<b>Fictional</b>",
        role: "viewer",
        inviteId: "fake",
        expires: Date.now() + 80000,
      },
    ];
    return Response.json({ ok: true, code, expires: waiting[0].expires });
  });
  w.confirm = () => true;
  open();
  await idle(q);
  assert.equal(q("#member-role").value, "viewer");
  q("#member-email").value = email;
  q("#atlas-members button[type=submit]").click();
  await idle(q);
  const input = q("#member-code");
  assert.equal(input.type, "password");
  assert.equal(input.value, "");
  let expire;
  const timer = w.setTimeout;
  w.setTimeout = (fn, ms) => {
    if (ms !== 30000) return timer(fn, ms);
    expire = fn;
  };
  q("[data-member=reveal]").click();
  assert.equal(input.type, "text");
  assert.ok(input.value === code);
  expire();
  assert.equal(input.value, "");
  q("[data-member=reveal]").click();
  q("[data-member=copy]").click();
  await Promise.resolve();
  assert.equal(input.value, "");
  assert.equal(input.type, "password");
  q("[data-member=reveal]").click();
  assert.ok(input.value === code);
  Object.defineProperty(w.document, "hidden", { value: true });
  w.document.dispatchEvent(new w.Event("visibilitychange"));
  assert.equal(input.type, "password");
  assert.equal(input.value, "");
  assert.equal(q("[data-member=reveal]").textContent, "Show");
  assert.equal(w.localStorage.length, 0);
  assert.ok(!q("body").innerHTML.includes(code));
  q("[data-member=done]").click();
  await idle(q);
  assert.equal(input.value, "");
  assert.equal(q(".am-pending b"), null);
  assert.match(q(".am-pending").textContent, /Fictional/);
  q("[data-member=revoke]").click();
  await idle(q);
  assert.deepEqual(calls.at(-2).body, { id: "workspace", inviteId: "fake" });
  assert.equal(q("[data-member=revoke]"), null);
  q("[data-member=back]").click();
  assert.equal(q("#atlas-members"), null);
});
test("Member password changes use the profile email and require a second factor when enabled", async (t) => {
  const { q, post, open, calls, signedOut } = dialog(t, true);
  const next = randomBytes(18).toString("hex");
  post(() => Response.json({ ok: true, email, salt, mfaEnabled: true }));
  open();
  await idle(q);
  q("#member-current").value = password;
  q("#member-new").value = next;
  q("#member-repeat").value = next;
  q("#member-otp").value = "123456";
  q("button[type=submit]").click();
  for (const id of ["current", "new", "repeat", "otp"])
    assert.equal(q("#member-" + id).value, "");
  await idle(q);
  assert.equal(calls[1].path, "/_atlas/member-password");
  assert.ok(calls[1].body.password === derived(password));
  assert.ok(calls[1].body.newPassword === derived(next));
  assert.equal(calls[1].body.otp, "123456");
  assert.equal(signedOut.count, 1);
  assert.equal(q("#atlas-members"), null);
});

test("Member setup expires even when the timer fires during a failed confirmation", async (t) => {
  const { w, q, open, post } = dialog(t, true, true);
  let expire, finish;
  post((path) => {
    if (path.endsWith("mfa-start"))
      return Response.json({
        ok: true,
        secret: "A".repeat(32),
        uri: "otpauth://totp/Atlas:test",
        expires: Date.now() + 600000,
      });
    if (path.endsWith("mfa-enable"))
      return new Promise((resolve) => {
        finish = resolve;
      });
    return Response.json({ ok: true, email, salt, mfaEnabled: false });
  });
  w.AtlasQR = async (canvas) => {
    canvas.width = 136;
  };
  open();
  await idle(q);
  const timer = w.setTimeout;
  w.setTimeout = (fn, ms) => {
    if (ms < 500000 && ms !== 1000) return timer(fn, ms);
    expire = fn;
  };
  q("#member-current").value = password;
  q("button[type=submit]").click();
  assert.equal(q("#member-current").value, "");
  await idle(q);
  const key = q("#member-secret"),
    qr = q("#member-qr");
  assert.equal(key.textContent.length, 32);
  assert.equal(qr.width, 136);
  q("#member-otp").value = "123456";
  q("button[type=submit]").click();
  await Promise.resolve();
  const scheduled = expire;
  expire = null;
  scheduled();
  assert.equal(typeof expire, "function");
  finish(Response.json({ ok: false }, { status: 401 }));
  await idle(q);
  expire();
  assert.equal(key.textContent, "");
  assert.equal(qr.width, 0);
  assert.equal(q("#member-secret"), null);
});
