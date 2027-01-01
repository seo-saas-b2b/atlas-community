// Exercise Mobile Safari's own networking, cookie storage and startup path.
// All state is fictional. The fixture can only use a new private loopback
// installation. No production profile, account, URL or export is accepted.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import worker from "../dist/worker.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";
import { launchBrowser } from "./test-browser.mjs";

const fixtureOnly = process.argv.includes("--check-fixture");
if (!fixtureOnly && process.platform !== "darwin")
  throw new Error("Run on macOS with Xcode or use --check-fixture");
const sim = (...args) =>
  execFileSync("xcrun", ["simctl", ...args], {
    encoding: "utf8",
    timeout: 180000,
    maxBuffer: 8 * 1024 * 1024,
  }).trim();

function simulator() {
  const data = JSON.parse(sim("list", "-j"));
  const runtime = data.runtimes
    .filter((r) => r.isAvailable && r.name.startsWith("iOS "))
    .sort((a, b) =>
      b.version.localeCompare(a.version, "en", { numeric: true }),
    )[0];
  assert.ok(runtime, "Install an iOS Simulator runtime in Xcode");
  const device = data.devices[runtime.identifier]?.find(
    (d) =>
      d.isAvailable && d.name.startsWith("iPhone") && d.deviceTypeIdentifier,
  );
  const type =
    device?.deviceTypeIdentifier ||
    data.devicetypes.find((d) => d.name === "iPhone 16")?.identifier;
  assert.ok(type, "No compatible iPhone simulator device type");
  console.log("Simulator ·", runtime.name, type.split(".").pop());
  const id = sim(
    "create",
    "Atlas-QA-" + randomBytes(6).toString("hex"),
    type,
    runtime.identifier,
  );
  assert.match(id, /^[0-9a-f-]{36}$/i);
  return id;
}

const dataDir = mkdtempSync(join(tmpdir(), "atlas-ios-"));
const config = serverConfig({
  ATLAS_PORT: String(randomInt(20000, 48000)),
  ATLAS_LOCAL_ONLY: "1",
  ATLAS_DATA_DIR: dataDir,
});
const origin = config.origin;
const password = randomBytes(20).toString("hex");
const start = origin + "/?ios=" + randomBytes(20).toString("hex");
let server, browser, device;
let armed = false;
try {
  // Only the first sign-in form at the random test URL gets a form driver.
  // The normal handler derives and submits the fictional password. Keep all
  // response headers, session handling and authenticated app bytes intact.
  const app = await atlasServer(config, {
    async fetch(req, env) {
      const res = await worker.fetch(req, env);
      if (!armed || req.method !== "GET" || req.url !== start) return res;
      armed = false;
      const html = await res.text();
      assert.ok(html.includes('name="atlas-setup" content="no"'));
      assert.ok(html.includes("</script>"));
      const fill = `document.getElementById("password").value="${password}";
        document.getElementById("submit").click();`;
      return new Response(html.replace("</script>", fill + "</script>"), {
        headers: res.headers,
        status: res.status,
      });
    },
  });
  server = app.server;
  server.listen(config.port, config.bind);
  await once(server, "listening");
  browser = await launchBrowser();
  const setup = await browser.newPage();
  await setup.goto(origin);
  await setup.fill("#code", readFileSync(app.activation, "utf8").trim());
  await setup.fill("#password", password);
  await setup.fill("#confirm", password);
  await setup.click("#submit");
  await setup.waitForSelector("#body.notion-editor");
  await setup.close();
  if (!fixtureOnly) {
    await browser.close();
    browser = null;
    device = simulator();
    sim("boot", device);
    sim("bootstatus", device, "-b");
    sim("ui", device, "appearance", "dark");
  }
  const expected = ["/_atlas/login", "/api/me", "/api/load", "/api/seen"];
  const events = [];
  server.on("request", (req, res) => {
    const path = req.url;
    if (req.method !== "POST" || !expected.includes(path)) return;
    const ua = req.headers["user-agent"] || "";
    const mobile =
      /iPhone/.test(ua) && /Mobile\//.test(ua) && /Safari\//.test(ua);
    const sameOrigin = req.headers.origin === origin;
    res.once("finish", () =>
      events.push({ path, status: res.statusCode, sameOrigin, mobile }),
    );
  });
  const link = start + "#page=home&space=workspace";
  armed = true;
  if (fixtureOnly) {
    const test = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    await test.goto(link);
    await test.waitForSelector("#body.notion-editor");
  } else sim("openurl", device, link);
  for (
    let i = 0;
    i < 180 && !events.some((e) => e.status !== 200 || e.path === "/api/seen");
    i++
  )
    await delay(500);
  for (const event of events) {
    console.log(event.path, event.status, "same origin", event.sameOrigin);
    assert.equal(event.status, 200);
    assert.ok(event.sameOrigin);
    if (!fixtureOnly)
      assert.ok(event.mobile, "Expected Mobile Safari on iPhone Simulator");
  }
  assert.deepEqual(
    events.map((e) => e.path),
    expected,
    "Expected sign-in, profile, workspace and visible page",
  );
  console.log(
    fixtureOnly
      ? "OK · Local form driver only"
      : "OK · Mobile Safari on iPhone Simulator",
  );
} catch (error) {
  // Never print form contents, URL parameters, request bodies or cookies.
  console.error(
    "iOS startup check failed",
    error.name,
    error.code || "",
    error.message
      .split("\n")[0]
      .replace(/[a-f0-9]{24,}/gi, "[redacted]")
      .slice(0, 155),
  );
  process.exitCode = 1;
} finally {
  await browser?.close().catch(() => {});
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dataDir, { force: true, recursive: true });
  if (device) {
    try {
      sim("shutdown", device);
    } finally {
      sim("delete", device);
    }
  }
}
