<img src="docs/atlas.svg" width="56" alt="Atlas">

# Atlas Community

**Keep project notes, tasks and an AI agent’s source material in one workspace. Choose exactly which page or database the agent can read.**

[Notion import](docs/notion.md) · [Install](#choose-an-installation) · [Releases](docs/releases.md) · [Agent quickstart](docs/agents.md) · [Production review](docs/production-review.md) · [Architecture](docs/architecture.md) · [Account recovery](docs/account.md) · [Backups](docs/backup.md) · [Security](SECURITY.md)

**0.12.1 · MIT · Private team workspaces · English by default**

A client brief sits next to internal pricing. An assistant needs the brief to produce a summary. In Atlas, issue a seven-day read token for that one page, check the response and revoke it after delivery. A database token also includes its records. Other pages stay outside that token’s scope.

I built Atlas to use this workflow in agency work. This edition starts with a blank workspace, a separate owner account and storage under the operator’s control.

**Stefan Delaunay** · Creator of Atlas Community

For confidential text, choose **New page → Encrypted page**. The browser encrypts the title and formatted text. [Save the page key separately](docs/sealed-pages.md) before editing or sharing.

Use the [encrypted vault](docs/vault.md) for private text notes and small files. The browser encrypts them before sync. Transfer individual notes using a separate key per copy. Standard workspace content stays available to authorized teammates and integrations under its existing permissions.

## Choose an installation

| I want to… | Path | Where my data lives |
| --- | --- | --- |
| Try Atlas on my computer | [Quick start](#quick-start) | Local SQLite file |
| Run a private instance on Cloudflare | [Workers setup](docs/deploy.md) | One dedicated D1 database |
| Upload a ZIP through the Cloudflare dashboard | [Pages setup](docs/pages.md) | One dedicated D1 database |
| Deploy on Vercel | [Vercel setup](docs/vercel.md) | Remote Turso libSQL database |
| Use my own server | [Node.js or Docker Compose](docs/self-host.md) | SQLite on a persistent volume |

A single codebase serves each installation. Choose one path and keep its database and key together. No account with an AI provider is required. The Vercel path is experimental. Validate it with sample data first.

## Quick start

Download a tagged source archive, extract it and open its directory. Install **Node.js 24.15 or a newer 24.x** with npm. Then run

```sh
npm ci
npm start
```

1. Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Use this exact address.
2. On the first visit, choose `.atlas/server/activation.txt` in the setup form or paste its contents. Set a unique password of at least 12 characters. In a macOS file picker, press **Command + Shift + .** to show hidden files.
3. Open **Settings → Security → Authenticator app**. [Enable two-step verification](docs/account.md) and save your recovery code somewhere safe.
4. On **Home**, start typing, create a database, choose **Import from Notion** or connect an agent.

Stop with Ctrl+C. Run `npm run serve` again to reopen the same installation. Stop the server to [create and verify a backup](docs/backup.md). Keep a separate protected copy of `.atlas/server/atlas.key`. Keep the entire `.atlas/` directory private. Developers can run `npm run dev` for a separate Cloudflare simulator using `.atlas/local/`. Stop one server before switching to the other.

## Invite a teammate

In **Settings → Members**, create a private invitation code for a viewer, commenter or editor. Deliver it directly to the intended person. Codes expire in 24 hours. Atlas sends no email. The recipient chooses **Member → Use an invitation code** at sign-in. Each account can enable two-step verification. Review [member access and recovery](docs/account.md) before sharing.

## Try a migration without sharing real data

Run `npm run example` in another terminal. In Atlas, choose **Import from Notion**, select `.atlas/example.zip`, keep **Studio** selected, clear **Internal notes** and enable teamspaces. The preview should show four pages including a database, three records, one attachment and one teamspace. Start the import and open **Campaign brief** in the new workspace.

For your own data, [follow the migration guide](docs/notion.md). Use a Markdown & CSV export for files or connect a trusted MCP client to Notion and Atlas. Both methods create a separate private workspace. Check the preview and verify the result before retiring your source.

## Deploy on Cloudflare

For a dashboard upload, see the [Pages setup guide](docs/pages.md). To use Workers directly, follow the steps below.

After `npm ci`, choose an unused Worker name and create an empty D1 database. Replace the sample names, subdomain and UUID in these commands.

```sh
npx wrangler login
npx wrangler whoami
npx wrangler d1 create my-atlas-data
npm run configure -- --name my-atlas --database my-atlas-data --database-id YOUR_DATABASE_UUID --origin https://my-atlas.your-subdomain.workers.dev
npm run plan
```

Check the target. Run `npm run deploy -- --confirm my-atlas` only when ready to publish to that Worker. Use `.atlas/production/activation.txt` at first login. The [deployment guide](docs/deploy.md) covers backups and upgrades. D1 stores documents and attachments. No R2 bucket is required.

## Deploy on Vercel

After `npm ci`, run `npm run vercel:prepare`. Create a separate Turso database and connect a Vercel project to **only** `.atlas/vercel-app`. Set the five [Production variables](docs/vercel.md), then run `vercel --cwd .atlas/vercel-app --prod`. Keep the sibling folder `.atlas/vercel-private` offline. This build uses Vercel Functions and persistent remote storage. It runs independently of Cloudflare.

## Deploy with Docker Compose

Set a dedicated HTTPS origin and run `ATLAS_ORIGIN=https://atlas.example.com docker compose up -d --build`. Configure a reverse proxy to local port 8787. Retrieve the one-time activation code from the private volume using the [self-hosting guide](docs/self-host.md). The same guide covers a plain Linux service.

## What you can do

| Workflow | Included |
| --- | --- |
| Move from Notion | Local ZIP preview, private teamspaces, checkpoints, verification and an optional agent-assisted import |
| Write a brief | Rich text, slash commands, nested checklists, columns, images, files, block copy and paste |
| Track delivery | Tables, boards, lists, calendars, galleries, templates, formulas, grouping, CSV and bulk changes |
| Find and recover work | Keyboard search with filters for pages, databases and records, favorites, recent items, teamspace organization, page and record history |
| Connect an agent | MCP over HTTP or stdio, 12 operations over MCP and REST, OpenAPI, expiring scopes and group revocation |
| Protect access | Individual accounts, optional authenticator MFA, session revocation, owner recovery and verified backups for Node and SQLite |
| Work across devices | Responsive editor, light and dark themes, English by default, French and Spanish in settings |

External images start blocked. Review what Calm sends to Gemini, enable optional idle sign-out or disable external providers using the [privacy controls](docs/privacy.md). See [data flows](docs/architecture.md) for what leaves your installation.

### Select and move content

Drag across a whole paragraph or click its handle to highlight the entire block. Use Shift + click or Shift + Up / Down to extend the selection. On touch screens, tap the first handle, choose **Extend selection** and tap the last block.

In a paragraph, press Ctrl + A (Command + A on Mac) once to select its text, then again to select the block. The highlighted rows can be copied, cut, pasted or deleted together. Escape clears a selection. Select part of a sentence to format just those words.

Menus open below their buttons when space allows. Near the bottom of the screen they can open above. Long menus scroll independently.

## Share a database without sharing the full page

Keep the database restricted. As the owner, choose **Share columns** in its sharing panel, select an existing member and choose the fields they need. The member opens **Shared columns** in the account menu. The [read-only view](docs/column-member-access.md) expires after 30 days. Check the member’s existing page, team and workspace access first. A narrower view cannot remove broader permissions.

For a sensitive discussion, [encrypt an individual comment](docs/sealed-comments.md) and send the key separately. The host can still see who posted and when. Ordinary pages and comments remain readable to the server.

## Choose which columns an agent can see and edit

A project tracker can contain both delivery dates and internal costs. In **Settings → Agents & apps**, select one database and enable **Restrict readable fields**. Select **Status** and **Due date** for a delivery report. Choose **Create read token** and use **Test read access** to verify the actual grant.

To let the same agent update status, also enable **Restrict writable fields**, choose **Status** only and create an edit token. Record titles, notes, attachments, formulas, saved views and cost columns stay out of this example. The database name, IDs, version and record count remain visible. Existing tokens retain their original permissions. See [field permissions](docs/agents.md#limit-what-an-agent-can-read).

## Test a connection

Choose **Settings → Agents & apps** in the account menu. Select a page, choose **Create read token**, then **Test read access**. For clients using an external identity provider, see [optional read-only OAuth](docs/oauth.md). The [agent guide](docs/agents.md) covers Codex, VS Code, other HTTP clients and the local stdio adapter. To check a token without reading documents, run `node scripts/read-pages.mjs --check` with the environment variables in the guide.

```sh
npm run check
```

The [local endurance check](docs/endurance.md) measures repeated permission checks and record edits using fictional data. Run it with `npm run endurance -- --seconds=60`.

This builds the Worker, tests the editor and API, starts a disposable D1 installation, activates a fictional owner, saves and reloads content, checks agent boundaries and restores a copy of the test database. It also checks the source tree for common packaging mistakes. No cloud credentials are used.

### Browser checks

The browser suite uses temporary local installations and fictional accounts. It checks invitations, authenticator enrollment, account recovery, vault sync, revocation and read-only agent access. On a dark touch screen it opens a link to a child page, signs in, edits the title and verifies it after a reload. The test server checks that the browser sends the expected origin.

```sh
node_modules/.bin/playwright-core install chromium webkit --only-shell
npm run test:browser
ATLAS_TEST_BROWSER=webkit npm run test:browser
```

Follow the [platform test guide](docs/platforms.md) for Windows Edge, macOS Chrome, WebKit and Chrome on an Android emulator.

Use `ATLAS_CHROMIUM` or `ATLAS_WEBKIT` to point to a compatible existing Playwright executable. To measure navigation with the same engine selection, run `npm run benchmark -- --mobile`. These checks emulate a phone viewport and touch input. A physical iPhone remains useful for checking keyboard behavior, autofill and backgrounding.

On a Mac with Xcode and an iOS Simulator runtime, run `ATLAS_TEST_BROWSER=webkit node scripts/ios-browser.mjs` after the build. The test creates its own temporary iPhone Simulator, opens Mobile Safari and checks the sign-in and workspace requests. The [test setup](docs/production-review.md#iphone-simulator) uses fictional credentials.

## Check a D1 recovery

Set up [encrypted D1 exports](docs/d1-export.md) on a trusted host. Run the [local restore drill](docs/d1-drill.md) before scheduling real exports.

Run `npm run d1:verify -- /private/disposable/restored.sqlite` against a standalone, restored copy. Review the [offline verification guide](docs/d1-restore.md) before comparing snapshots or testing a recovery. The command does not create backups or change a remote database.

## Protect work in progress

- **Agents & apps → Access** shows the approximate last successful tool call and flags tokens expiring within 72 hours.
- **Settings → Security → Backup and restore** records [operator checks](docs/backup.md). The owner verifies the backup and performs the restore outside Atlas.
- If a save fails, choose **Not saved** to retry or [export an encrypted draft](docs/vault.md#recover-an-unsaved-page). Keep the tab open until you save or secure a copy.

## Scope of this release

- One owner per installation and individual member accounts. Anonymous page links and public sign-up are disabled.
- A single-page token is read-only. Database tokens support separate lists of readable and writable fields. OAuth database approvals can also restrict readable columns. Workspace-wide editing is a separate choice. Both edit options require confirmation.
- This is an early self-hosted release. It has no password reset by email, live multiplayer editing, automatic Notion synchronization or built-in scheduled backup.
- Test your own hosted deployment, proxy and database recovery before using critical data. Vercel and Turso remain experimental.
- Start with non-sensitive data. Read the [security review](docs/security-review.md) and [operating policy](SECURITY.md) before introducing client work.

## Maintain one release line

Contribute changes to `main`. Publish tagged releases through the [release workflow](docs/releases.md). A release packages source, a portable Worker and SHA-256 checksums. Existing installations update their code separately while keeping their own database and secrets. Never build a release from an installation directory.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md), the [roadmap](ROADMAP.md) and [release notes](CHANGELOG.md). The project uses the [MIT license](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for icon credits.
