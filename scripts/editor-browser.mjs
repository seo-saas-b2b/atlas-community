// Exercise the compiled editor with fictional pages in a temporary loopback installation.
import assert from "node:assert/strict";
import { once } from "node:events";
import { randomBytes, randomInt } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { atlasServer, serverConfig } from "./serve.mjs";
import { launchBrowser } from "./test-browser.mjs";

const dataDir = mkdtempSync(join(tmpdir(), "atlas-editor-browser-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(19000, 45000)),
  ATLAS_DATA_DIR: dataDir,
  ATLAS_LOCAL_ONLY: "1",
});
const { origin } = config;
const password = randomBytes(18).toString("hex");
const errors = [], external = [];
const fixture = [
  {
    id: "editor-qa",
    title: "Editor review",
    html: '<h2>A <strong>formatted</strong> heading</h2><ul><li data-task><input type="checkbox" checked>Completed task</li></ul><hr><p>Edit this paragraph</p>',
  },
  {
    id: "editor-qa-child",
    parent: "editor-qa",
    title: "Reference page",
    html: "<p>Fictional reference</p>",
  },
  {
    id: "editor-db",
    title: "Design queue",
    db: { rows: [{ id: "example", title: "Mockup" }], properties: [] },
  },
];
let browser, server, stage, activation;

function step(label) {
  stage = label;
  console.log("• " + label);
}

async function signIn(mobile = false) {
  const context = await browser.newContext({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: mobile ? "dark" : "light",
    locale: "en-US",
    serviceWorkers: "block",
  });
  await context.route("**/*", (route) => {
    const url = new URL(route.request().url());
    if (url.origin === origin || ["data:", "blob:"].includes(url.protocol)) return route.continue();
    external.push(url.origin);
    return route.abort();
  });
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(origin);
  await page.locator("#submit:enabled").waitFor();
  if (!mobile) {
    await page.fill("#code", activation);
    await page.fill("#confirm", password);
  }
  await page.fill("#password", password);
  await page.click("#submit");
  await page.locator("#body.notion-editor").waitFor();
  if (!mobile) {
    await page.evaluate(async (pages) => {
      const id = "workspace";
      const { version, accessVersion, data } = await api("load", { id });
      data.pages.push(...pages);
      await api("save", { id, version, accessVersion, data });
    }, fixture);
  }
  await page.goto(origin + "/#page=editor-qa&space=workspace");
  await page.reload();
  await page.locator("#crumb").getByText("Editor review", { exact: true }).waitFor();
  assert.equal(await page.locator("html").getAttribute("data-theme"), mobile ? "dark" : "light");
  return page;
}

const rows = (page) => page.locator("#body .ne-blocks > .ne-row");
const marked = (page) => rows(page).and(page.locator("[data-block-selected]"));
const pageMenu = (page) => page.locator("#app-menu:popover-open");
const action = (root, name) => root.locator(`[data-a="${name}"]`);

async function selection(page, expected) {
  const selected = marked(page);
  if (expected.length) await selected.nth(expected.length - 1).waitFor();
  else await selected.first().waitFor({ state: "detached" });
  assert.deepEqual(await selected.evaluateAll((elements) => elements.map((row) => row.dataset.type)), expected);
}

async function assertRowHighlight(row) {
  const appearance = (element) => element.evaluate((row) =>
    [null, "::before", "::after"].map((pseudo) => {
      const css = getComputedStyle(row, pseudo);
      return [css.backgroundColor, css.boxShadow, css.outlineStyle, css.outlineColor, css.borderColor];
    }),
  );
  const original = await appearance(row);
  return async () => assert.notDeepEqual(await appearance(row), original, "Selection should be painted on the row");
}

async function activateBlock(row, mobile = false) {
  const grip = row.locator(":scope > .ne-row-tools > .ne-grip");
  if (mobile) await grip.tap();
  else {
    await row.hover();
    await grip.click();
  }
  return row.page().locator(".ne-pop:visible");
}

