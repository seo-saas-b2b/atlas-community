// Synthetic, local Chromium benchmark of the shared Community and legacy UI.
// No Atlas installation, saved credentials or external network requests.
// Run with node scripts/benchmark-navigation.mjs [--mobile]. To compare
// old and new builds, run the same script from both checked-out revisions.
// Set ATLAS_CHROMIUM when using an existing local browser executable.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { frontend } from "../cloudflare/frontend.mjs";

const origin = "https://atlas.test";
const build = frontend();
const ids = Array.from({ length: 1200 }, (_, i) => "page-" + i);
const pages = ids.map((id, i) => ({
  id,
  title: "Project " + i,
  html: "<p>Example brief</p>",
  icon: "page",
  fav: i % 200 === 0,
}));
const rows = Array.from({ length: 6000 }, (_, i) => ({
  id: "row-" + i,
  title: "Delivery " + i,
  notesHTML: "<p>Example delivery</p>",
}));
pages.push({
  id: "records",
  title: "Deliveries",
  db: { rows, properties: [] },
});
for (let i = 0; i < 1200; i++)
  pages.push({
    id: "item-" + i,
    title: "Note " + i,
    html: "<p>Example note</p>",
    parent: "records",
    sourceRow: rows[rows.length - 1 - i].id,
  });
const state = {
  id: "fiction",
  name: "Fictional studio",
  data: { pages },
  roles: Object.fromEntries(pages.map((page) => [page.id, "full"])),
  role: "owner",
  version: 1,
  accessVersion: 1,
};
const replies = {
  "/api/me": {
    user: { id: "sample", name: "Sample" },
    workspaces: [{ id: state.id, name: state.name, role: state.role }],
    language: "en",
  },
  "/api/load": state,
  "/api/version": { role: state.role, version: 1, accessVersion: 1 },
  "/api/session": { userId: "sample" },
  "/api/inbox": { items: [], requests: [] },
  "/api/seen": { readers: [] },
};
const browser = await chromium.launch({
  executablePath: process.env.ATLAS_CHROMIUM || undefined,
});
try {
  const mobile = process.argv.includes("--mobile");
  const viewport = mobile
    ? { width: 390, height: 844 }
    : { width: 1280, height: 900 };
  const page = await browser.newPage({
    viewport,
    isMobile: mobile,
    hasTouch: mobile,
    colorScheme: mobile ? "dark" : "light",
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.route("**/*", (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (url.origin !== origin) {
      errors.push("Unexpected external request");
      return route.abort();
    }
    if (Object.hasOwn(replies, path))
      return route.fulfill({ json: replies[path] });
    if (Object.hasOwn(build, path))
      return route.fulfill({
        body: build[path],
        contentType: path.endsWith(".js")
          ? "text/javascript"
          : path.endsWith(".css")
            ? "text/css"
            : "text/html",
      });
    errors.push("Unknown path " + path);
    return route.abort();
  });
  await page.goto(origin);
  await page.waitForSelector("#body.notion-editor", { timeout: 15000 });
  const measurements = await page.evaluate(async () => {
    // Force style and layout after each action. No network or animation time.
    const timings = async (run) => {
      const ms = [];
      for (let i = 0; i < 9; i++) {
        document.querySelector("#modal").close();
        await new Promise((resolve) => requestAnimationFrame(resolve));
        document.body.getBoundingClientRect();
        const start = performance.now();
        run(i);
        document.body.getBoundingClientRect();
        if (i >= 2) ms.push(performance.now() - start);
      }
      return Math.round(ms.sort((a, b) => a - b)[3] * 10) / 10;
    };
    const open = await timings((i) => openPage("page-" + i));
    const treeRows = document.querySelectorAll("aside [data-node]").length;
    const search = await timings(() => {
      const selector =
        innerWidth <= 780 ? "main [data-a=search]" : "aside [data-a=search]";
      document.querySelector(selector).click();
    });
    const suggestions = document.querySelectorAll(
      "#results [data-a=go]",
    ).length;
    return { open, search, treeRows, suggestions };
  });
  await page.fill("#query", "Delivery 5999");
  await page
    .getByText("Delivery 5999", { exact: false })
    .first()
    .waitFor({ timeout: 10000 });
  assert.deepEqual(errors, []);
  console.log(
    JSON.stringify({
      browser: browser.version(),
      viewport,
      pages: pages.length,
      records: rows.length,
      samples: 7,
      medianOpenPageMs: measurements.open,
      medianOpenSearchMs: measurements.search,
      sidebarRows: measurements.treeRows,
      initialSuggestions: measurements.suggestions,
    }),
  );
} finally {
  await browser.close();
}
