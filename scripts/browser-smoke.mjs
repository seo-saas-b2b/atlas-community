// Real browser checks. Run only on a temporary, loopback-only installation.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import { atlasServer, serverConfig } from "./serve.mjs";
import { exampleArchive } from "./notion-fixture.mjs";

import { authenticator } from "./browser-authenticator.mjs";
const dataDir = mkdtempSync(join(tmpdir(), "atlas-browser-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(19000, 45000)),
  ATLAS_DATA_DIR: dataDir,
});
const { origin } = config;
const version = JSON.parse(
  readFileSync(new URL("../package.json", import.meta.url)),
).version;
const errors = [],
  attempts = [];
const secrets = [];
const password = () => {
  const s = randomBytes(18).toString("hex");
  secrets.push(s);
  return s;
};
let browser, server, stage;
function step(value) {
  stage = value;
  console.log("• " + value);
}
async function client(mobile = false) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1320, height: 910 },
    isMobile: mobile,
    hasTouch: mobile,
    locale: mobile ? "fr-FR" : "en-US",
    colorScheme: mobile ? "dark" : "light",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
      return route.continue();
    attempts.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await page.waitForSelector("#submit:enabled");
  assert.equal(await page.inputValue("#lang"), "en");
  return page;
}
async function signIn(page, value, initialCode) {
  if (initialCode) {
    await page.fill("#code", initialCode);
    await page.fill("#confirm", value);
  }
  await page.fill("#password", value);
  await page.click("#submit");
  await page.waitForSelector("#body.notion-editor");
  assert.equal(await page.textContent(".atlas-version"), "v" + version);
  assert.equal(await page.locator("html").getAttribute("lang"), "en");
}
async function fits(page, selector) {
  await page.locator(selector).waitFor();
  assert.ok(
    await page.locator(selector).evaluate((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.x >= -1 &&
        box.right <= innerWidth + 1 &&
        box.top >= -1 &&
        box.bottom <= innerHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1
      );
    }),
    selector + " exceeds the viewport",
  );
}
const action = (page, name) => page.click(`[data-security="${name}"]`);
const submit = (page) => page.click("#atlas-security button[type=submit]");
async function agentFlow(page, mobile) {
  step("Set up MCP, confirm read access and revoke synthetic grants");
  await page.click('.home-tips [data-a="agents"]');
  const hub = page.locator("#modal .agent-hub");
  await hub.waitFor();
  await fits(page, "#modal");
  assert.equal(await page.inputValue("#agent-scope"), "one");
  assert.equal(await page.inputValue("#keyscope"), "home");
  assert.equal(await page.inputValue("#keydays"), "7");
  assert.equal(await hub.locator('[data-v="editor"]').isVisible(), false);
  await page.click(".agent-guide summary");
  for (const kind of ["codex", "vscode", "stdio", "http", "rest"]) {
    await page.selectOption("#agent-client", kind);
    const config = await page.textContent(".agent-example pre");
    assert.ok(config.includes(origin));
    if (kind === "vscode")
      assert.equal(JSON.parse(config).inputs[0].password, true);
    if (kind === "codex")
      assert.ok(config.includes('bearer_token_env_var = "ATLAS_TOKEN"'));
    if (kind === "stdio")
      assert.ok(
        JSON.parse(config).mcpServers.atlas.args[0].endsWith("mcp-stdio.mjs"),
      );
    await fits(page, "#modal");
  }
  await page.click(".agent-guide summary");
  const calls = [];
  const onRequest = (r) => {
    if (r.url() === origin + "/v1/mcp") {
      const h = r.headers();
      calls.push([
        r.postDataJSON().method,
        h["mcp-method"],
        h["mcp-name"] || "",
        !!h["x-atlas-document"],
      ]);
    }
  };
  page.on("request", onRequest);
  const connect = async (name) => {
    await page.fill("#keylabel", name);
    await page.click('[data-a="key"][data-v="viewer"]');
    await page.waitForSelector("#agent-secret");
    await fits(page, "#modal");
    assert.equal(await page.inputValue("#link"), "");
    await page.click("#token-show");
    const header = await page.inputValue("#link");
    assert.ok(/^Bearer [a-z0-9-]{72}$/.test(header));
    secrets.push(header.slice(7));
    await page.click("#token-show");
    assert.equal(await page.inputValue("#link"), "");
    const state = await page.evaluate(() =>
      JSON.stringify([
        document.body.innerHTML,
        { ...localStorage },
        { ...sessionStorage },
        location.href,
      ]),
    );
    assert.ok(!state.includes(header.slice(7)));
    await page.click("#test-access");
    await page
      .locator("#token-result")
      .getByText("MCP read verified")
      .waitFor();
    assert.equal(
      await page.textContent(".agent-checks li:nth-child(2) strong"),
      "6",
    );
    assert.equal(
      await page.textContent(".agent-checks li:nth-child(3) strong"),
      "Can view",
    );
    await page.click('#modal [data-a="return"]');
    await hub
      .locator('[data-pane="access"] .agent-token')
      .filter({ hasText: name })
      .waitFor();
    assert.equal(await page.locator("#agent-secret").count(), 0);
    return header;
  };
  const first = await connect("Fictional research");
  page.off("request", onRequest);
  assert.deepEqual(calls, [
    ["server/discover", "server/discover", "", false],
    ["tools/list", "tools/list", "", false],
    ["tools/call", "tools/call", "list_pages", false],
  ]);
  if (!mobile) {
    await page.click('[data-tab="connect"]');
    await page.selectOption("#agent-scope", "all");
    assert.equal(await hub.locator('[data-v="editor"]').isVisible(), true);
    await connect("Fictional reports");
    page.once("dialog", (dialog) => dialog.accept());
    await page.click(".agent-bulk");
  } else {
    page.once("dialog", (dialog) => dialog.accept());
    await page.click('[data-a="unkey"]');
  }
  await page.getByText("No active connections").waitFor();
  const after = await page.request.post(origin + "/v1/list_pages", {
    headers: { authorization: first },
    data: { limit: 1 },
  });
  assert.equal(after.status(), 401);
  await page.click('#modal [data-a="close"]');
  await page.waitForSelector("#modal", { state: "hidden" });
}

