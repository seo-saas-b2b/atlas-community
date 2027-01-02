# Production review · Atlas Community 0.12.1

**2 January 2027 · Engineering review**

An optional [OAuth resource server](oauth.md) accepts narrowly scoped MCP reads. The provider handles external sign-in and consent. The owner independently approves the client and target in Atlas. OAuth is disabled on a default installation.

The owner can review backup and restore dates, check recent grant use and issue an agent editor for one database. A failed save now offers per-page encrypted export. Installation owners must still run and verify their actual backup procedures.

Version 0.5.3 reduces database work during account checks, speeds up sharing permission calculations and keeps unchanged sidebar rows mounted when switching pages. Navigation still checks the current workspace, language and visible actions on each render.

The 0.5.2 patch addresses startup requests sent with a null origin. Regression coverage includes a blocked startup request and retry on the same page. Desktop Chromium and mobile emulation do not establish native iOS compatibility.

The 0.5.1 patch updates the MCP name decoder and adds a second Worker type check. The patch leaves the search implementation unchanged.

**Decision**  A small team can pilot this build on a private installation with representative, non-sensitive records. Keep client-critical workflows on their existing system until the operator checks below are complete. The test evidence covers the shared software. Each deployment keeps its own storage, identity, proxy, backups and access policies.

## What was reviewed

The engineering pass used fictional owners, collaborators, agent grants, content, media and imports on disposable installations. It covers the shared browsing and editing flows, legacy profile support, the desktop and narrow-screen interfaces, MCP, REST and deployment packaging. It does not include an intrusion test, external security certification, formal accessibility conformance assessment, long-running production load or a hosted disaster recovery exercise.

| Area | Evidence and result | Remaining work |
| --- | --- | --- |
| Identity and sessions | Chromium verified that a sign-out closes private content in another tab. A stale document cannot sign out a newly authenticated session. Automated tests cover owner recovery, second factors, idle limits and role changes. | Reload existing tabs. Enroll each person in MFA. Offline devices can retain previously displayed content. |
| Permission boundaries | Scope tests cover restricted parents, members, teamspaces, archived records and agent reads. The owner can revoke a displayed group of tokens without deleting grants created concurrently elsewhere. | Independently review actual assignments. Workspace editors retain wider access than database editors. The owner can limit column reads and writes for database tokens. Review existing tokens, OAuth approvals and human roles separately. |
| Private content | The vault covers notes and small files. Mobile sync, rotation, local search and stale writes were tested. Browser checks cover remote image consent and a simulated outbound AI review. | Regular pages, uploads and backups remain readable to operators. Vault copies cannot be recalled. No external AI provider received customer data in these checks. |
| Saving, recovery and migration | Optimistic version checks, conflicts, backup validation, restoration on disposable data and replay of the import flow were exercised. Tests cover a previously activated v18 installation. | Establish scheduled backups and test recovery into an isolated copy using the actual host's tooling. Define recovery objectives with the team. |
| Search and navigation | Title matches appear before content hits. Results can be filtered by page, database or record. Arrow navigation, narrow layouts, virtual keyboard sizing and access changes have regression coverage. | Check iOS Safari and Android on real devices, especially input composition and the virtual keyboard. |
| Editing and databases | Test suites cover block editing, forms, clipboard, CSV, formulas, calendar, gallery, filters, sorts, templates, discussion and history. | Run a representative, anonymized agency project with large attachments. Concurrent changes use version reconciliation. Live character-by-character co-editing is outside this release. |
| Agent setup | Chromium verified secret-free examples, a real local read with a synthetic credential and both single and group revocation. A Node child process exercised stdio against a loopback service. The CLI checks server metadata without opening documents. | Confirm each target client against a sample page. Test each external provider on a dedicated sample installation. Separate SSE subscriptions remain unsupported. |
| Delivery | Check Worker syntax, type-check both Worker targets using the published jose declarations, verify package sources, run the dependency advisory check, build the Vercel adapter and compare archive checksums. | Review production settings and role separation after each release. The Vercel adapter remains experimental. |

See the [security review](security-review.md), [agent setup guide](agents.md), [data flows](architecture.md), [vault limits](vault.md) and [release procedure](releases.md).

## Mobile sign-in and recovery · 2 January 2027

The 0.5.3 Worker downloaded from the GitHub release was checked on isolated loopback installations. Chromium 158 and Playwright WebKit 27.2 opened a child-page link in a fresh touch context at 390 × 844 in dark mode. Both signed in, saved a title containing accented characters and reloaded the correct page. The server observed the correct Origin and a successful response for sign-in, account lookup, workspace load and save. The header, title and editor fit the viewport.

