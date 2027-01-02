// A disposable installation and two fictional accounts; no external requests.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "../cloudflare/build.mjs";
import { launchBrowser } from "./test-browser.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";

const dir = mkdtempSync(join(tmpdir(), "atlas-sealed-browser-"));
const config = serverConfig({ ATLAS_PORT: String(randomInt(19000, 45000)), ATLAS_DATA_DIR: join(dir, "data") });
const marker = () => randomBytes(16).toString("hex");
const password = marker(), message = "Private message " + marker(), wrong = randomBytes(32).toString("base64url");
const requests = [], errors = [];
let server, browser, stage = "compile", code;
const step = (s) => { stage = s; console.log("• " + s); };
async function client(mobile = false) {
  const context = await browser.newContext({ viewport: mobile ? { width: 390, height: 844 } : { width: 1320, height: 910 }, isMobile: mobile, hasTouch: mobile, colorScheme: mobile ? "dark" : "light", locale: "en-US", serviceWorkers: "block" });
  await context.route("**/*", async (route) => {
    const request = route.request(), url = new URL(request.url());
    if (["data:", "blob:"].includes(url.protocol)) return route.continue();
    if (url.origin !== config.origin) { errors.push("external request"); return route.abort(); }
    const data = [request.url(), JSON.stringify(await request.allHeaders()), request.postData() || ""].join("\n");
    requests.push(data);
    if (data.includes(message) || (code && data.includes(code))) { errors.push("plaintext or key in request"); return route.abort(); }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(config.origin);
  await page.waitForSelector("#submit:enabled");
  return page;
}
async function checkPersistence(page) {
  const state = JSON.stringify(await page.context().storageState({ indexedDB: true }));
  const extra = await page.evaluate(async () => {
    const entries = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        const response = await cache.match(request);
        entries.push([request.url, response ? await response.text() : ""]);
      }
    }
    return JSON.stringify({ session: { ...sessionStorage }, entries });
  });
  for (const data of [state, extra]) {
    assert.ok(!data.includes(message), "plaintext in browser persistence");
    if (code) assert.ok(!data.includes(code), "key in browser persistence");
  }
}
async function background(page) {
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    document.dispatchEvent(new Event("visibilitychange"));
    delete document.hidden;
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForSelector("#atlas-privacy-cover", { state: "hidden" });
}
async function discussion(page) {
  await page.click('main > header [data-a="discuss"]');
  await page.waitForSelector(".ad-feed .ad-thread, .ad-feed .ad-empty");
}
try {
  const artifact = join(dir, "worker.mjs");
  await compile(config.origin, artifact);
  const worker = (await import(pathToFileURL(artifact).href)).default;
  const app = await atlasServer(config, worker);
  server = app.server;
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  step("Activate owner and invite a fictional viewer");
  const owner = await client();
  await owner.fill("#code", readFileSync(app.activation, "utf8").trim());
  await owner.fill("#password", password);
  await owner.fill("#confirm", password);
  await owner.click("#submit");
  await owner.waitForSelector("#body.notion-editor");
  await owner.click('footer [data-a="account"]');
  await owner.click('[data-a="members"]');
  await owner.click('[data-a="invite-member"]');
  await owner.fill("#member-email", "viewer@atlas.invalid");
  await owner.click("#atlas-members button[type=submit]");
  await owner.click("[data-member=reveal]");
  const invite = await owner.inputValue("#member-code");
  await owner.click("[data-member=done]");
  await owner.click("[data-member=close]");
  step("Publish a sealed comment and enforce the server body limit");
  await discussion(owner);
  await owner.check(".ad-seal");
  await owner.fill(".ad-write textarea", message);
  await checkPersistence(owner);
  await background(owner);
  assert.equal(await owner.inputValue(".ad-write textarea"), "");
  await owner.fill(".ad-write textarea", message);
  await owner.click(".ad-send");
  await owner.waitForSelector(".ad-seal-ready:not([hidden])");
  code = await owner.inputValue(".ad-seal-code");
  assert.match(code, /^[A-Za-z0-9_-]{43}$/);
  assert.ok(requests.every((r) => !r.includes(message) && !r.includes(code)));
  await owner.click('[data-disc="publish-sealed"]');
  await owner.waitForSelector(".ad-sealed");
  const limitStatus = await owner.evaluate(async () => {
    try {
      await api("discussionAdd", {
        id: w.id,
        pageId: p.id,
        body: "x".repeat(8001),
        mentions: [],
      });
      return 200;
    } catch (err) {
      return err.status;
    }
  });
  assert.equal(limitStatus, 400);
  step("Join as another account and decrypt after reload");
  const recipient = await client(true);
  await recipient.click("#member-login");
  await recipient.click("#member-join");
  await recipient.fill("#display-name", "Fictional Viewer");
  await recipient.fill("#code", invite);
  await recipient.fill("#email", "viewer@atlas.invalid");
  await recipient.fill("#password", password);
  await recipient.fill("#confirm", password);
  await recipient.click("#submit");
  await recipient.waitForSelector("#body.notion-editor", { state: "attached" });
  await recipient.reload();
  await recipient.waitForSelector("#body.notion-editor", { state: "attached" });
  await discussion(recipient);
  await recipient.waitForSelector(".ad-sealed");
  await recipient.fill(".ad-unseal-key", wrong);
  await recipient.click('[data-disc="open-sealed"]');
  await recipient
    .locator(".ad-status")
    .filter({ hasText: "Incorrect key" })
    .waitFor();
  assert.equal(await recipient.locator(".ad-sealed p").count(), 0);
  await recipient.fill(".ad-unseal-key", code);
  await recipient.click('[data-disc="open-sealed"]');
  await recipient
    .locator(".ad-sealed p")
    .filter({ hasText: message })
    .waitFor();
  // Private-vault records remain bound to the original account ID. The
  // one-copy comment format intentionally does not carry that binding.
  assert.equal(
    await recipient.evaluate(async () => {
      const c = window.AtlasVaultCrypto,
        salt = c.salt(),
        key = await c.derive("test phrase", salt);
      const record = await c.encrypt(
        [{ title: "", body: "fixture", files: [] }],
        key,
        "account-a",
        1,
        salt,
      );
      try {
        await c.decrypt(record, key, "account-b");
        return false;
      } catch {
        return true;
      }
    }),
    true,
  );
  await checkPersistence(recipient);
  await recipient.click('[data-disc="search"]');
  await recipient.fill(".ad-query", message);
  assert.equal(await recipient.locator(".ad-thread").count(), 0);
  await recipient.fill(".ad-query", "");
  await background(recipient);
  await checkPersistence(recipient);
  assert.equal(await recipient.locator(".ad-sealed p").count(), 0);
  assert.equal(await recipient.inputValue(".ad-unseal-key"), "");
  await recipient.fill(".ad-unseal-key", code);
  await recipient.click('[data-disc="open-sealed"]');
  await recipient
    .locator(".ad-sealed p")
    .filter({ hasText: message })
    .waitFor();
  await recipient.click('[data-disc="back"]');
  assert.equal(await recipient.locator(".atlas-discussion").count(), 0);
  await discussion(recipient);
  assert.equal(await recipient.locator(".ad-sealed p").count(), 0);
  assert.equal(await recipient.inputValue(".ad-unseal-key"), "");
  assert.ok(requests.every((r) => !r.includes(message) && !r.includes(code)));
  assert.deepEqual(errors, []);
  console.log(
    "OK · Sealed comments: compiled server, two accounts, reload, wrong key, lifecycle and request privacy",
  );
  step("Create a restricted encrypted page from the workspace menu");
  await recipient.click('[data-disc="back"]');
  await owner.click('[data-disc="back"]');
  await owner.click('aside .al-main [data-a="new"]');
  await owner.click('[data-a="make-sealed"]');
  await owner.click('[data-asp="create"]');
  await owner.waitForSelector(".asp-code");
  code = await owner.inputValue(".asp-code");
  assert.equal(Buffer.from(code, "base64").length, 32);
  step("Switch to a password manager before the first save on a phone");
  await owner.setViewportSize({ width: 390, height: 844 });
  await background(owner);
  await owner.waitForSelector(".asp-key");
  assert.equal(await owner.locator(".asp-code").count(), 0);
  await checkPersistence(owner);
  await owner.fill(".asp-key", randomBytes(32).toString("base64"));
  await owner.click('[data-asp="unlock"]');
  await owner
    .locator(".asp-status")
    .filter({ hasText: "Incorrect key" })
    .waitFor();
  assert.equal(await owner.locator(".asp-editor").count(), 0);
  await owner.fill(".asp-key", code);
  await owner.click('[data-asp="unlock"]');
  await owner.waitForSelector(".asp-editor");
  await owner.fill(".asp-title", "Title " + message);
  await owner.fill(".asp-editor", message);
  await background(owner);
  await owner.waitForSelector(".asp-key");
  assert.ok(!(await owner.content()).includes(message));
  await owner.fill(".asp-key", code);
  await owner.click('[data-asp="unlock"]');
  await owner.waitForSelector(".asp-editor");
  assert.equal(await owner.locator(".asp-editor").innerText(), message);
  const published = owner.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/sealedWrite",
  );
  await owner.click('[data-asp="save"]');
  assert.equal((await published).status(), 200);
  await owner.waitForSelector(".asp-title:enabled");
  const pageId = await owner.evaluate(() => p.id);
  const link = owner.url();
  const viewerId = await recipient.evaluate(() => me.user.id);
  await checkPersistence(owner);
  await owner.click('[data-asp="lock"]');
  const restricted = await recipient.evaluate(async (pageId) => {
    try {
      await api("sealedRead", { id: w.id, pageId });
      return 200;
    } catch (e) {
      return e.status;
    }
  }, pageId);
  assert.equal(restricted, 403);
  const share = async (grant) =>
    owner.evaluate(
      async ({ pageId, viewerId, grant }) => {
        await api("pageAccess", {
          id: w.id,
          pageId,
          mode: "restricted",
          grants: grant ? [{ type: "user", id: viewerId, role: "viewer" }] : [],
        });
        return JSON.stringify(await api("load", { id: w.id }));
      },
      { pageId, viewerId, grant },
    );
  const snapshot = await share(true);
  assert.ok(
    !snapshot.includes(message) &&
      !snapshot.includes(code) &&
      !snapshot.includes("ciphertext"),
  );
  step("Verify mobile viewer decryption and lock on access removal");
  await recipient.goto(link);
  await recipient.reload();
  await recipient.waitForSelector(".asp-key");
  await recipient.fill(".asp-key", randomBytes(32).toString("base64"));
  await recipient.click('[data-asp="unlock"]');
  await recipient
    .locator(".asp-status")
    .filter({ hasText: "Incorrect key" })
    .waitFor();
  await recipient.fill(".asp-key", code);
  await recipient.click('[data-asp="unlock"]');
  await recipient.waitForSelector(".asp-editor");
  assert.equal(await recipient.inputValue(".asp-title"), "Title " + message);
  assert.equal(await recipient.locator(".asp-editor").innerText(), message);
  assert.equal(
    await recipient
      .locator(".asp-editor")
      .evaluate((el) => el.isContentEditable),
    false,
  );
  assert.equal(await recipient.locator('[data-asp="save"]').count(), 0);
  assert.ok(
    await recipient
      .locator(".asp-shell")
      .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
  );
  await checkPersistence(recipient);
  // A revocation clears the editor before reloading the whole workspace.
  // Wait for the new projection, not the transient empty document.
  const reloaded = recipient.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/load" && r.status() === 200,
    { timeout: 20000 },
  );
  await share(false);
  await recipient.evaluate(() => {
    void pollUpdates();
  });
  await recipient.waitForSelector(".asp-editor", {
    state: "detached",
    timeout: 20000,
  });
  await reloaded;
  // A revoked direct link must offer a way back without showing the page.
  const home = recipient.locator("section.auth .signin a.act");
  await home.waitFor({ state: "visible" });
  assert.ok(!(await recipient.content()).includes(message));
  await home.click();
  await recipient.waitForSelector("#body.notion-editor", { state: "attached" });
  assert.equal(await recipient.evaluate((id) => !!find(id), pageId), false);
  assert.ok(!(await recipient.content()).includes(message));
  assert.ok(requests.every((r) => !r.includes(message) && !r.includes(code)));
  assert.deepEqual(errors, []);
  console.log(
    "OK · Encrypted pages across accounts, drafts, browser storage, key isolation, read access and revocation",
  );
} catch (error) {
  console.error(
    [stage, error.message, ...errors]
      .join("\n")
      .replaceAll(message, "[redacted]")
      .replaceAll(code || "\0", "[redacted]")
      .slice(0, 1500),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
