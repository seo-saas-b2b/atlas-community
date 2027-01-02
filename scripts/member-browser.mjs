// Real browser checks on a throwaway local installation. No external requests.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launchBrowser } from "./test-browser.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";
import { authenticator } from "./browser-authenticator.mjs";

const dataDir = mkdtempSync(join(tmpdir(), "atlas-members-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(19000, 45000)),
  ATLAS_DATA_DIR: dataDir,
});
const { origin } = config;
const password = randomBytes(16).toString("hex"),
  newPass = randomBytes(16).toString("hex"),
  email = "example@atlas.invalid",
  name = "Fictional Tester";
const errors = [];
let browser, server, stage;
function step(value) {
  stage = value;
  console.log("• " + value);
}
async function client(mobile) {
  const page = await browser.newPage({
    viewport: mobile
      ? { width: 390, height: 844 }
      : { width: 1280, height: 840 },
    isMobile: mobile,
    hasTouch: mobile,
    locale: "es-ES",
    colorScheme: "dark",
    serviceWorkers: "block",
  });
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ["data:", "blob:"].includes(url.protocol))
      return route.continue();
    errors.push("external");
    return route.abort();
  });
  page.on("pageerror", () => errors.push("page"));
  page.setDefaultTimeout(12000);
  await page.goto(origin);
  await page.waitForSelector("#submit:enabled");
  assert.equal(await page.inputValue("#lang"), "en");
  return page;
}
async function account(page) {
  if (page.viewportSize().width < 700 && !(await page.locator('#root').evaluate((el) => el.classList.contains('toggle'))))
    await page.click('main > header [data-a="menu"]');
  await page.click('footer [data-a="account"]');
}
async function createInvite(page) {
  await page.click('[data-a="members"]');
  await page.click('[data-a="invite-member"]');
  await page.waitForSelector("#atlas-members:not([aria-busy]) #member-email");
  await page.fill("#member-email", email);
  assert.equal(await page.inputValue("#member-role"), "viewer");
  await page.click("#atlas-members button[type=submit]");
  assert.ok(!(await page.inputValue("#member-code")));
  await page.click("[data-member=reveal]");
  const code = await page.inputValue("#member-code");
  await page.click("[data-member=reveal]");
  assert.ok(!(await page.inputValue("#member-code")));
  assert.ok(code.length === 64);
  assert.equal(await page.getAttribute("#member-code", "type"), "password");
  await page.click("[data-member=done]");
  await page.waitForSelector("[data-member=revoke]");
  assert.equal(await page.locator("#member-code").count(), 0);
  await page.click("[data-member=close]");
  return code;
}
async function login(page, pass, { code, secret, lastStep } = {}) {
  await page.click("#member-login");
  if (code) {
    await page.click("#member-join");
    await page.fill("#display-name", name);
    await page.fill("#code", code);
    await page.fill("#confirm", pass);
  }
  await page.fill("#email", email);
  await page.fill("#password", pass);
  await page.click("#submit");
  if (secret) {
    await page.waitForSelector("#otp:enabled");
    await page.fill(
      "#otp",
      authenticator(
        secret,
        Math.max(lastStep + 1, Math.floor(Date.now() / 30000)),
      ),
    );
    await page.click("#submit");
  }
  await page.waitForSelector("footer [data-a=account]", { state: "attached" });
}
async function signedOut(page) {
  const response = await page.request.post(origin + "/api/me", {
    headers: { Origin: origin },
    data: {},
  });
  assert.equal(response.status(), 401);
  await page.reload();
  await page.waitForSelector("#member-login");
}
try {
  const app = await atlasServer(config);
  server = app.server;
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  step("Create a single-use viewer invitation");
  const owner = await client(false);
  await owner.fill("#code", readFileSync(app.activation, "utf8").trim());
  await owner.fill("#password", password);
  await owner.fill("#confirm", password);
  await owner.click("#submit");
  await account(owner);
  const code = await createInvite(owner);
  step("Claim on mobile and change the member password");
  const member = await client(true);
  await login(member, password, { code });
  step("Grant selected columns on a private database to a member");
  await owner.evaluate(async () => {
    const id = "workspace";
    const { version, accessVersion, data } = await api("load", { id });
    data.pages.push({ id: "excerpt-db", title: "Private projects", db: {
      rows: [{ id: "excerpt-row", title: "Visible project", secret: "Hidden value", notes: "Hidden record body" }],
      properties: [{ id: "secret", name: "Private field", type: "text" }],
    } });
    await api("save", { id, version, accessVersion, data });
    await api("pageAccess", { id, pageId: "excerpt-db", mode: "restricted", grants: [] });
    await load(id);
    openPage("excerpt-db");
    window.AtlasSharing.share("excerpt-db");
  });
  await owner.getByRole("button", { name: /Share columns/ }).click();
  await owner.waitForSelector("[data-column-member]");
  await owner.locator('[data-column-field][value="title"]').check();
  await owner.getByRole("button", { name: "Grant read access" }).click();
  await owner.getByRole("button", { name: "Revoke" }).waitFor();
  const ordinaryPages = await member.evaluate(async () => (await api("load", { id: "workspace" })).data.pages.map((p) => p.id));
  assert.ok(!ordinaryPages.includes("excerpt-db"));
  await account(member);
  await member.click('[data-a="column-excerpts"]');
  await member.waitForSelector('#modal [data-excerpt-id]');
  await member.click('#modal [data-excerpt-id]');
  await member.waitForSelector('#modal .excerpt-table');
  const excerpt = await member.locator('#modal .excerpt-table').innerText();
  assert.match(excerpt, /Visible project/);
  assert.doesNotMatch(excerpt, /Hidden value|Hidden record body|Private field/);
  assert.ok(await member.locator('#modal').evaluate((el) => el.scrollWidth <= el.clientWidth + 1 && el.getBoundingClientRect().right <= innerWidth + 1));
  step("Revoke the selected-column grant");
  const revoked = owner.waitForResponse((r) => new URL(r.url()).pathname === "/api/columnMemberRevoke");
  await owner.getByRole("button", { name: "Revoke" }).click();
  assert.equal((await revoked).status(), 200);
  await owner.getByRole("button", { name: "Revoke" }).waitFor({state:"detached"});
  await owner.waitForSelector('[data-column-member]');
  assert.equal(await owner.getByRole("button", { name: "Revoke" }).count(), 0);
  await member.evaluate(() => document.querySelector('#modal').close());
  await account(member);
  await member.click('[data-a="column-excerpts"]');
  await member.getByText('No columns have been shared with you.').waitFor();
  assert.equal(await member.locator('#modal [data-excerpt-id]').count(), 0);
  await member.evaluate(() => document.querySelector('#modal').close());
  await account(member);
  await member.click(".settings-entry");
  assert.equal(await member.locator("[data-a=notion-import]").count(), 0);
  await member.click("[data-a=security]");
  await member.waitForSelector("#security-idle");
  assert.equal(await member.locator("[data-security=recovery]").count(), 0);
  assert.equal(await member.locator("[data-security=all]").count(), 0);
  assert.equal(await member.inputValue("#security-idle"), "0");
  assert.ok(
    await member
      .locator("#atlas-security")
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 1,
      ),
  );
  await member.selectOption("#security-idle", "15");
  await member.waitForSelector(
    "#atlas-security:not([aria-busy]) #security-idle",
  );
  await member.click("[data-security=back]");
  await member.click("[data-a=security]");
  await member.waitForSelector("#security-idle");
  assert.equal(await member.inputValue("#security-idle"), "15");
  await member.click("[data-security=password]");
  await member.fill("#member-current", password);
  await member.fill("#member-new", newPass);
  await member.fill("#member-repeat", newPass);
  await member.click("#atlas-members button[type=submit]");
  await member.waitForSelector("#member-login");
  await login(member, newPass);
  step("Set up the member authenticator");
  await account(member);
  await member.click(".settings-entry");
  await member.click("[data-a=security]");
  await member.waitForSelector("#security-idle");
  assert.equal(await member.inputValue("#security-idle"), "0");
  await member.click("[data-security=mfa]");
  await member.fill("#member-current", newPass);
  await member.click("#atlas-members button[type=submit]");
  await member.waitForSelector("#atlas-members:not([aria-busy]) #member-qr");
  const secret = (await member.textContent("#member-secret")).trim();
  assert.ok(/^[A-Z2-7]{32}$/.test(secret));
  assert.ok(
    await member
      .locator("#atlas-members")
      .evaluate(
        (el) =>
          el.scrollWidth <= el.clientWidth + 1 &&
          el.getBoundingClientRect().right <= innerWidth + 1,
      ),
  );
  const lastStep = Math.floor(Date.now() / 30000);
  await member.fill("#member-otp", authenticator(secret, lastStep));
  await member.click("#atlas-members button[type=submit]");
  await member
    .getByText("Two-step verification is on.", { exact: true })
    .waitFor();
  assert.equal(await member.locator("#member-secret").count(), 0);
  step("Change a member role and confirm it revokes old sessions");
  await owner.reload();
  await account(owner);
  await owner.click('[data-a="members"]');
  await owner.locator(".as-row").filter({ hasText: name }).click();
  await owner.locator(".as-row").filter({ hasText: "Can comment" }).click();
  await owner.waitForSelector('[data-a="invite-member"]');
  await signedOut(member);
  step("Require the authenticator, then remove the member");
  await login(member, newPass, { secret, lastStep });
  await owner.locator(".as-row").filter({ hasText: name }).click();
  await owner.locator(".as-danger").first().click();
  await owner.locator(".as-danger").last().click();
  await owner.waitForSelector('[data-a="invite-member"]');
  await signedOut(member);
  assert.deepEqual(errors, []);
  console.log(
    "OK · Member invitation, mobile sign-in, password change, MFA, role change and removal",
  );
} catch (e) {
  console.error(
    stage,
    e.name,
    e.message
      .replace(/[0-9a-f]{24,}|[A-Z2-7]{32}|\d{6}/gi, "[redacted]")
      .slice(0, 480),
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
