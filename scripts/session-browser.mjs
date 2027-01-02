// Exercise normal account changes using a disposable loopback installation.
// No external requests, site credentials or personal workspace content.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "./test-browser.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";

const dataDir = mkdtempSync(join(tmpdir(), "atlas-sessions-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(19000, 45000)),
  ATLAS_DATA_DIR: dataDir,
});
const { origin } = config;
const password = randomBytes(20).toString("hex");
const errors = [];
let server, browser, context;
const documentId = (page) =>
  page.getAttribute('meta[name="atlas-document"]', "content");

async function tab() {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", () => errors.push("browser"));
  await page.goto(origin);
  return page;
}

async function signIn(page, activation) {
  if (activation) {
    await page.fill("#code", activation);
    await page.fill("#confirm", password);
  }
  await page.fill("#password", password);
  await page.click("#submit");
  await page.waitForSelector("#body.notion-editor");
  const marker = await documentId(page);
  assert.ok(/^[a-f0-9]{32}$/.test(marker));
  return marker;
}

async function signOut(page) {
  await page.click('footer [data-a="account"]');
  await page.click('[data-a="logout"]');
  await page.waitForSelector("#submit:enabled");
}

async function mobileLink(desktop) {
  // A child page distinguishes deliberate navigation from a fallback to Home.
  const saved = desktop.waitForResponse(
    (r) => r.url() === origin + "/api/save" && r.status() === 200,
  );
  await desktop.click('.home-tips [data-a="meeting"]');
  await saved;
  const link = desktop.url();
  let title = await desktop.inputValue("#title");
  const params = new URLSearchParams(new URL(link).hash.slice(1));
  assert.ok(params.get("page") && params.get("page") !== "home");
  assert.equal(params.get("space"), "workspace");
  assert.ok(title && title !== "Home");

  // The observer below counts every request received by the loopback server.
  // Retire both desktop tabs before measuring the phone. Their collaboration
  // polls can legitimately reload this page after a mobile save. Keep the
  // signed-in desktop context for the subsequent startup recovery checks.
  await Promise.all(desktop.context().pages().map((page) => page.close()));

  // Use a fresh cookie jar and the browser's unmodified network stack.
  // Observe only the expected paths, status and Origin match at loopback.
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    colorScheme: "dark",
    serviceWorkers: "block",
  });
  const calls = [];
  const startup = ["/api/me", "/api/load"];
  const login = "/_atlas/login";
  function observe(req, res) {
    const path = req.url;
    if (
      req.method !== "POST" ||
      (path !== login && path !== "/api/save" && !startup.includes(path))
    )
      return;
    const sameOrigin = req.headers.origin === origin;
    res.once("finish", () => calls.push([path, sameOrigin, res.statusCode]));
  }
  server.on("request", observe);
  try {
    const page = await phone.newPage();
    page.setDefaultTimeout(12000);
    page.on("pageerror", () => errors.push("mobile startup"));
    page.on("request", (req) => {
      const url = new URL(req.url());
      if (url.origin !== origin && !["data:", "blob:"].includes(url.protocol))
        errors.push("external");
    });
    async function checkEditor(expected) {
      await page.waitForSelector("#body.notion-editor");
      assert.deepEqual(
        calls.splice(0),
        expected.map((path) => [path, true, 200]),
      );
      assert.equal(page.url(), link);
      assert.equal(await page.inputValue("#title"), title);
      assert.equal(await page.getAttribute("html", "data-theme"), "dark");
      assert.equal(await page.locator(".startup-error").count(), 0);
      assert.ok(
        await page.evaluate(() => {
          const root = document.documentElement;
          if (root.scrollWidth > root.clientWidth + 1) return false;
          return ["main > header", "#title", "#body"].every((selector) => {
            const el = document.querySelector(selector);
            const box = el.getBoundingClientRect();
            return (
              box.width > 0 &&
              box.height > 0 &&
              box.top >= -1 &&
              box.top < innerHeight &&
              box.left >= -1 &&
              box.right <= innerWidth + 1 &&
              el.scrollWidth <= el.clientWidth + 1
            );
          });
        }),
        "The linked page should open within the mobile viewport",
      );
    }
    await page.goto(link);
    await page.fill("#password", password);
    await page.tap("#submit");
    await checkEditor([login, ...startup]);
    // Verify an actual edit survives a reload instead of testing the URL alone.
    const write = page.waitForResponse((r) => r.url() === origin + "/api/save");
    title = "Réunion de projet";
    await page.tap("#title");
    await page.fill("#title", title);
    const result = await write;
    assert.equal(result.status(), 200);
    await result.finished();
    assert.deepEqual(calls.splice(0), [["/api/save", true, 200]]);
    await page.bringToFront();
    await page.reload();
    await checkEditor(startup);
    // Deliberately drop a save on this fictional installation. Export must
    // work with all network access disabled, even before visiting the vault.
    console.log("• Recover a mobile draft while offline and retry the save");
    await phone.setOffline(true);
    title = "Offline project draft";
    await page.fill("#title", title);
    await page.tap('#state [data-a="pending"]');
    await page.tap("#modal [data-draft]");
    await page.waitForSelector("#modal [data-reveal]");
    assert.equal(await page.inputValue("#draft-key"), "");
    const downloadEvent = page.waitForEvent("download");
    await page.tap("#modal [data-download]");
    const download = await downloadEvent;
    assert.equal(download.suggestedFilename(), "atlas-draft.atlas-note");
    const packet = readFileSync(await download.path(), "utf8");
    assert.ok(!packet.includes(title));
    await page.tap("#modal [data-reveal]");
    const restored = await page.evaluate(async (encrypted) => {
      const code = document.querySelector("#draft-key").value;
      const state = JSON.stringify([
        { ...localStorage },
        { ...sessionStorage },
        location.href,
      ]);
      const c = window.AtlasVaultCrypto;
      const note = await c.unpack(encrypted, code);
      const file = new TextDecoder().decode(c.decode(note.files[0].data));
      return [
        !state.includes(code) &&
          !state.includes(note.title) &&
          !encrypted.includes(code) &&
          !document.body.innerHTML.includes(code),
        note.title,
        JSON.parse(file).page.title,
      ];
    }, packet);
    assert.deepEqual(restored, [true, title, title]);
    await page.tap('#modal [data-a="return"]');
    await phone.setOffline(false);
    const retry = page.waitForResponse((r) => r.url() === origin + "/api/save");
    await page.tap("#modal [data-retry]");
    assert.equal((await retry).status(), 200);
    await page.waitForSelector("#modal", { state: "hidden" });
    assert.deepEqual(calls.splice(0), [["/api/save", true, 200]]);
    await page.reload();
    await checkEditor(startup);
  } finally {
    server.off("request", observe);
    await phone.close();
  }
}

