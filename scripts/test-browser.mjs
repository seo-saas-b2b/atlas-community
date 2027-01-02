// Browser selection applies only to disposable loopback tests. Keep binary
// overrides separate so a WebKit run can never launch Chromium by mistake.
import { chromium, webkit } from "playwright-core";

export async function launchBrowser({ quiet = false } = {}) {
  const name = process.env.ATLAS_TEST_BROWSER || "chromium";
  if (!["chromium", "webkit", "msedge"].includes(name))
    throw new Error("ATLAS_TEST_BROWSER must be chromium, webkit, or msedge");
  const engine = name === "webkit" ? webkit : chromium;
  const executablePath =
    name === "webkit"
      ? process.env.ATLAS_WEBKIT
      : name === "msedge"
        ? process.env.ATLAS_EDGE
        : process.env.ATLAS_CHROMIUM;
  const browser = await engine.launch({
    headless: true,
    executablePath: executablePath || undefined,
    channel: name === "msedge" && !executablePath ? "msedge" : undefined,
  });
  if (!quiet) console.log(`Browser · ${name} ${browser.version()}`);
  return browser;
}