async function assertPlacement(page, trigger, menu, direction = "below") {
  await menu.waitFor();
  const [a, b] = await Promise.all([trigger.boundingBox(), menu.boundingBox()]);
  const { width, height } = page.viewportSize();
  assert.ok(a && b, "The trigger and dropdown should both be visible");
  assert.ok(b.x >= -1 && b.y >= -1 && b.x + b.width <= width + 1 && b.y + b.height <= height + 1,
    `Dropdown extends outside the ${width}×${height} viewport: ${JSON.stringify(b)}`);
  assert.ok(b.x < a.x + a.width && b.x + b.width > a.x,
    "The dropdown should overlap its trigger horizontally");
  const below = b.y - a.y - a.height;
  const above = a.y - b.y - b.height;
  const distances = direction === "either" ? [below, above] : [direction === "below" ? below : above];
  assert.ok(distances.some((gap) => gap >= -1 && gap <= 16),
    `Dropdown should be adjacent to its trigger, measured gaps ${distances.join(", ")}px`);
}

async function databaseMenus(page, mobile) {
  step("Check icon, view, record and property menus on " + (mobile ? "phone" : "desktop"));
  const activate = (item) => mobile ? item.tap() : item.click();
  await page.goto(origin + "/#page=editor-db&space=workspace");
  await page.reload();
  await page.locator("#crumb").getByText("Design queue", { exact: true }).waitFor();
  if (!mobile) await page.locator(".page-intro").hover();
  const icons = action(page.locator(".page-actions"), "icons");
  const gallery = page.locator(".dec-menu[open]");
  await activate(icons);
  await assertPlacement(page, icons, gallery);
  await activate(gallery.locator('[data-dec="close"]'));
  await gallery.waitFor({ state: "hidden" });

  const tools = page.locator("[data-tools]");
  const panel = page.locator(".ndb-settings-panel:popover-open");
  await activate(tools);
  await assertPlacement(page, tools, panel);
  await activate(panel.locator("[data-more-settings]"));
  await assertPlacement(page, tools, panel);
  await activate(panel.locator("[data-menu-back]"));
  await assertPlacement(page, tools, panel);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });

  await activate(page.locator("[data-new-record]").first());
  const record = page.locator(".atlas-record[open]");
  const more = record.locator('[data-rc="more"]');
  const menu = record.locator(".rc-pop");
  await activate(more);
  await assertPlacement(page, more, menu);
  await activate(more);
  await menu.waitFor({ state: "hidden" });
  const status = record.locator('[data-prop="status"]');
  await activate(status);
  await assertPlacement(page, status, page.locator(".ap-picker:visible"), "either");
}

