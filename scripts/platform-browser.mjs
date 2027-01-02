// Portable workflow for a fresh, isolated installation. No existing phone,
// credentials or workspace are accepted. The desktop Pixel profile is labelled
// separately and never used as a fallback for an Android run.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { _android, devices } from "playwright-core";
import { atlasServer, serverConfig } from "./serve.mjs";
import { launchBrowser } from "./test-browser.mjs";

const mode = process.argv[2] || "pixel";
assert.ok(["android", "desktop", "pixel"].includes(mode));
const phone = mode !== "desktop";
const android = mode === "android";
const serial = "emulator-5554";
const adb = (...args) =>
  execFileSync("adb", ["-s", serial, ...args], {
    encoding: "utf8",
    timeout: 15000,
  }).trim();
if (android) {
  assert.equal(
    process.env.GITHUB_ACTIONS,
    "true",
    "Use the isolated Android CI job",
  );
  assert.equal(process.env.RUNNER_ENVIRONMENT, "github-hosted");
  assert.equal(adb("shell", "getprop", "ro.kernel.qemu"), "1");
  assert.equal(adb("emu", "avd", "name").split(/\r?\n/)[0], "atlas-test");
}
const dir = mkdtempSync(join(tmpdir(), "atlas-platform-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(20000, 48000)),
  ATLAS_LOCAL_ONLY: "1",
  ATLAS_DATA_DIR: dir,
});
const origin = config.origin;
const port = "tcp:" + config.port;
const password = randomBytes(24).toString("hex");
let browser, device, server, context, reverse;
try {
  const app = await atlasServer(config);
  server = app.server;
  server.listen(config.port, config.bind);
  await once(server, "listening");
  if (android) {
    adb("reverse", port, port);
    reverse = true;
    const androidDevices = await _android.devices();
    assert.equal(androidDevices.length, 1);
    device = androidDevices[0];
    assert.equal(device.serial(), serial);
    assert.ok(
      adb("shell", "pm", "path", "com.android.chrome").includes("package:"),
      "Chrome must be installed on the Android emulator",
    );
    console.log(
      "Android",
      adb("shell", "getprop", "ro.build.version.release"),
      "on",
      device.model(),
    );
    // Physical screen metrics come from Android. A desktop isMobile
    // override conflicts with the device's native viewport.
    context = await device.launchBrowser({
      hasTouch: true,
      viewport: null,
      timeout: 60000,
    });
  } else {
    browser = await launchBrowser();
    context = await browser.newContext(
      mode === "pixel"
        ? { ...devices["Pixel 7"], locale: "en-US" }
        : { viewport: { width: 1366, height: 768 }, locale: "en-US" },
    );
  }
  const page = android && context.pages().length ? context.pages()[0] : await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.name));
  page.setDefaultTimeout(25000);
  await page.emulateMedia({ colorScheme: "dark" });
  const touch = async (selector) =>
    phone ? page.tap(selector) : page.click(selector);
  const response = (path) =>
    page.waitForResponse(
      (r) => r.url() === origin + path && r.request().method() === "POST",
    );
  const ready = async () => {
    await page.waitForSelector("#body.notion-editor");
    await page.waitForSelector("#title");
    assert.equal(await page.getAttribute("html", "data-theme"), "dark");
    assert.ok(
      await page.evaluate(() => {
        const root = document.documentElement;
        return (
          root.scrollWidth <= root.clientWidth + 1 &&
          ["main>header", "#body", "#title"].every((sel) => {
            const el = document.querySelector(sel);
            const box = el.getBoundingClientRect();
            return (
              box.width > 0 && box.left >= -1 && box.right <= innerWidth + 1
            );
          })
        );
      }),
      "Editor must fit the screen",
    );
  };
  await page.goto(origin);
  const agent = await page.evaluate(() => navigator.userAgent);
  if (android) {
    assert.match(agent, /Android.*Chrome\/\d+/);
    console.log("Chrome for Android", agent.match(/Chrome\/[\d.]+/)[0]);
  } else if (mode === "desktop") {
    if (process.platform === "win32") assert.match(agent, /Windows NT/);
    if (process.platform === "darwin") assert.match(agent, /Macintosh/);
    if (process.env.ATLAS_TEST_BROWSER === "msedge")
      assert.match(agent, /Edg\//);
    console.log("Desktop host", process.platform, process.arch);
  } else console.log("Pixel 7 profile on desktop Chromium");
  console.log("Activating a fictional account");
  await page.fill("#code", readFileSync(app.activation, "utf8").trim());
  await page.fill("#confirm", password);
  await page.fill("#password", password);
  await touch("#submit");
  await ready();
  await context.clearCookies();
  await page.reload();
  await page.fill("#password", password);
  const signIn = response("/_atlas/login");
  await touch("#submit");
  assert.equal((await signIn).status(), 200);
  await ready();
  console.log("Verified sign-in and dark mode");
  const title = "Café · Revisión · 東京";
  const save = response("/api/save");
  await touch("#title");
  await page.fill("#title", title);
  const saved = await save;
  assert.equal(saved.status(), 200);
  await saved.finished();
  await page.reload();
  await ready();
  assert.equal(await page.inputValue("#title"), title);
  await touch('main > header [data-a="more"]');
  const menu = page.locator(".app-menu:visible").last();
  await menu.waitFor();
  const within = await menu.evaluate((el) => {
    const box = el.getBoundingClientRect();
    return (
      box.x >= -1 &&
      box.right <= innerWidth + 1 &&
      box.bottom <= innerHeight + 1
    );
  });
  assert.equal(within, true, "Page actions must be reachable");
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  await page.emulateMedia({ colorScheme: "light" });
  await page.waitForFunction(
    () => document.documentElement.dataset.theme === "light",
  );
  assert.deepEqual(errors, []);
  console.log(
    "OK ·",
    mode,
    "sign-in, page save, reload, menus and theme changes",
  );
} finally {
  await context?.close().catch(() => {});
  await device?.close().catch(() => {});
  await browser?.close().catch(() => {});
  if (reverse) {
    try {
      adb("reverse", "--remove", port);
    } catch {}
  }
  if (server) {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
