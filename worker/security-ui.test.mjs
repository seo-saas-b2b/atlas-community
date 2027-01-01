import test from "node:test";
import assert from "node:assert/strict";
import { pbkdf2Sync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const source = readFileSync(
  new URL("./ui/security.js", import.meta.url),
  "utf8",
);
const salt = randomBytes(32).toString("base64");
const current = randomBytes(24).toString("hex"),
  next = randomBytes(24).toString("hex");
const digest = (value) =>
  pbkdf2Sync(value, salt, 600000, 32, "sha256").toString("hex");

async function setup(t, language = "en", { maximum = 0, member = false } = {}) {
  const { window: w } = new JSDOM('<button id="open">Settings</button>', {
    url: "https://owner.test",
    runScripts: "outside-only",
  });
  t.after(() => w.close());
  w.TextEncoder = TextEncoder;
  Object.defineProperty(w.crypto, "subtle", { value: crypto.subtle });
  w.AtlasI18n = { lang: language };
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.eval(source);
  const qa = (sel) => w.document.querySelectorAll(sel);
  const q = (sel) => w.document.querySelector(sel);
  const cmd = (name) => q(`[data-security="${name}"]`);
  const calls = [],
    state = { signedOut: false, closed: false };
  const data = {
    salt,
    recoveryExpires: null,
    idle: { minutes: 0, maximum },
    sessions: [
      { current: false, created: 1100, expires: 45000 },
      { current: true, created: 1200, expires: 50000 },
    ],
  };
  const code = randomBytes(32).toString("hex");
  w.fetch = async (url, options) => {
    assert.match(url, /^\/_atlas\/[a-z-]+$/);
    assert.equal(options.method, "POST");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.cache, "no-store");
    assert.equal(options.redirect, "error");
    assert.equal(options.referrerPolicy, "origin");
    assert.ok(!options.body.includes(current) && !options.body.includes(next));
    const input = JSON.parse(options.body);
    calls.push({ url, input });
    if (state.status)
      return Response.json(
        { ok: false, error: "unexpected private response" },
        { status: state.status },
      );
    switch (url) {
      case "/_atlas/sessions":
        return Response.json({ ok: true, ...data });
      case "/_atlas/member-idle":
      case "/_atlas/idle":
        if (input.minutes !== undefined) data.idle.minutes = input.minutes;
        return Response.json({ ok: true, idle: data.idle, expires: 56000 });
      case "/_atlas/revoke-sessions":
        data.sessions =
          input.scope === "all" ? [] : data.sessions.filter((s) => s.current);
        return Response.json({ ok: true, revoked: 1 });
      case "/_atlas/recovery-code":
        data.recoveryExpires = Date.now() + 86400000;
        return Response.json({ ok: true, code, expires: data.recoveryExpires });
      case "/_atlas/revoke-recovery":
        data.recoveryExpires = null;
        return Response.json({ ok: true });
      case "/_atlas/password":
        return Response.json({ ok: true });
      default:
        throw Error("unexpected request");
    }
  };
  const wait = async () => {
    for (let i = 0; i < 500; i++) {
      if (!q('#atlas-security[aria-busy="true"]')) return;
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    assert.fail("Security settings did not settle");
  };
  const open = async () => {
    q("#open").focus();
    w.AtlasSecurity.open({
      icon: () => "",
      esc: String,
      onMemberAction: member ? (action) => (state.memberAction = action) : null,
      onClose: () => (state.closed = true),
      onSignOut: () => (state.signedOut = true),
    });
    await wait();
  };
  const submit = async () => {
    q('[type="submit"]').click();
    await wait();
  };
  const click = async (name) => {
    assert.ok(cmd(name), name);
    cmd(name).click();
    await wait();
  };
  const chooseIdle = async (value) => {
    const field = q("#security-idle");
    field.value = value;
    field.dispatchEvent(new w.Event("change", { bubbles: true }));
    await wait();
  };
  await open();
  return { w, q, qa, cmd, calls, state, code, click, open, submit, chooseIdle };
}

test("Browser sessions list the current browser first and require confirmation before signing out", async (t) => {
  const { w, q, qa, cmd, calls, state, click } = await setup(t);
  assert.equal(q("#security-title").textContent, "Security");
  assert.equal(qa("li").length, 2);
  assert.equal(q("li strong").textContent, "This browser");
  await click("all");
  await click("back");
  assert.equal(calls.length, 1);
  await click("others");
  await click("confirm");
  assert.deepEqual(calls[1], {
    url: "/_atlas/revoke-sessions",
    input: { scope: "others" },
  });
  assert.equal(qa("li").length, 1);
  assert.ok(!state.signedOut && !cmd("others"));
  await click("all");
  await click("confirm");
  assert.equal(calls.at(-1).input.scope, "all");
  assert.ok(state.signedOut);
  assert.ok(!q("#atlas-security"));
  assert.equal(w.localStorage.length, 0);
});

test("Changing passwords validates locally, uses the login derivation and clears fields before signing out", async (t) => {
  const { q, click, submit, calls, state } = await setup(t);
  await click("password");
  const password = q("#security-current"),
    replacement = q("#security-new"),
    repeat = q("#security-confirm");
  password.value = current;
  replacement.value = repeat.value = "short";
  await submit();
  assert.match(q('[role="alert"]').textContent, /12/);
  replacement.value = next;
  await submit();
  assert.match(q('[role="alert"]').textContent, /match/);
  replacement.value = repeat.value = current;
  await submit();
  assert.match(q('[role="alert"]').textContent, /different/);
  assert.equal(calls.length, 1);
  replacement.value = repeat.value = next;
  await submit();
  assert.deepEqual(calls.at(-1), {
    url: "/_atlas/password",
    input: { password: digest(current), newPassword: digest(next) },
  });
  assert.ok(state.signedOut);
  for (const field of [password, replacement, repeat])
    assert.equal(field.value, "");
  assert.ok(!q("#atlas-security"));
});

test("A recovery code is masked, copied only on request, cleared on exit and revocable", async (t) => {
  const { w, q, cmd, click, submit, calls, code, open } = await setup(t);
  await click("recovery");
  assert.ok(!cmd("revoke"));
  q("#security-current").value = current;
  await submit();
  const field = q("#security-code");
  assert.equal(field.type, "password");
  assert.equal(field.value, "");
  assert.ok(!q("#atlas-security").outerHTML.includes(code));
  w.confirm = () => false;
  q("#atlas-security").dispatchEvent(
    new w.Event("cancel", { cancelable: true }),
  );
  assert.ok(q("#security-code"));
  await click("reveal");
  assert.equal(field.type, "text");
  assert.ok(field.value === code);
  await click("reveal");
  assert.equal(field.type, "password");
  assert.equal(field.value, "");
  let copy;
  Object.defineProperty(w.navigator, "clipboard", {
    value: { writeText: (s) => (copy = s) },
  });
  await click("copy");
  assert.equal(copy, code);
  let file = null,
    downloaded = false;
  w.URL.createObjectURL = (blob) => {
    file = blob;
    return "blob:https://owner.test/demo";
  };
  w.URL.revokeObjectURL = () => {};
  w.HTMLAnchorElement.prototype.click = function () {
    downloaded =
      this.download === "atlas-recovery.txt" && !this.href.includes(code);
  };
  await click("download");
  assert.ok(downloaded);
  assert.equal(file.size, 65);
  await click("done");
  assert.equal(field.value, "");
  assert.ok(!q("#security-code"));
  await click("back");
  await open();
  await click("recovery");
  assert.ok(!q("#security-code"));
  await click("revoke");
  q("#security-current").value = current;
  await submit();
  assert.equal(calls.at(-1).url, "/_atlas/revoke-recovery");
  assert.match(cmd("recovery").textContent, /Not set up/);
  assert.equal(w.localStorage.length, 0);
  assert.equal(w.sessionStorage.length, 0);
});

test("Stale requests and errors never surface as session details or private credentials", async (t) => {
  const { w, q, cmd, click, submit, state, open } = await setup(t, "es");
  assert.equal(q("#security-title").textContent, "Seguridad");
  state.status = 429;
  await click("recovery");
  q("#security-current").value = current;
  await submit();
  assert.match(q('[role="alert"]').textContent, /intentos/);
  assert.equal(q("#security-current").value, "");
  await click("back");
  await click("back");
  assert.equal(w.document.activeElement.id, "open");
  state.status = 401;
  w.AtlasI18n.lang = "fr";
  await open();
  assert.equal(q("#security-title").textContent, "Sécurité");
  assert.ok(cmd("refresh") && !cmd("password"));
  assert.ok(!q('[role="alert"]').textContent.includes("unexpected"));
  state.status = 0;
  await click("refresh");
  await click("password");
  const field = q("#security-current");
  field.value = current;
  w.dispatchEvent(new w.Event("pagehide"));
  assert.equal(field.value, "");
  assert.ok(!q("#atlas-security"));
});

test("Hidden tabs mask recovery codes and session termination clears them", async (t) => {
  const { w, q, click, submit } = await setup(t);
  await click("recovery");
  q("#security-current").value = current;
  await submit();
  const field = q("#security-code");
  await click("reveal");
  assert.equal(field.type, "text");
  Object.defineProperty(w.document, "hidden", { value: true });
  w.document.dispatchEvent(new w.Event("visibilitychange"));
  assert.equal(field.type, "password");
  assert.equal(field.value, "");
  assert.equal(q("[data-security=reveal]").textContent, "Show code");
  w.dispatchEvent(new w.Event("atlas-session-end"));
  assert.equal(field.value, "");
  assert.equal(q("#atlas-security"), null);
});

test("Expired owner setup removes both authenticator key and QR code", async (t) => {
  const { w, q, click, submit } = await setup(t);
  let expire;
  w.setTimeout = (fn) => {
    expire = fn;
  };
  w.AtlasQR = async (canvas) => {
    canvas.width = 136;
  };
  w.fetch = async () =>
    Response.json({
      ok: true,
      secret: "A".repeat(32),
      uri: "otpauth://totp/Atlas:test",
      expires: Date.now() + 600000,
    });
  await click("mfa");
  q("#security-current").value = current;
  await submit();
  const key = q("#security-key"),
    canvas = q("#security-qr");
  assert.equal(key.textContent.length, 32);
  assert.equal(canvas.width, 136);
  expire();
  assert.equal(key.textContent, "");
  assert.equal(canvas.width, 0);
  assert.equal(q("#security-key"), null);
  assert.ok(q("[data-security=mfa]"));
});

test("Idle sign-out is optional, uses the current session and restores the previous choice on error", async (t) => {
  const { w, q, calls, state, chooseIdle } = await setup(t, "fr");
  assert.equal(
    q('[for="security-idle"]').textContent,
    "Déconnexion après inactivité",
  );
  assert.equal(q("#security-idle").value, "0");
  await chooseIdle("15");
  assert.deepEqual(calls.at(-1), {
    url: "/_atlas/idle",
    input: { minutes: 15 },
  });
  assert.equal(q("#security-idle").value, "15");
  state.status = 403;
  await chooseIdle("30");
  assert.equal(q("#security-idle").value, "15");
  assert.ok(q('[role="alert"]'));
  state.status = 0;
  await chooseIdle("0");
  assert.equal(q("#security-idle").value, "0");
  assert.equal(w.localStorage.length, 0);
  assert.equal(w.sessionStorage.length, 0);
});

test("Member security respects the admin ceiling and never presents owner actions", async (t) => {
  const { q, qa, calls, state, chooseIdle, click } = await setup(t, "es", {
    maximum: 7,
    member: true,
  });
  assert.equal(calls[0].url, "/_atlas/member-idle");
  assert.deepEqual(
    [...qa("#security-idle option")].map((x) => x.value),
    ["0", "1", "5"],
  );
  assert.match(q("#security-idle option").textContent, /administrador.*7 min/);
  assert.equal(q("[data-security=recovery]"), null);
  assert.equal(q("[data-security=all]"), null);
  await chooseIdle("1");
  assert.deepEqual(calls.at(-1), {
    url: "/_atlas/member-idle",
    input: { minutes: 1 },
  });
  await click("mfa");
  assert.equal(state.memberAction, "mfa");
  assert.equal(q("#atlas-security"), null);
});

test("Recovery code reveals expire without ending the save workflow", async (t) => {
  const { w, q, click, submit, code } = await setup(t);
  await click("recovery");
  q("#security-current").value = current;
  await submit();
  const field = q("#security-code");
  let expire;
  w.setTimeout = (fn, ms) => {
    assert.equal(ms, 30000);
    expire = fn;
  };
  await click("reveal");
  assert.ok(field.value === code);
  expire();
  assert.equal(field.value, "");
  assert.equal(field.type, "password");
  await click("reveal");
  assert.ok(field.value === code);
});