async function recoverStartup(path) {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", () => errors.push("startup"));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: "dark" });
  const link = origin + "/?check=retry#page=home&space=workspace";
  const calls = [];
  page.on("request", (req) => {
    if (req.method() === "POST") calls.push(new URL(req.url()).pathname);
  });
  // Chromium may send an Origin even when a different engine would send null.
  // Check the actual fetch options without retaining bodies or credentials.
  await page.addInitScript(() => {
    const send = window.fetch;
    window.startupPolicies = [];
    window.fetch = (url, init) => {
      if (url === "/api/me" || url === "/api/load")
        window.startupPolicies.push([url, init.mode, init.referrerPolicy]);
      return send(url, init);
    };
  });
  const expected = [
    ["/api/me", "same-origin", "origin"],
    ["/api/load", "same-origin", "origin"],
  ];
  const before = path === "/api/me" ? expected.slice(0, 1) : expected;
  await page.route(
    origin + path,
    (route) => route.fulfill({ status: 403, json: { error: "Unavailable" } }),
    { times: 1 },
  );
  await page.clock.install();
  await page.goto(link);
  const retry = page.locator('.startup-error button[data-a="reload"]');
  await retry.waitFor();
  assert.ok((await page.innerText(".startup-error")).includes("HTTP 403"));
  assert.equal(await page.locator("#body").count(), 0);
  assert.ok(
    await page
      .locator(".startup-error")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  );
  await page.clock.fastForward(11000);
  assert.equal(page.url(), link);
  assert.deepEqual(
    calls,
    before.map(([url]) => url),
  );
  assert.deepEqual(await page.evaluate(() => window.startupPolicies), before);
  await retry.click();
  await page.waitForSelector("#body.notion-editor");
  assert.equal(page.url(), link);
  assert.equal(await page.locator(".startup-error").count(), 0);
  assert.deepEqual(await page.evaluate(() => window.startupPolicies), expected);
  assert.deepEqual(
    calls.filter((path) => !["/api/seen", "/api/inbox"].includes(path)),
    [...before, ...expected].map(([url]) => url),
  );
  await page.close();
}