async function settings(page) {
  if (page.viewportSize().width < 700)
    await page.click('main > header [data-a="menu"]');
  await page.click('footer [data-a="account"]');
  await page.click(".settings-entry");
  await page.click('[data-a="security"]');
  await page.waitForSelector('[data-security="password"]');
  await fits(page, "#atlas-security");
}
async function verifySignedOut(page) {
  const result = await page.request.post(origin + "/api/version", {
    headers: { Origin: origin },
    data: {},
  });
  assert.equal(result.status(), 401);
  // The polling logic also runs when a suspended tab becomes visible.
  if (await page.locator("#body").count()) {
    await page
      .evaluate(() => document.dispatchEvent(new Event("visibilitychange")))
      .catch((error) => {
        if (!/context was destroyed/i.test(error.message)) throw error;
      });
  }
  await page.waitForSelector("#toggle:enabled", { timeout: 18000 });
  assert.equal(await page.locator("#body").count(), 0);
}
try {
  step("Activate a disposable workspace");
  const app = await atlasServer(config);
  server = app.server;
  const activation = readFileSync(app.activation, "utf8").trim();
  secrets.push(activation);
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await chromium.launch({
    headless: true,
    executablePath: process.env.ATLAS_CHROMIUM || undefined,
  });
  const desktop = await client();
  const initial = password(),
    replacement = password(),
    updated = password();
  await signIn(desktop, initial, activation);
  await agentFlow(desktop, false);
  step("Import a selected folder and verify fictional Notion content");
  await desktop.click('.home-tips [data-a="notion-import"]');
  await desktop.setInputFiles("#iw-file", {
    name: "Studio.zip",
    mimeType: "application/zip",
    buffer: exampleArchive(),
  });
  await desktop.fill("#iw-name", "Test studio");
  await desktop
    .locator("#iw-paths label")
    .filter({ hasText: "Internal notes" })
    .locator("input")
    .uncheck();
  await desktop.check("#iw-teams");
  await desktop.click('[data-iw="preview"]');
  await desktop.click('[data-iw="run"]');
  await desktop.waitForSelector('[data-iw="open"]');
  assert.equal(await desktop.innerText("#iw-heading"), "Import verified");
  await desktop.click('.iw-bar [data-iw="close"]');
  step("Sign in on a narrow dark screen and revoke that session");
  const phone = await client(true);
  await signIn(phone, initial);
  await agentFlow(phone, true);
  step("Review an external request on mobile without contacting a provider");
  const outbound = [];
  await phone.route("**/api/calm", async (route) => {
    outbound.push(route.request().postDataJSON());
    await route.fulfill({ json: { text: "Fictional answer" } });
  });
  await phone.evaluate(() => {
    // Enable the form for this page only. No provider credential is saved.
    me.gemini = true;
    calm();
  });
  await phone.fill("#question", "Send to person@example.invalid");
  await phone.click('#modal [data-a="ai"][data-v="ask"]');
  await fits(phone, "#calm-review");
  await phone.click("#calm-review [data-cancel]");
  assert.equal(outbound.length, 0);
  await phone.click('#modal [data-a="ai"][data-v="ask"]');
  await phone.click("#calm-review [data-mask]");
  await phone.click("#calm-review [data-clear]");
  await phone.click("#calm-review [data-send]");
  await phone.waitForSelector("#resultText");
  assert.equal(outbound.length, 1);
  assert.equal(outbound[0].text, "");
  assert.equal(outbound[0].prompt, "Send to [email]");
  assert.equal(outbound[0].reviewed, true);
  await phone.keyboard.press("Escape");
  await phone.waitForSelector("#modal", { state: "hidden" });
  step("Check the session before redisplaying a restored workspace");
  await phone.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pagehide", { persisted: true }),
    ),
  );
  await phone.waitForSelector("#atlas-privacy-cover[open]");
  await phone.evaluate(() =>
    window.dispatchEvent(
      new PageTransitionEvent("pageshow", { persisted: true }),
    ),
  );
  await phone.waitForSelector("#atlas-privacy-cover", { state: "hidden" });
  await phone.waitForSelector("#body.notion-editor");
  await settings(desktop);
  assert.equal(await desktop.locator("#atlas-security li").count(), 2);
  await action(desktop, "others");
  await action(desktop, "confirm");
  await desktop.waitForSelector('[data-security="password"]');
  assert.equal(await desktop.locator("#atlas-security li").count(), 1);
  // An unsaved draft must not let a revoked device cancel the sign-out.
  if (await phone.locator("textarea#title").count()) {
    await phone.fill("textarea#title", "Temporary draft");
  }
  await verifySignedOut(phone);
  step("Enable an authenticator and verify the locally generated QR");
  await action(desktop, "mfa");
  await desktop.fill("#security-current", initial);
  await submit(desktop);
  await desktop.waitForSelector("#security-qr");
  const secret = (await desktop.textContent("#security-key")).trim();
  secrets.push(secret);
  assert.ok(/^[A-Z2-7]{32}$/.test(secret));
  assert.ok(
    await desktop.locator("#security-qr").evaluate((canvas) => {
      const rgba = canvas
        .getContext("2d")
        .getImageData(0, 0, canvas.width, canvas.height).data;
      return (
        canvas.width > 150 &&
        canvas.width === canvas.height &&
        rgba.includes(0) &&
        rgba.includes(255)
      );
    }),
  );
  const stepIndex = Math.floor(Date.now() / 30000);
  await desktop.fill("#security-otp", authenticator(secret, stepIndex));
  await submit(desktop);
  step("Save a recovery code and verify the second factor on a phone");
  assert.ok(!(await desktop.inputValue("#security-code")));
  await action(desktop, "reveal");
  const code = await desktop.inputValue("#security-code");
  await action(desktop, "reveal");
  assert.ok(!(await desktop.inputValue("#security-code")));
  secrets.push(code);
  assert.ok(/^[0-9a-f]{64}$/.test(code));
  assert.equal(
    await desktop.getAttribute("#security-code", "type"),
    "password",
  );
  const download = desktop.waitForEvent("download");
  await action(desktop, "download");
  const file = await download;
  const buffer = readFileSync(await file.path());
  assert.ok(buffer.toString().trim() === code);
  await action(desktop, "done");
  await phone.fill("#password", initial);
  await phone.click("#submit");
  await phone.waitForSelector("#otp:enabled");
  await phone.fill("#otp", authenticator(secret, stepIndex + 1));
  await phone.click("#submit");
  await phone.waitForSelector("#body.notion-editor");
  await settings(phone);
  await action(phone, "all");
  await action(phone, "confirm");
  await phone.waitForSelector("#toggle:enabled");
  await verifySignedOut(desktop);
  step("Use emergency recovery, then log in without the old authenticator");
  await phone.click("#toggle");
  await phone.setInputFiles("#file", {
    name: file.suggestedFilename(),
    mimeType: "text/plain",
    buffer,
  });
  await phone.waitForFunction(
    () => document.querySelector("#code")?.value.length === 64,
  );
  await fits(phone, "form");
  await phone.fill("#password", replacement);
  await phone.fill("#confirm", replacement);
  await phone.click("#submit");
  await phone.waitForSelector("#status[data-success]");
  assert.equal(await phone.inputValue("#code"), "");
  await verifySignedOut(desktop);
  step("Change the password on mobile and sign back in");
  await signIn(phone, replacement);
  await settings(phone);
  await action(phone, "password");
  await fits(phone, "#atlas-security");
  await phone.fill("#security-current", replacement);
  await phone.fill("#security-new", updated);
  await phone.fill("#security-confirm", updated);
  await submit(phone);
  await phone.waitForSelector("#toggle:enabled");
  await signIn(phone, updated);
  await settings(phone);
  await action(phone, "all");
  await action(phone, "confirm");
  await phone.waitForSelector("#toggle:enabled");
  await verifySignedOut(phone);
  assert.deepEqual(errors, []);
  assert.deepEqual(attempts, []);
  console.log("OK · Chromium desktop and mobile, no external requests");
} catch (error) {
  let message = stage + "\n" + error.message + "\n" + errors.join("\n");
  for (const secret of secrets)
    if (secret) message = message.replaceAll(secret, "[redacted]");
  console.error(
    message.replace(/[0-9a-f]{32,}/gi, "[redacted]").slice(0, 1250),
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
