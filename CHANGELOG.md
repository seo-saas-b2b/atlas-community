# Changelog

## 0.12.1 - 2027-01-02

- Keep keyboard composition separate from block commands and search shortcuts. Add cross-platform checks for Android Chrome, Windows Edge, macOS Chrome and WebKit.
- Resume first-time [encrypted page setup](docs/sealed-pages.md) after switching to a password manager. The browser clears the visible key and verifies the key you bring back to the same tab.
- Clarify the optional text decoder setting for older Cloudflare dashboard type definitions. The build still checks that the compiled behavior is unchanged.

## 0.12.0 - 2027-01-02

- Create a restricted [encrypted page](docs/sealed-pages.md) with a client-side key. Protect titles and formatted text, share access with existing members and lock on backgrounding.
- [Encrypt D1 exports](docs/d1-export.md) with an independent key and rehearse recovery in two separate local databases.
- Type-check the exact Worker bundle as well as the dependency declarations. Bring the iPhone simulator to the foreground and retry a delayed Safari launch within a time limit.

See the [operator review](docs/production-review.md#changes-in-0120) before upgrading. Existing pages and access rights stay unchanged.

## 0.11.0 - 2027-01-02

- Share a read-only selection of database columns with an existing member for 30 days. Revoke it from the database sharing panel. Existing page and workspace permissions stay in effect.
- Limit new read-only OAuth database approvals to selected columns. Existing approvals remain unchanged.
- Encrypt individual comments in the browser and give recipients the key through a separate trusted channel. The author, timestamp and thread remain visible.
- Rehearse D1 export and recovery against disposable local databases. Test session and permission changes during reads, and allow more time for a cold iOS simulator to start.

See the [operator review](docs/production-review.md#changes-in-0110) for deployment limits and test instructions.

## 0.10.0 - 2027-01-02

- Choose readable columns for a database agent in Agents & apps. An edit token with limited reads can change only an explicit subset of those columns.
- Apply the same policy to REST, MCP, record lookup and search. Exclude record bodies, attachments, derived fields and saved views from limited reads.
- Check the actual read and write lists in the interface. Recheck permissions after loading data and before saving a new version.
- Measure repeated local reads and edits with `npm run endurance` on an isolated, fictional workspace.

Existing tokens, OAuth approvals and member roles keep their permissions. The first limited read token adds nullable policy columns as needed. See the [operator guide](docs/agents.md#limit-what-an-agent-can-read).

## 0.9.0 - 2027-01-02

- Restrict a database agent to selected writable fields in Agents & apps. A status-only grant can update existing records without creating new ones. Read access is unchanged.
- Enforce the same field permissions in REST and MCP. Return the allowed IDs in `get_schema` and verify the actual grant in the mobile and desktop interface.
- Check an isolated D1 recovery with `npm run d1:verify`. Inspect snapshot, membership, history and attachment consistency, compare counts against another restored copy and report totals without including content.

Existing credentials keep their permissions. The first field-restricted grant adds a nullable column. No new external service is required. Review the [agent guide](docs/agents.md) and [restore checks](docs/d1-restore.md) before rollout.

## 0.8.0 - 2027-01-02

- Highlight selected blocks across their full width and extend a range with the mouse, keyboard or touch. Keep partial text selection and table cell editing separate.
- Copy, cut, paste and delete a range of blocks together. Keep selection markers out of saved content.
- Anchor page, account, database, record, property, icon, cover and reader menus to their triggers. Keep long dropdowns scrollable on narrow screens.
- Exercise the compiled editor with fictional pages in Chromium and WebKit, including touch, dark mode and keyboard navigation.

No database migration or permission changes are required.

## 0.7.0 - 2027-01-02

- Add an optional OAuth resource server for read-only MCP access on a canonical HTTPS installation. Check signed access tokens locally against configured public keys.
- Let owners approve one page or database for an external client and subject, review the expiry and revoke the connection. Support English, French and Spanish.
- Test the compiled Worker with two signing algorithms, SQLite and local D1. Keep ordinary Atlas tokens available on existing routes.
- Keep the local test server responsive while Mobile Safari opens on a new iPhone Simulator.

No provider is enabled by default. Existing credentials and accounts keep their scope. The first OAuth approval adds two nullable columns and a partial index. See the [operator guide](docs/oauth.md) before configuring a provider.

## 0.6.0 - 2027-01-02

- Give one agent permission to read one database and add or edit its records. Check the effective tools from the connection panel and revoke the grant independently.
- Show the last recorded tool use and flag credentials expiring within 72 hours. Store a single timestamp on the grant.
- Record verified external backup and restore drill dates in owner security settings. Highlight missing or overdue checks. Add a disposable restore drill that checks rights, attachments and credential removal.
- Offer encrypted copies of unsaved pages from the editor. Import them separately in the personal vault, then compare changes before applying them.
- Reduce initial script size, revalidate generic assets after authentication and evaluate single-target agent permissions along the page ancestry.

- Exercise touch sign-in, a linked page edit, reload and startup recovery in Chromium and WebKit. Check browser request origins on a disposable local server. The same engine selection now works with the navigation benchmark.
- Test WebKit on macOS and sign-in in Mobile Safari on iPhone Simulator in continuous integration and run both browser suites before release packaging.

Upgrade the application code and reload open tabs. Existing grants keep their permissions. The first activity check can add a nullable `lastUsed` column to `grants`. The recovery panel creates an installation-level table for owner-confirmed dates. No reactivation, invitations or password changes are required. Back up your installation before upgrading.

## 0.5.3

- Reuse unchanged sidebar rows on page switches while recomputing visibility, selection and recent pages. Resolve a page’s sharing audience along its parent chain. See the [measurements](docs/production-review.md).
- Read an unchanged owner profile and workspace list in one database statement. Avoid rewriting the profile and return only a flag for stored provider credentials.
- Recheck sessions, permissions and workspace revisions after loading private content and before committing workspace or attachment changes. Discard staged objects when access changes before publication.
- Keep masked recovery and invitation fields empty, limit reveals to 30 seconds and hide codes on tab changes or copy. Discard newly issued agent tokens on session end or navigation.

Reload open tabs after upgrading. No migration, new activation or password change is required. See the [security review](docs/security-review.md) for scope and limits.

## 0.5.2

- Fix a sign-in failure that could leave the workspace on “Unavailable · Home”. Internal browser requests now send the Atlas origin consistently, even when the document suppresses referrers. Server origin checks and session controls are unchanged.
- Apply the same rule to uploads, member management, imports, agent checks and sign-out. No document path is included in the referrer.
- Show a translated recovery screen with the HTTP status when available. Retry preserves the requested page. Home opens the workspace without the link.

Reload the existing tab once. No new password, activation or database migration is needed.

## 0.5.1

- Make both UTF-8 decoder options explicit for the Cloudflare editor. Encoded MCP tool names must match the request exactly, including any leading byte order mark.
- Check the compiled Worker against both Cloudflare and standard web worker types. Exercise encoded tool names in the D1 smoke test.

This patch includes the search, session privacy and agent setup improvements in 0.5.0. Reload open tabs after upgrading. No data migration or credential changes are needed. See the [production review](docs/production-review.md) and [agent guide](docs/agents.md).

## 0.5.0

- Filter search by page, database or record. Navigate from the keyboard, load more results and keep typing while Atlas checks document bodies. The editor now loads four initial script and stylesheet files instead of eight.
- Open **Settings → Agents & apps** to copy client setup examples, verify discovery and read permissions, and revoke selected workspace connections together. Access tokens stay hidden until explicitly revealed.
- Connect through MCP Streamable HTTP or the new Node.js stdio adapter. Check tool scope with `node scripts/read-pages.mjs --check` without fetching page data. Existing REST operations and 2025 MCP clients remain supported.
- Bind authenticated UI actions to the tab’s session. Hide sensitive titles and setup codes when tabs are backgrounded. Recheck other tabs after login or sign-out. Idle sign-out remains optional.

Reload all open tabs after upgrading. Preserve the installation key, database and proxy headers. No new setup, invitations or token rotation are required. The personal vault remains separate from workspace data. Review [production readiness](docs/production-review.md) and [agent setup](docs/agents.md) before onboarding a team.

## 0.4.1

- Define built-in database properties with explicit string keys so the Cloudflare editor can validate the compiled Worker without reporting invalid key types. The stored schema, identifiers and option colors stay unchanged.
- Type-check the exact JavaScript bundle in the release pipeline before running integration tests.
- Document how to validate the login page from Cloudflare while keeping embedded sign-in screens blocked.

No additional database migration or passphrase change is needed when updating from 0.4.0.

## 0.4.0

Atlas now has an [encrypted vault](docs/vault.md) for each signed-in account. Existing pages, team access and agent grants stay unchanged.

- Create and search private text notes with small attachments. Sync between devices with a separate passphrase. Transfer an encrypted copy using an independent key. The vault has a total capacity of 1 MiB and no passphrase reset.
- Rotate the phrase, handle concurrent edits without silent overwrites and export an unsaved note before discarding a conflicting draft.
- Choose idle sign-out per browser session in Settings → Security. It starts off unless the operator sets a ceiling. Sessions still expire within 14 days. To keep the previous one-hour idle policy, set `ATLAS_SESSION_IDLE_MINUTES=60`.
- Render long sidebar branches in batches and defer indexing database records until a query is entered. The notification badge receives timestamps only. Empty inboxes skip reading the workspace snapshot.
- Exercise the vault on desktop and mobile, D1 simulation, SQLite, libSQL and the existing V18 profile. Use `npm run benchmark` or `npm run benchmark -- --mobile` with Chromium installed for local rendering measurements.

Back up the database and keep the installation key. The update adds a session preference column and creates an isolated vault table on first use. Reload existing tabs after deployment. Only vault contents are encrypted end to end. Standard pages, databases and existing backups retain their previous access model.

## 0.3.1

This security update limits unattended sessions and gives users control over information sent outside Atlas.

- End browser sessions after 60 minutes of inactivity by default. Check the account before revealing a restored tab.
- Block remote images until the viewer opts in for that session. Operators can disable Gemini, Unsplash and remote images with `ATLAS_LOCAL_ONLY=1`.
- Review and edit the request before sending it to Gemini. Calm can mask detected email addresses or remove the page excerpt.
- Limit attachment details in MCP and REST responses, exclude internal comments from agent searches and keep upload names out of new client URLs.
- Strengthen browser request checks and update the local Cloudflare simulator’s WebSocket dependency.

Back up the database and preserve the installation key. Session tables update automatically. Some users will need to sign in again. Reload open tabs before using Calm. Existing agent grants remain separate from browser sessions. See [privacy controls](docs/privacy.md) for configuration and limits.

## 0.3.0

Atlas now supports individual accounts for private team workspaces.

- Grant viewer, commenter or editor access with a one-use invitation that expires after 24 hours. Owners deliver codes privately. Changing access revokes the member's sessions.
- Enable an authenticator app for an owner or a member. Setup uses a local QR code or a manual key. Codes expire and cannot be replayed.
- Keep accounts, roles and enabled authenticators in verified SQLite backups. Restores exclude sessions, pending invitations and incomplete enrollments.
- Build a Cloudflare Pages ZIP with a dedicated D1 binding. Public release downloads are optional and separate from the private workspace.
- Test both account types on desktop and mobile, including sign-in, recovery and offboarding.

Existing installations retain their owner and content. Back up the database and installation key before upgrading. Atlas creates the extra tables as needed. Review teamspace and direct page grants before inviting anyone.

## 0.2.0

This release adds owner account controls and a verified restore path for Node and SQLite.

- Change the owner password, review sessions and sign out other devices or all devices from Settings → Security.
- Create a single-use recovery code before losing access. Using it ends all sessions and invalidates agent keys, migration credentials and pending MCP approvals.
- Recheck the live owner session when issuing agent credentials or approving an MCP import.
- Create and verify a local SQLite backup. Restore into a new directory without carrying over active sessions or access tokens. Keep a separate protected copy of the installation key.
- Test selective Notion import, sign-in, session revocation and account recovery in desktop and mobile Chromium in CI.

Existing 0.1.1 installations keep their owner and content. Atlas creates a recovery table automatically. Back up the installation before updating. Sign in after the update to set up a recovery code. Cloudflare D1 and hosted Turso still require provider-specific backups.

## 0.1.1

First public release candidate. Import a Notion export into a separate private workspace, approve an agent migration inside Atlas, or start with a blank installation. Run locally with Node.js and SQLite, on Cloudflare with D1 or with the experimental Vercel and Turso adapter.

- Fixed a Vercel cold-start error by selecting the HTTP libSQL client and supporting CommonJS dependencies in the generated ES module.
- Added an automatic import of the compiled function during packaging. The build stops if the handler cannot load.
- No database migration or new credentials are required for an existing Community installation.

## 0.1.0

Initial internal Community build, prepared from the Atlas V18 editor.

- Added single-owner installation on a blank D1 database, one-time activation and independent local storage.
- Added a first-run guide with shortcuts for notes, databases and agent access.
- Included rich pages, multi-view databases, checklists, CSV, history, MCP and REST.
- Added resumable Markdown and CSV imports from Notion, an example workspace, owner-approved MCP staging and a way to discard unfinished imports.
- Added a Node.js SQLite server, Docker Compose files and an experimental Vercel adapter backed by Turso.
- Separated installation metadata from the portable Worker, including a compatibility profile for activated v18 databases.
- Reduced default token lifetime to seven days, restricted read-only tool discovery, bounded streamed JSON and updated test dependencies.
- Added local setup, dry-run deployment, source checks, GitHub CI and a recovery test using fictional data.
- Removed private workspace data, import-specific recovery tables, account-specific hosting code and the demo login.

Public links, member invitations, email recovery and multi-user sign-in are outside this release.
