// Exercise end-to-end encryption across two fresh browser profiles. The
// loopback server and all generated data are disposable. No provider access.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "./test-browser.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";

const dataDir = mkdtempSync(join(tmpdir(), "atlas-vault-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(19000, 45000)),
  ATLAS_DATA_DIR: dataDir,
});
const { origin } = config;
const marker = () => randomBytes(12).toString("hex");
const password = marker(),
  phrase = marker(),
  wrong = marker(),
  title = "Draft-" + marker(),
  body = "Note-" + marker(),
  edit = "Edit-" + marker();
const filename = "Record-" + marker() + ".txt",
  file = Buffer.from("Content-" + marker());
const secrets = [
  password,
  phrase,
  wrong,
  title,
  body,
  edit,
  filename,
  file.toString(),
  file.toString("base64"),
];
let server, browser, stage;
let reads = 0,
  writes = 0;
const errors = [];
const step = (s) => {
  stage = s;
  console.log("• " + s);
};
function privateData(input) {
  const text = Buffer.isBuffer(input) ? input.toString() : String(input);
  return secrets.some(
    (value) => text.includes(value) || text.includes(encodeURIComponent(value)),
  );
}
async function inspectBrowser(page) {
  const state = await page.context().storageState({ indexedDB: true });
  const additional = await page.evaluate(async () =>
    JSON.stringify({
      session: { ...sessionStorage },
      title: document.title,
      url: location.href,
      caches: await caches.keys(),
    }),
  );
  assert.ok(
    !privateData(JSON.stringify(state)) && !privateData(additional),
    "Cleartext in browser state",
  );
}
async function client(mobile, activation) {
  const context = await browser.newContext({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1320, height: 910 },
    isMobile: mobile,
    hasTouch: mobile,
    locale: "en-US",
    colorScheme: mobile ? "dark" : "light",
    serviceWorkers: "block",
  });
  await context.route("**/*", async (route) => {
    const request = route.request(),
      url = new URL(request.url());
    if (["data:", "blob:"].includes(url.protocol)) return route.continue();
    if (url.origin !== origin) {
      errors.push("External request");
      return route.abort();
    }
    const headers = await request.allHeaders();
    if (
      [
        request.url(),
        JSON.stringify(headers),
        request.postDataBuffer() || "",
      ].some(privateData)
    ) {
      errors.push("Cleartext in a request");
      return route.abort();
    }
    if (url.pathname === "/api/vault") {
      const input = request.postDataJSON();
      if (input.record) {
        writes++;
        if (
          Object.keys(input.record).sort().join() !==
            "iv,payload,revision,salt" ||
          !input.record.payload
        )
          errors.push("Unexpected encrypted envelope");
      } else reads++;
    }
    return route.continue();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await page.waitForSelector("#submit:enabled");
  if (activation) {
    await page.fill("#code", activation);
    await page.fill("#confirm", password);
  }
  await page.fill("#password", password);
  await page.click("#submit");
  await page.waitForSelector("#body.notion-editor");
  if (mobile) await page.click('main > header [data-a="menu"]');
  return page;
}
const button = (page, action) =>
  page.click('#atlas-vault [data-vault="' + action + '"]');
const submit = (page) => page.click("#atlas-vault [data-go]");
const field = (page, name, value) =>
  page.fill('#atlas-vault [data-field="' + name + '"]', value);
async function fits(page) {
  assert.ok(
    await page.locator("#atlas-vault").evaluate((el) => {
      const box = el.getBoundingClientRect();
      return (
        box.x >= -1 &&
        box.right <= innerWidth + 1 &&
        box.top >= -1 &&
        box.bottom <= innerHeight + 1 &&
        el.scrollWidth <= el.clientWidth + 1
      );
    }),
    "Vault overflows the viewport",
  );
}
async function open(page) {
  await page.click('aside [data-a="vault"]');
  await page.waitForSelector(
    "#atlas-vault[data-view=gate] [data-field=phrase]",
  );
  await fits(page);
}
async function unlock(page, secret = phrase) {
  await field(page, "phrase", secret);
  await submit(page);
  await page.waitForSelector("#atlas-vault[data-view=editor]");
  await fits(page);
}
async function lock(page) {
  await button(page, "lock");
  await page.waitForSelector("#atlas-vault", { state: "detached" });
  assert.ok(!privateData(await page.content()), "Cleartext visible after lock");
  await inspectBrowser(page);
}
async function saved(page) {
  await page
    .locator(".av-status")
    .filter({ hasText: "Encrypted and saved" })
    .waitFor();
  await inspectBrowser(page);
}
async function note(page, expected) {
  await page.waitForSelector(".av-body");
  assert.equal(await page.inputValue(".av-title"), title);
  assert.equal(await page.inputValue(".av-body"), expected);
  assert.equal(await page.textContent(".av-files [data-file]"), filename);
  await fits(page);
}
async function download(page, selector) {
  const [item] = await Promise.all([
    page.waitForEvent("download"),
    page.click(selector),
  ]);
  return {
    name: item.suggestedFilename(),
    buffer: readFileSync(await item.path()),
  };
}
try {
  step("Create a vault and sync a private note with an attachment");
  const app = await atlasServer(config);
  server = app.server;
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  const desktop = await client(
    false,
    readFileSync(app.activation, "utf8").trim(),
  );
  await open(desktop);
  await field(desktop, "again", phrase);
  await unlock(desktop);
  await desktop.click(".av-rail [data-vault=create]");
  await desktop.fill(".av-title", title);
  await desktop.fill(".av-body", body);
  await desktop.setInputFiles("#av-attach", {
    name: filename,
    mimeType: "text/plain",
    buffer: file,
  });
  await desktop.waitForSelector(".av-files [data-file]");
  await saved(desktop);
  await lock(desktop);
  step("Check a wrong passphrase and reopen the saved note on mobile");
  const phone = await client(true);
  await open(phone);
  assert.equal(await phone.locator("[data-field=again]").count(), 0);
  const before = writes;
  await field(phone, "phrase", wrong);
  await submit(phone);
  await phone
    .locator(".av-status.av-error")
    .filter({ hasText: "Unable to decrypt" })
    .waitFor();
  assert.equal(await phone.inputValue("[data-field=phrase]"), "");
  assert.equal(await phone.locator(".av-title").count(), 0);
  assert.equal(writes, before);
  await unlock(phone);
  await phone.fill(".av-search", filename);
  await phone.click(".av-list [data-note]");
  await note(phone, body);
  const plain = await download(phone, ".av-files [data-file]");
  assert.equal(plain.name, filename);
  assert.ok(plain.buffer.equals(file));
  await phone.fill(".av-body", edit);
  await button(phone, "save");
  await saved(phone);
  step("Transfer an encrypted note and reject a mismatched copy key");
  await button(phone, "export");
  await phone.waitForSelector("#av-key");
  const code = await phone.inputValue("#av-key");
  assert.ok(code.length === 43);
  secrets.push(code);
  await fits(phone);
  await inspectBrowser(phone);
  const copy = await download(phone, "[data-vault=get]");
  assert.equal(copy.name, "atlas-note.atlas-note");
  assert.ok(!privateData(copy.buffer), "Cleartext in encrypted copy");
  assert.equal(JSON.parse(copy.buffer).format, "atlas.note.v1");
  await lock(phone);
  await open(desktop);
  await unlock(desktop);
  await desktop.click(".av-list [data-note]");
  await note(desktop, edit);
  await desktop.click(".av-rail [data-vault=import]");
  await desktop.setInputFiles("#av-source", {
    ...copy,
    mimeType: "application/octet-stream",
  });
  const wrongCode = randomBytes(32).toString("base64url");
  secrets.push(wrongCode);
  await field(desktop, "code", wrongCode);
  await submit(desktop);
  await desktop.waitForSelector(".av-status.av-error");
  await field(desktop, "code", code);
  await submit(desktop);
  await note(desktop, edit);
  await saved(desktop);
  assert.equal(await desktop.locator(".av-list [data-note]").count(), 2);
  step("Rotate the passphrase with another device still open");
  const replacement = marker(),
    staleEdit = "Conflict-" + marker();
  secrets.push(replacement, staleEdit);
  await phone.reload();
  await phone.waitForSelector("#body.notion-editor");
  await phone.click('main > header [data-a="menu"]');
  await open(phone);
  await unlock(phone);
  await phone.click(".av-list [data-note='0']");
  await note(phone, edit);
  await button(desktop, "change");
  await field(desktop, "old", wrong);
  await field(desktop, "phrase", replacement);
  await field(desktop, "again", replacement);
  const oldWrites = writes;
  await submit(desktop);
  await desktop
    .locator(".av-status.av-error")
    .filter({ hasText: "Unable to decrypt" })
    .waitFor();
  assert.equal(writes, oldWrites);
  await field(desktop, "old", phrase);
  await field(desktop, "phrase", replacement);
  await field(desktop, "again", replacement);
  await submit(desktop);
  await desktop.waitForSelector("#atlas-vault[data-view=editor]");
  await saved(desktop);
  await lock(desktop);
  step(
    "Keep a stale draft available for encrypted export without overwriting the rotated vault",
  );
  const conflict = phone.waitForResponse(
    (response) =>
      response.url() === origin + "/api/vault" && response.status() === 409,
  );
  await phone.fill(".av-body", staleEdit);
  await button(phone, "save");
  await conflict;
  await phone
    .locator(".av-status.av-error")
    .filter({ hasText: "newer version" })
    .waitFor();
  await note(phone, staleEdit);
  await button(phone, "export");
  await phone.waitForSelector("#av-key");
  const staleCode = await phone.inputValue("#av-key");
  assert.notEqual(staleCode, code);
  secrets.push(staleCode);
  const rescue = await download(phone, "[data-vault=get]");
  assert.ok(!privateData(rescue.buffer));
  await button(phone, "lock");
  await button(phone, "discard");
  await phone.waitForSelector("#atlas-vault", { state: "detached" });
  await inspectBrowser(phone);
  await open(desktop);
  await field(desktop, "phrase", phrase);
  await submit(desktop);
  await desktop
    .locator(".av-status.av-error")
    .filter({ hasText: "Unable to decrypt" })
    .waitFor();
  await unlock(desktop, replacement);
  await desktop.click(".av-list [data-note='0']");
  await note(desktop, edit);
  await desktop.click(".av-rail [data-vault=import]");
  await desktop.setInputFiles("#av-source", {
    ...rescue,
    mimeType: "application/octet-stream",
  });
  await field(desktop, "code", staleCode);
  await submit(desktop);
  await note(desktop, staleEdit);
  await saved(desktop);
  assert.equal(await desktop.locator(".av-list [data-note]").count(), 3);
  await lock(desktop);
  assert.ok(reads >= 5 && writes >= 7, "Expected sync reads and writes");
  assert.deepEqual(errors, []);
  for (const name of readdirSync(dataDir).filter((n) =>
    n.startsWith("atlas.sqlite"),
  ))
    assert.ok(
      !privateData(readFileSync(join(dataDir, name))),
      "Cleartext in SQLite storage",
    );
  console.log(
    "OK · Vault sync, local search, file round-trip, encrypted transfer, passphrase rotation, conflict recovery and cleartext checks",
  );
} catch (error) {
  let message = [stage, error.message, ...errors].join("\n");
  for (const secret of secrets)
    message = message.replaceAll(secret, "[redacted]");
  console.error(
    message.replace(/[0-9a-f]{24,}/gi, "[redacted]").slice(0, 1250),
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

if (!process.exitCode) await import("./sealed-comments-browser.mjs");
