// Exercise Mobile Safari's own networking, cookie storage and startup path.
// All state is fictional. The fixture can only use a new private loopback
// installation. No production profile, account, URL or export is accepted.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomBytes, randomInt } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { promisify } from "node:util";
import worker from "../dist/worker.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";
import { launchBrowser } from "./test-browser.mjs";

const fixtureOnly = process.argv.includes("--check-fixture");
if (!fixtureOnly && process.platform !== "darwin")
  throw new Error("Run on macOS with Xcode or use --check-fixture");
const run = promisify(execFile);
async function sim(args, timeout = 15000) {
  try {
    const { stdout } = await run("xcrun", ["simctl", ...args], {
      encoding: "utf8",
      timeout,
      killSignal: "SIGKILL",
      maxBuffer: 8 * 1024 * 1024,
    });
    return stdout.trim();
  } catch (error) {
    const retryable =
      error.killed ||
      error.code === 60 ||
      /\bcode[=:\s]+60\b|operation timed out/i.test(error.stderr || "");
    // Child-process errors can embed the command line and the fixture URL.
    throw Object.assign(
      new Error("simctl " + args[0] + (retryable ? " timed out" : " failed")),
      { code: error.code ?? error.signal, retryable },
    );
  }
}

// Start the Simulator application for this exact newly created device before
// booting. This gives SpringBoard a foreground simulator session on CI hosts.
async function openSimulator(device, execute = run) {
  try {
    await execute("open", ["-a", "Simulator", "--args", "-CurrentDeviceUDID", device], {
      encoding: "utf8", timeout: 25000, killSignal: "SIGKILL",
    });
  } catch {
    throw new Error("Could not start the Simulator application");
  }
}

async function simulator() {
  // A cold CoreSimulator service can take more than 15 seconds to enumerate
  // runtimes. Retry only this read, never a sign-in or an assertion.
  let runtimes;
  try {
    runtimes = await sim(["list", "-j"], 45000);
  } catch (error) {
    if (!error.retryable) throw error;
    runtimes = await sim(["list", "-j"], 45000);
  }
  const data = JSON.parse(runtimes);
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
  const id = await sim([
    "create",
    "Atlas-QA-" + randomBytes(6).toString("hex"),
    type,
    runtime.identifier,
  ]);
  assert.match(id, /^[0-9a-f-]{36}$/i);
  return id;
}

async function waitFor(check, timeout) {
  const deadline = performance.now() + timeout;
  while (!check() && performance.now() < deadline) await delay(200);
  return check();
}

async function openSafari(device, link, served) {
  // Keep the loopback server responsive while simctl waits on Mobile Safari.
  for (let attempt = 1; attempt <= 2; attempt++) {
    if (served()) return;
    let timeout;
    try {
      await sim(["openurl", device, link], 30000);
    } catch (error) {
      if (!error.retryable) throw error;
      timeout = error;
    }
    if (await waitFor(served, 8000)) {
      if (timeout) console.log("Mobile Safari reached the fixture despite a simctl timeout");
      return;
    }
    if (attempt === 2)
      throw timeout || new Error("Mobile Safari never requested the sign-in fixture");
    console.log("Waiting for Mobile Safari after launch attempt", attempt);
    if (attempt === 1) {
      try {
        await sim(["launch", device, "com.apple.mobilesafari"], 25000);
      } catch (error) {
        // A warm-up failure can be recovered by opening the URL again.
        console.warn("Mobile Safari warm-up", error.message);
      }
    }
  }
}

function reportFailure(label, error) {
  process.exitCode = 1;
  console.error(
    label,
    error.name,
    error.code || "",
    error.message
      .split("\n")[0]
      .replace(/https?:\/\/[^\s"'<>]+/gi, "[redacted URL]")
      .replace(/[a-f0-9]{24,}/gi, "[redacted]")
      .slice(0, 155),
  );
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
    device = await simulator();
    await openSimulator(device);
    console.log("Simulator application started for the test device");
    await sim(["bootstatus", device, "-b"], 200000);
    console.log("iPhone Simulator booted");
    // The simulator can report a successful boot before SpringBoard is
    // responsive. A slow appearance change must not prevent sign-in testing.
    // WebKit also exercises dark mode in the preceding mandatory test suite.
    try {
      await sim(["ui", device, "appearance", "dark"], 30000);
      console.log("iPhone Simulator requested dark appearance");
    } catch (error) {
      if (!error.retryable) throw error;
      console.warn("Appearance change timed out, testing Safari in the current appearance");
    }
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
    let simulatorCommand;
    await openSimulator("fixture-device", async (...args) => { simulatorCommand = args; });
    assert.equal(simulatorCommand[0], "open");
    assert.deepEqual(simulatorCommand[1], ["-a", "Simulator", "--args", "-CurrentDeviceUDID", "fixture-device"]);
    assert.equal(simulatorCommand[2].timeout, 25000);
    await assert.rejects(openSimulator("fixture-device", async () => { throw Error("fixture error"); }), /Could not start/);
    const test = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 390, height: 844 },
      colorScheme: "dark",
    });
    await test.goto(link);
    await test.waitForSelector("#body.notion-editor");
  } else {
    await openSafari(device, link, () => !armed);
  }
  await waitFor(
    () => events.some((e) => e.status !== 200 || e.path === "/api/seen"),
    60000,
  );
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
  reportFailure("iOS startup check failed", error);
} finally {
  await browser?.close().catch(() => {});
  if (server?.listening) {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
  rmSync(dataDir, { force: true, recursive: true });
  if (device) {
    for (const command of ["shutdown", "delete"]) {
      try {
        await sim([command, device], command === "shutdown" ? 45000 : 20000);
      } catch (error) {
        reportFailure("iPhone Simulator cleanup failed", error);
      }
    }
  }
}
