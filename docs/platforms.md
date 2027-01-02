# Cross-platform browser checks

Open Atlas in your browser. The Node commands below are for maintainers running a local test installation. No production login, workspace export or API key is needed. Tests create temporary workspaces and remove them when they finish.

## What counts as a pass

The [platform workflow](https://github.com/seo-saas-b2b/atlas-community/actions/workflows/platforms.yml) records each job separately. Look at the job for the exact commit. Each browser opens the built Worker through a local HTTP server. The test activates a fictional owner, clears cookies, signs in again and verifies an edit survives a reload. It checks menu bounds and light and dark themes. Desktop jobs also check selection, copy and paste, encrypted pages, permissions and revocation.

| Target | How to read the result |
| --- | --- |
| Windows Edge | The browser must identify itself as Edge on a Windows runner. |
| macOS Chrome | The runner starts the installed Google Chrome application on macOS. |
| macOS WebKit | This is Playwright WebKit. The result does not establish a Safari application version. |
| Chrome on Android | The job must reach the end of the Chrome test on a fresh Android emulator. A cancelled job, missing Chrome installation or boot timeout is inconclusive. |
| Pixel 7 layout | Desktop Chromium uses a touch profile. This checks layout only and cannot establish Android compatibility. |

On a development machine use Node.js 24.15 or later. Run `npm ci` and `npm run build` first.

## Windows with Microsoft Edge

Run in PowerShell with Edge already installed.

```powershell
$env:ATLAS_TEST_BROWSER = "msedge"
node scripts/platform-browser.mjs desktop
node scripts/editor-browser.mjs
node scripts/sealed-comments-browser.mjs
```

## macOS with Chrome and WebKit

```sh
ATLAS_CHROMIUM="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" node scripts/platform-browser.mjs desktop
node_modules/.bin/playwright-core install webkit
ATLAS_TEST_BROWSER=webkit node scripts/platform-browser.mjs desktop
```

## Android

The emulator test is limited to a disposable GitHub-hosted runner. It uses a fresh Android virtual device, with the local test server reached through a temporary ADB reverse port. The test refuses to run on a personal device. For a quick local check of the narrow layout, run the following commands.

```sh
node_modules/.bin/playwright-core install chromium --only-shell
node scripts/platform-browser.mjs pixel
```

## Physical device checks

Before a broader rollout, test a fictional workspace with an actual phone and the keyboards used by the team. Confirm suggestions and accented characters without inserting extra blocks. Open the keyboard in a table near the bottom of the screen and switch to a password manager during encrypted page setup. Return to the same tab, unlock, edit and save. Test a reload, orientation change, file picker and clipboard access. Browser automation cannot validate every keyboard, extension or operating system dialog.