try {
  const app = await atlasServer(config);
  server = app.server;
  const activation = readFileSync(app.activation, "utf8").trim();
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  context = await browser.newContext({ serviceWorkers: "block" });
  await context.route("**/*", (route) => {
    const req = route.request(),
      url = new URL(req.url());
    if (["data:", "blob:"].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) {
      errors.push("external");
      return route.abort();
    }
    const marker = req.headers()["x-atlas-document"];
    if (url.pathname.startsWith("/api/") || url.pathname === "/_atlas/logout") {
      if (!/^[a-f0-9]{32}$/.test(marker || "")) errors.push("missing context");
    } else if (marker) errors.push("unexpected context");
    return route.continue();
  });

  console.log("• Sign out in one tab and close the private view in another");
  const first = await tab();
  const original = await signIn(first, activation);
  const second = await tab();
  await second.waitForSelector("#body.notion-editor");
  assert.ok(original === (await documentId(second)));
  await second.click('aside [data-a="vault"]');
  await second.waitForSelector("#atlas-vault[data-view=gate]");
  await second.fill(
    '#atlas-vault [data-field="phrase"]',
    randomBytes(18).toString("hex"),
  );
  const ended = second.waitForResponse(
    (r) => r.url() === origin + "/api/session" && r.status() === 401,
  );
  await signOut(first);
  await ended;
  await second.waitForSelector("#submit:enabled");
  assert.equal(await second.locator("#atlas-vault,#body").count(), 0);

  console.log("• Keep the new session when an older document sends an action");
  const current = await signIn(first);
  assert.ok(current !== original);
  const check = (path, id) =>
    context.request.post(origin + path, {
      headers: { Origin: origin, "X-Atlas-Document": id },
      data: {},
    });
  const stale = await check("/_atlas/logout", original);
  assert.equal(stale.status(), 401);
  assert.equal(stale.headers()["set-cookie"], undefined);
  assert.equal((await check("/api/session", current)).status(), 200);

  console.log("• Refresh other tabs after a fresh sign-in in this browser");
  const rotated = first.waitForResponse(
    (r) => r.url() === origin + "/api/session" && r.status() === 401,
  );
  const latest = await signIn(second);
  assert.ok(latest !== current);
  await rotated;
  await first.waitForFunction(
    (id) =>
      document.querySelector('meta[name="atlas-document"]')?.content === id &&
      !!document.querySelector("#body.notion-editor"),
    latest,
  );
  const state = await first.evaluate(() =>
    JSON.stringify([{ ...localStorage }, { ...sessionStorage }, location.href]),
  );
  assert.ok(![original, current, latest].some((id) => state.includes(id)));
  console.log(
    "• Sign in on a touch screen, edit a linked page and reload in dark mode",
  );
  await mobileLink(first);
  console.log("• Retry a denied startup once and preserve the signed-in link");
  await recoverStartup("/api/me");
  await recoverStartup("/api/load");
  assert.deepEqual(errors, []);
  console.log(
    "OK · Session preconditions, cross-tab identity and private view cleanup",
  );
} catch (error) {
  console.error(
    error.message.replace(/[0-9a-f]{32,}/gi, "[redacted]").slice(0, 900),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