async function desktopMenus(page) {
  step("Open and dismiss the page dropdown with the keyboard");
  const more = action(page.locator("main > header"), "more");
  const menu = pageMenu(page);
  await more.press("Enter");
  await assertPlacement(page, more, menu);
  assert.equal(await more.getAttribute("aria-expanded"), "true");
  const copy = action(menu, "copy-page");
  assert.ok(await copy.evaluate((button) => button === document.activeElement));
  await page.keyboard.press("ArrowDown");
  assert.ok(await action(menu, "share").evaluate((button) => button === document.activeElement));
  const move = action(menu, "move");
  await move.press("Enter");
  const submenu = page.locator("#app-menu-1:popover-open");
  await action(submenu, "parent").first().waitFor();
  await assertPlacement(page, move, submenu, "either");
  await page.keyboard.press("ArrowLeft");
  await submenu.waitFor({ state: "hidden" });
  await move.waitFor();
  assert.ok(await move.evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
  assert.equal(await more.getAttribute("aria-expanded"), "false");
  assert.ok(await more.evaluate((button) => button === document.activeElement));

  step("Open the account dropdown above the sidebar footer");
  const account = action(page.locator("aside footer"), "account");
  await account.click();
  await assertPlacement(page, account, menu, "above");
  await page.locator("#title").click();
  await menu.waitFor({ state: "hidden" });

  step("Open the access dialog from the page dropdown");
  await more.click();
  await action(menu, "share").click();
  await page.locator("#modal[open]").waitFor();
  await menu.waitFor({ state: "hidden" });
  await page.keyboard.press("Escape");
  await page.locator("#modal").waitFor({ state: "hidden" });
  await menu.waitFor();
  assert.ok(await action(menu, "share").evaluate((button) => button === document.activeElement));
  await page.keyboard.press("Escape");
  await menu.waitFor({ state: "hidden" });
}

async function desktopBlocks(page) {
  step("Drag across all text in a block and extend the full-row selection with the keyboard");
  const heading = rows(page).nth(0);
  const paragraph = rows(page).nth(3).locator(".ne-content");
  const painted = await assertRowHighlight(heading);
  const textBounds = (item) => item.evaluate((body) => {
    const range = document.createRange();
    range.selectNodeContents(body);
    const box = range.getBoundingClientRect();
    return { left: box.left, right: box.right, y: (box.top + box.bottom) / 2 };
  });
  const textBox = await textBounds(heading.locator(".ne-content"));
  const last = await textBounds(paragraph);
  for (const [from, to] of [[textBox, last], [last, textBox]]) {
    const forward = from === textBox;
    await page.mouse.move(forward ? from.left + 1 : from.right - 1, from.y);
    await page.mouse.down();
    await page.mouse.move(forward ? to.right + 4 : to.left + 1, to.y, { steps: 12 });
    await page.mouse.up();
    await selection(page, ["h2", "task", "hr", "p"]);
    await page.keyboard.press("Escape");
    await selection(page, []);
  }
  await page.mouse.move(textBox.left + 1, textBox.y);
  await page.mouse.down();
  await page.mouse.move(textBox.right + 12, textBox.y, { steps: 12 });
  await page.mouse.up();
  await selection(page, ["h2"]);
  await painted();
  assert.equal(await page.evaluate(() => getSelection().toString()), "");
  await page.keyboard.press("Shift+ArrowDown");
  await page.keyboard.press("Shift+ArrowDown");
  await selection(page, ["h2", "task", "hr"]);
  await page.keyboard.press("Shift+ArrowUp");
  await selection(page, ["h2", "task"]);

  step("Keep partial text editable and preserve formatting when copying a selected range");
  await page.evaluate(() => {
    window.addEventListener("copy", (event) => {
      window.editorFixtureCopy = {
        html: event.clipboardData.getData("text/html"),
        text: event.clipboardData.getData("text/plain"),
      };
    }, { once: true });
  });
  await page.keyboard.press("ControlOrMeta+C");
  const copied = await page.evaluate(() => window.editorFixtureCopy);
  assert.ok(copied, "The browser should dispatch a copy event for selected blocks");
  assert.match(copied.html, /<h2>A <strong>formatted<\/strong> heading<\/h2>/);
  assert.match(copied.html, /<li data-task/);
  assert.match(copied.text, /A formatted heading\n.*Completed task/);
  await page.keyboard.press("Escape");
  await selection(page, []);
  step("Select text first, then promote the paragraph to a block with the keyboard");
  await paragraph.click();
  await page.keyboard.press("ControlOrMeta+A");
  assert.equal(await page.evaluate(() => getSelection().toString()), "Edit this paragraph");
  await selection(page, []);
  await page.keyboard.press("ControlOrMeta+A");
  await selection(page, ["p"]);
  await page.keyboard.press("Escape");
  await selection(page, []);
  await paragraph.click();
  await paragraph.press(process.platform === "darwin" ? "Meta+ArrowLeft" : "Home");
  for (let i = 0; i < 4; i++) await paragraph.press("Shift+ArrowRight");
  assert.equal(await page.evaluate(() => getSelection().toString()), "Edit");
  await selection(page, []);
  await page.keyboard.insertText("Revise");
  assert.equal(await paragraph.textContent(), "Revise this paragraph");
  await paragraph.press(process.platform === "darwin" ? "Meta+ArrowRight" : "End");
  await paragraph.press("ControlOrMeta+V");
  const pasted = rows(page).nth(4);
  await pasted.locator("strong").getByText("formatted", { exact: true }).waitFor();
  assert.equal(await pasted.getAttribute("data-type"), "h2");
  assert.equal(await pasted.locator(".ne-content").textContent(), "A formatted heading");
  const pastedTask = rows(page).nth(5);
  assert.equal(await pastedTask.getAttribute("data-type"), "task");
  assert.equal(await pastedTask.locator(".ne-content").textContent(), "Completed task");
  assert.ok(await pastedTask.getByRole("checkbox").isChecked());

  step("Select a range with Shift-click and cut the whole blocks");
  const pastedMenu = await activateBlock(pasted);
  await pastedMenu.getByRole("menuitem", { name: "Select block", exact: true }).click();
  await pastedTask.locator(".ne-content").click({ modifiers: ["Shift"] });
  await selection(page, ["h2", "task"]);
  const storedMarkup = () => page.evaluate(async () => {
    if (!(await flush())) throw Error("Failed to save the editor fixture");
    const { data } = await api("load", { id: "workspace" });
    return data.pages.find((entry) => entry.id === "editor-qa").html;
  });
  const savedWhileSelected = await storedMarkup();
  assert.match(savedWhileSelected, /<strong>formatted<\/strong>/);
  assert.doesNotMatch(savedWhileSelected, /data-block-selected|ne-row|ne-block-status/);
  assert.equal((savedWhileSelected.match(/<h2>/g) ?? []).length, 2);
  await page.keyboard.press("ControlOrMeta+X");
  await selection(page, []);
  assert.deepEqual(await rows(page).evaluateAll((elements) => elements.map((row) => row.dataset.type)), ["h2", "task", "hr", "p"]);
  const savedAfterCut = await storedMarkup();
  assert.match(savedAfterCut, /<p>Revise this paragraph<\/p>/);
  assert.equal((savedAfterCut.match(/<h2>/g) ?? []).length, 1);
  assert.doesNotMatch(savedAfterCut, /data-block-selected|ne-row|ne-block-status/);

  step("Clear full-block selection when navigating to and from a child page");
  await (await activateBlock(heading)).getByRole("menuitem", { name: "Select block", exact: true }).click();
  await selection(page, ["h2"]);
  await action(page.locator("main .children"), "go").click();
  await page.locator("#body").getByText("Fictional reference", { exact: true }).waitFor();
  await selection(page, []);
  await action(page.locator("main > header"), "go").click();
  await page.locator("#body").getByText("Revise this paragraph", { exact: true }).waitFor();
}

async function mobileEditor(page) {
  step("Tap the page dropdown on a dark phone and dismiss it outside");
  const more = action(page.locator("main > header"), "more");
  const menu = pageMenu(page);
  await more.tap();
  await assertPlacement(page, more, menu);
  await page.locator("#crumb").tap();
  await menu.waitFor({ state: "hidden" });

  step("Select and extend a full-block range with touch in dark mode");
  const heading = rows(page).nth(0);
  const painted = await assertRowHighlight(heading);
  const blockMenu = await activateBlock(heading, true);
  await blockMenu.getByRole("menuitem", { name: "Extend selection", exact: true }).tap();
  await selection(page, ["h2"]);
  await painted();
  await rows(page).nth(2).tap();
  await selection(page, ["h2", "task", "hr"]);
  assert.equal(await page.evaluate(() => getSelection().toString()), "");
  await blockMenu.getByRole("menuitem", { name: "Copy selection", exact: true }).waitFor();
  await action(page.locator("main > header"), "menu").tap();
  await page.locator('aside [data-a="go"][data-v="editor-qa-child"]').tap();
  await page.locator("#body").getByText("Fictional reference", { exact: true }).waitFor();
  await selection(page, []);
}

try {
  step("Activate a disposable workspace and seed editor fixtures");
  const app = await atlasServer(config);
  server = app.server;
  activation = readFileSync(app.activation, "utf8").trim();
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  const desktop = await signIn();
  await desktopMenus(desktop);
  await desktopBlocks(desktop);
  await databaseMenus(desktop, false);
  await desktop.context().close();
  const phone = await signIn(true);
  await mobileEditor(phone);
  await databaseMenus(phone, true);
  assert.deepEqual(errors, []);
  assert.deepEqual(external, []);
  console.log("OK · Editor block selection and anchored dropdowns on desktop and phone");
} catch (error) {
  let message = stage + "\n" + error.message + "\n" + errors.join("\n");
  for (const secret of [activation, password])
    if (secret) message = message.replaceAll(secret, "[redacted]");
  console.error(message.replace(/[0-9a-f]{32,}/gi, "[redacted]").slice(0, 1700));
  process.exitCode = 1;
} finally {
  await browser?.close();
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dataDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
