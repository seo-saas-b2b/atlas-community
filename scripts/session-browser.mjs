// Exercise normal account changes using a disposable loopback installation.
// No external requests, site credentials or personal workspace content.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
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
  browser = await chromium.launch({
    executablePath: process.env.ATLAS_CHROMIUM || undefined,
    headless: true,
  });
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
  rmSync(dataDir, { recursive: true, force: true });
}