Separate tests simulated a 403 during account lookup or workspace loading and verified that manual retry preserved the link. These results cover the published software with fictional accounts. They cannot establish that a particular production account or a physical iPhone works. Repeat the [browser checks](../README.md#browser-checks) after a change to login, request headers or session handling.

### iPhone Simulator

The [Mobile Safari check](../scripts/ios-browser.mjs) creates a disposable workspace on the Mac's loopback interface with external providers disabled. After activation it opens a single-use local URL in a new iPhone Simulator. An in-memory test driver fills and submits the fictional owner's sign-in form. The app still handles password derivation, sign-in, cookies, workspace loading and page visibility. The server checks for Mobile Safari, the expected Origin and successful responses for all four requests. No credentials, screenshots or workspace content are uploaded.

The test shuts down and deletes only its own simulator. Use `--check-fixture` to exercise the form driver locally in Playwright without starting an iPhone Simulator. That mode does not count as an iOS run. Neither mode checks a physical keyboard, Face ID or iCloud Keychain.

## Changes in 0.12.1

Test a switch to a password manager before the first save. Return to the same tab and enter the key to continue. An interrupted setup is kept in memory only. Check a wrong key and a revoked page as well. No database or access changes are required to upgrade.

## Changes in 0.12.0

Use two fictional accounts to test [encrypted pages](sealed-pages.md). Check a wrong key, a read-only share, a stale edit and a revoked reader. Existing pages stay unchanged. The first save creates the separate `atlas_sealed_pages` table. Keep a full database backup. Older versions cannot display encrypted pages.

The [D1 recovery drill](d1-drill.md) now uses an encrypted export. The optional [remote export command](d1-export.md) needs a dedicated key, a trusted host and separate storage. A local rehearsal cannot establish that hosted recovery works.

The build checks the bundled Worker directly against Cloudflare declarations. A second build uses the package declarations. The build compares the normalized code before and after adding type information. CI also checks the simulator launch sequence on a fixture. Only a successful macOS run exercises Mobile Safari.

## Changes in 0.11.0

Owners can restrict a new OAuth database approval or create an independent [read-only view for a member](column-member-access.md). Test a restricted database with a second account before sharing sensitive content. Existing permissions remain effective. [Encrypted discussion comments](sealed-comments.md) use a separate key per message. They do not encrypt page content or discussion metadata.

Run `node scripts/concurrent-workspace.mjs` for a loopback HTTP check with two fictional workspaces. Each round sends three updates from the same starting version per workspace. One succeeds and two receive a conflict. Concurrent reads must be consistent. This exercises version checks on a single local server with one owner account.

Run `node scripts/d1-backup-drill.mjs` for the [local D1 restore drill](d1-drill.md). The drill never connects to a hosted database. Schedule independent protected exports and verify a separate restore before relying on the installation for critical records.

## Changes in 0.10.0

A database credential can now read a subset of columns and edit a subset of those. Tests cover search, direct card reads, hidden metadata, stale policies, revocation, changes during a read or save and preservation of unselected fields. The owner can check the granted scope from a narrow screen. See the [agent guide](agents.md) for remaining metadata and limitations.

The [local endurance check](endurance.md) performs repeated reads and edits against a fictional workspace and checks the resulting snapshot. Concurrent users and production infrastructure require separate measurement. The Cloudflare editor can still flag types inside the bundled JOSE implementation. The two project checks use the package's published type declarations.

## Changes in 0.9.0

A database editor grant can restrict updates to selected fields. Coverage includes mixed allowed and denied writes, alias handling, revoked credentials, a concurrent policy change and mobile grant verification. This setting does not hide columns from reads. Existing credentials keep their original scope.

The [offline restore checker](d1-restore.md) validates a restored SQLite file with synthetic tests for D1 object chunks, owner membership, permissions, history references, attachments and baseline reductions. A restore on the actual hosting account still requires a separate drill and service checks.

## Changes in 0.8.0

The editor now distinguishes a whole block range from a partial text selection. The range belongs to a single list of sibling blocks and clears when the editor closes. Menus follow their triggers and adapt to the visible viewport. The clipboard remains subject to browser permissions. Test native selection handles, the software keyboard and clipboard prompts on the actual devices you support.

Run `npm run test:browser` with Chromium and again with `ATLAS_TEST_BROWSER=webkit`. The editor checks use disposable local storage and reject outgoing requests. This release keeps the existing database schema, permission model and API.

## Changes in 0.7.0

The four initial scripts and styles total 1,048,122 bytes, or 342,622 bytes with gzip level 9. The additional OAuth controls account for most of the increase over 0.6.0. The signing library runs on the server. A fresh 6,000-page permission benchmark measured 2.470 ms for the previous full-tree check and 0.315 ms for the current scoped path. See the methodology below.

The compiled Worker tests exercise the protected resource on local SQLite and Miniflare D1. They cover disabled discovery, owner-only approval, a single target, expired access, replacement grants, the read-only tool set and ordinary Atlas credentials. No external provider or customer account participates.

## Measured changes from 0.5.3 to 0.6.0

The four initial CSS and JavaScript responses total 1,041,738 bytes before compression, down from 1,159,110. Gzip at level 9 yielded 340,600 bytes versus 351,117. Matching validators return HTTP 304 without a response body only after successful authentication. The initial HTML, workspace, attachments and on-demand vault UI are excluded. These are build measurements. Production latency varies by host.

Run `node scripts/benchmark-agent-access.mjs` to compare permission evaluation for a scoped agent on 6,000 synthetic pages. In one Node.js 24 run, the median of 31 alternating samples fell from 2.451 ms to 0.301 ms. The new path validates the page index and evaluates the target ancestry only. This measures CPU time for one decision, excluding storage, network and document processing.

Chromium and WebKit on a 390 px dark screen exercised a database grant, read check, expiry label, revocation, keyboard entry of backup dates and an interrupted save. The draft test disables network access, downloads a copy, checks its contents using the one-copy key, reconnects and verifies the saved page after reload.

## Measured changes from 0.5.2 to 0.5.3

| Operation | 0.5.2 | 0.5.3 |
| --- | --- | --- |
| `/api/me` for an unchanged owner profile, excluding session validation | 3 SQL statements, 1 write | 1 SQL statement, 0 writes |
| Sharing audience calculation, run 1 | 123.08 ms | 0.56 ms |
| Sharing audience calculation, run 2 | 185.46 ms | 1.23 ms |
| Open a page, desktop (1280 × 900, light) | 10.3 ms | 5.5 ms |
| Open a page, mobile emulation (390 × 844, dark) | 9.8 ms | 6.6 ms |

The sharing benchmark isolates CPU time for determining who can access a page in a fictional workspace with 6,000 pages, 32 users and a nesting depth of eight. Each run reports the median of nine samples after three warm-ups.

The navigation benchmark used local Chromium 158 with 2,401 fictional pages and 6,000 records. Each value is the median of three run medians, with seven measured page switches after two warm-ups per run. These figures include browser layout and exclude network and database latency. Mobile emulation runs on desktop hardware. Reproduce with `npm run benchmark` and `npm run benchmark -- --mobile` on each revision.

## Historical measurements from 0.4.1 to 0.5.0

These timings measure browser work on local synthetic data. They exclude the network, D1 latency and actual phone hardware. Run `npm run benchmark` and `npm run benchmark -- --mobile`. Use the same 0.5.0 benchmark script against the earlier source when comparing versions. The dataset includes 2,401 pages and 6,000 records. Each value is the median of three run medians with seven measured samples per run in Chromium 158.

| Operation | Desktop 0.4.1 → 0.5.0 | Mobile viewport, dark theme 0.4.1 → 0.5.0 |
| --- | --- | --- |
| Initial title query | 6.2 → 2.5 ms | 5.2 → 2.7 ms |
| Six rapid query changes | 18.4 → 6.4 ms | 20.5 → 6.8 ms |
| Match in final record body | 36.9 → 17.3 ms | 38.0 → 17.4 ms |
| Open search | 4.0 → 4.7 ms | 3.6 → 3.7 ms |
| Open a page | 7.7 → 7.8 ms | 5.0 → 4.8 ms |

The extra filters cost a fraction of a millisecond on opening. Most savings come from reusing indexed text within the active dialog, yielding while scanning bodies and keeping visible results stable. Closing or changing workspace discards the search projection. The authenticated page requests four initial scripts and styles, down from eight. The uncompressed total fell from approximately 1.52 MB to 1.16 MB. This excludes the HTML, dynamic workspace data, images and on-demand vault module.

## Before handling sensitive production records

1. **Owner** — Check individual memberships, review every editor grant, use a unique login credential and enable two-step verification. Keep recovery material off the application host.
2. **Operator** — Verify the production origin, independent database, private file access and proxy header handling. Keep request bodies, secrets and authentication headers out of logs. Check latency, errors and storage growth using aggregate data only.
3. **Operator** — Recover a backup into an isolated installation, record actual restore time, verify a sample document, permissions and attachment, then confirm that stale access is unavailable. Never run this drill over the only live copy.
4. **Team lead** — Complete the mobile editing, reconnect, conflicting-save, limited-agent and offboarding journeys on a fictional workspace. Keep a rollback revision and record the operating owner for each service.
5. **Independent reviewer** — Commission an independent assessment of the deployed application and hosting controls before expanding access. Retest any changes and record residual risks.

## Product priorities after this release

| Priority | User need | Acceptance criterion |
| --- | --- | --- |
| 1 | Verify the actual hosting setup | Restore a protected provider backup to an isolated target and document operator checks. Confirm production account recovery and MFA. |
| 1 | Narrow sensitive reads | Evaluate column visibility across search, calculated values, exports and every API response before promising read isolation. |
| 2 | Recover larger drafts | Support recovery beyond the encrypted note size limit. Preserve conflict review and keep export explicit. |
| 2 | Verify provider interoperability | Test sign-in, consent, key rotation and revocation with the chosen provider and clients. The automated checks use local signing fixtures. |
| 2 | Make mobile work predictable | Test native keyboards and assistive technologies on physical devices. Keep primary actions visible at large text sizes. |
