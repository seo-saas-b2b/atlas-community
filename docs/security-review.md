# Atlas Community 0.12.0 security review

**Release engineering self-review · 2 January 2027**

**Recommendation** — Start with a private installation and fictional accounts. Before adding confidential records, test account recovery, member offboarding and a restore on your chosen platform. For disclosure and support, see [Security](../SECURITY.md).

See the [production review](production-review.md) for user journeys, measured performance and remaining operator checks.

## Trust model

One owner controls every workspace in an installation. Invited members authenticate individually. Direct page grants, restrictions and teamspace membership can change a person’s effective access. Review these when reducing a workspace role. Anonymous page links and public signup remain disabled. Use separate deployments, databases and secrets for independent owners.

This review covers the Community source for Cloudflare Workers with D1, Node.js with SQLite and the experimental Vercel adapter with Turso libSQL. Local tests use disposable storage. Hosted permissions, backups and reverse proxies require separate verification.

The review considered unauthorized web requests, overbroad agent permissions, stale writes, accidental disclosure through imports and loss of access after a restore. It assumes the owner controls their browser, the hosting account, the database and any reverse proxy. Administrators with database access can read workspace content. The installation key protects saved provider credentials and enrolled authenticator secrets. Only the dedicated [personal vault](vault.md) and its encrypted note transfers use end-to-end encryption. Ordinary documents, uploads and workspace backups remain readable to operators.

## Controls and changes verified in source

| Area | Behavior in 0.12.0 |
| --- | --- |
| First use | Standard setup requires an empty database, binds it to a key fingerprint and consumes a one-time activation code. Repeating setup cannot reset the owner. |
| [Encrypted pages](sealed-pages.md) | The browser encrypts rich text and the title with a per-page key. The server checks page access, session, snapshot and revision. The service sees access metadata. |
| [Encrypted D1 exports](d1-export.md) | The operator supplies a dedicated key. Authentication precedes publication of the restored SQL. Use encrypted temporary storage and retain the key separately. |
| Encrypted vault | Session-bound reads and writes recheck account identity, enforce a size limit and reject stale revisions. Only ciphertext and envelope metadata enter the vault table. The client handles encryption, search, rotation and note transfer. |
| Browser sessions | Login uses a browser-derived password value, a salted verifier and database-backed throttling. Session tokens are random, stored as hashes and expire within 14 days. Idle sign-out is optional per session, subject to the administrator’s maximum idle period if configured. Restoring a hidden tab requires an identity check. HTTPS cookies use `Secure`, `HttpOnly` and `SameSite=Lax`. The owner can sign out the current owner session, all other owner sessions or all owner sessions. |
| [Two-step verification](account.md) | Owners and members can enroll separate TOTP authenticators. Setup binds the pending secret to the current session for ten minutes. The browser generates the QR code locally. The server encrypts enrolled secrets, checks fresh six-digit codes and rejects reused time steps. Enabling or disabling verification ends the other sessions for that identity. |
| Owner recovery | Enabling verification replaces the recovery code. Each code works once for up to 180 days. Recovery clears the owner factor, owner and member sessions, pending invitations, agent grants, member column views and MCP import approvals. Members keep their accounts and authenticators. Ordinary owner password changes invalidate the owner sessions and recovery code while preserving the authenticator and agent tokens. |
| Invitations | The owner issues a single-use code for one workspace, email and role. Codes expire after 24 hours. Reissuing a pending invitation replaces the code. Acceptance authenticates an existing account or assigns a new identity. Atlas sends no email or mailbox challenge. The owner must verify the recipient and deliver the code privately. |
| Member access | The server checks active membership and restricts collaborator operations. Roles are viewer, commenter and editor. Changing access signs that member out. Removal clears team memberships and direct page grants in that workspace. Removing the last membership retires login credentials, including the authenticator. |
| [SQLite backups](backup.md) | The installation key authenticates a manifest that includes the snapshot checksum. Restore checks file integrity and access metadata and requires a fresh directory. Active encrypted factors and memberships remain. Sessions, pending enrollment, invitations, recovery codes, agent grants and import credentials are excluded. Content is readable. Use encrypted storage. |
| Browser requests | The client explicitly sends only the origin as the referrer on same-origin POSTs, with redirects blocked. Other requests keep the document’s no-referrer default. Atlas checks the configured origin and requires a matching origin for session writes. Generic build scripts and styles permit private reuse after a fresh session check and content validation. Workspace content, HTML and account responses use `no-store`. Headers restrict framing, content sniffing, camera, microphone, location and payments. HSTS applies on HTTPS. |
| Agent permissions | Both MCP endpoints and REST require an explicit bearer credential. A browser session gives no fallback access. The default lifetime is seven days. Page tokens are read-only. Database editor tokens allow only record creation and updates on one database. A workspace editor has a wider write scope. Credential issuance and import approval recheck the owner session inside the database write. |
| Agent reads and writes | Read-only discovery omits write tools. Direct record lookup, search and lists exclude deleted and archived rows. Atlas rechecks grants and workspace revisions after reading a snapshot and verifies editor privileges again when saving. |
| Request limits | JSON and agent handlers count streamed bytes even without `Content-Length`. Login, normal agent requests and migration batches have separate limits. |
| Existing installations | The optional `legacy-v18` profile verifies the active owner, membership and snapshot metadata before opening an existing installation. Legacy media requires the owner session. Only files with a WebP signature display inline. |

## Release-specific controls

The [member column view](column-member-access.md) requires an individual browser session and a current membership. Each read rechecks the owner, member, grant, expiration and workspace revisions after loading the snapshot. The view returns only the database title, grant identifier, expiry, selected field labels and IDs, projected cells and a pagination flag. Account recovery revokes the grants. Ordinary page and team permissions still apply separately.

[Encrypted comments](sealed-comments.md) use a fresh client-side key per message. Anyone with both the key and the ciphertext can read a copy. The server still sees discussion metadata. This does not protect standard page content, a compromised browser or a malicious client build.

The first limited write grant adds a nullable `writeFields` column to `grants`. The first restricted read grant ensures both `readFields` and `writeFields` exist. Only the installation owner can issue these tokens. Separate stored roles prevent a 0.9 server from treating a column-restricted credential as an ordinary database credential after rollback. Grant creation checks the current owner session and workspace version. Reads check both policy values again after loading the workspace. Writes require a subset of readable IDs and check both policies at the snapshot switch. Revocation removes the policy with its grant.

Column restrictions are opt-in for database tokens and OAuth database approvals. Full database reads remain the default. A restricted read excludes unselected cells, record bodies, attachments, formulas, aliases, views and templates. The database title, identifiers, schema for approved fields, counts and revision remain available. OAuth approvals and human roles have separate permissions. Granting access to a field exposes its contents across active records. Review field IDs after imports and schema changes.


Optional [OAuth for MCP](oauth.md) accepts provider-signed JWT access tokens only on the canonical HTTPS resource. The server verifies the token locally with pinned public keys and requires an active, owner-approved, single-target reader grant matching the issuer, resource, client and subject. A fresh grant requires a token issued in a later second. The first approval adds two nullable fields and a partial index to the grant table. Removing the configuration disables token acceptance. Explicit revocation removes the local approval.

The provider remains responsible for external authentication, client registration, consent and token issuance. A provider-side revocation may take until token expiry to affect a locally verified token. Revoke in Atlas for immediate denial of future calls. The deployment operator must rotate pinned public keys. Test results use synthetic issuers.

Each database editor has a separate stored role and a required database ID. The server checks the target and its ancestors on each document operation. It verifies grant identity, role, scope, expiration, workspace revision and access revision when publishing a change. Older grants keep their previous behavior.

Agent activity consists of one timestamp per grant. The activity field contains no history of prompts, pages or responses. Revocation deletes the grant. Expired entries disappear from the list immediately and timestamp cleanup runs opportunistically during later activity or listing. Protect database copies separately.

The owner can attest to a backup verification and a restore drill. This feature records dates only. An [offline draft](vault.md#recover-an-unsaved-page) is an explicitly downloaded encrypted note. Standard pages remain readable to the host. The draft export keeps its key and plaintext out of persistent browser storage.

The browser includes a per-session document precondition on authenticated UI requests. A document from an earlier login cannot use that precondition with a replacement session. Broadcast notifications contain no account identifier and only trigger a server check. Older tabs and API callers that omit this extra header retain the standard cookie and origin checks. Reload all tabs after upgrading.

Workspace loads, history previews, inbox results and ordinary workspace attachment downloads recheck the session, membership, role and workspace revisions after reading stored content. Saves, restores, new restricted pages and uploads check them in the database statement that publishes the change. A conflict can require a refresh. These checks do not recall previously delivered content or cover the separate legacy media adapter. [Regression tests](../worker/startup-guard.test.mjs) change access during storage operations on a disposable database.

Masked invitation and recovery inputs stay empty until the user chooses to reveal them. They hide again after 30 seconds, on tab switch or when using the copy button. The browser still holds the code in memory while the panel is open.

New connection templates contain placeholders. The token stays in browser memory until the creation panel closes. Manual reveal is temporary. Clipboard history and browser extensions remain under device control. The agent check uses its own bearer grant without the browser cookie. Group revocation matches the confirmed hashes, workspace and grant type, and rechecks the owner session at deletion time. New connections made in another tab are unaffected.

The HTTP and stdio transport tests cover metadata, header matching, limited tool catalogs, notifications and bounded transport sizes. The local adapter uses one configured origin and rejects redirects. See [agent setup](agents.md) for limits and support.

## Import approval and retention

Archive selection and preview run in the browser. The import sends selected pages and referenced attachments to Atlas. An MCP host uses a separate 24-hour credential limited to one import. Atlas receives the items from that host without requesting its source credentials.

The server requires the signed-in owner to approve the exact MCP preview through `importApprove`. Its receipt covers the destination, revision, content and access rules. Staging new content or rotating the credential invalidates approval. A commit creates a new owner workspace with private imported teamspaces. Existing workspaces remain separate.

**Revoke** stops a credential. **Discard** removes an unfinished job, its staged records and associated staged files. Expiry alone leaves staged data available for resumption. Discard cannot delete a completed workspace. Attachment hashes are checked during upload. Later verification compares the snapshot, access rules and attachment count. Open representative files before retiring the source.

## Evidence and reproduction

From a clean checkout, use Node.js 24.15 or a newer 24.x release. The checks use disposable fixtures. Installation and the advisory check need registry access.

```sh
npm ci
npm audit --audit-level=high
npm run check
node_modules/.bin/playwright-core install chromium webkit --only-shell
npm run test:browser
ATLAS_TEST_BROWSER=webkit npm run test:browser
```

Use `ATLAS_CHROMIUM` or `ATLAS_WEBKIT` to select an existing compatible executable for the corresponding engine. Review the following checks before each release.

- [Vault cryptography](../worker/vault-crypto.test.mjs), [access controls](../cloudflare/vault.test.mjs) and [two-device browser checks](../scripts/vault-browser.mjs) cover wrong credentials, authenticated metadata, file handling, account isolation, phrase rotation and conflict recovery.
- [Idle timeouts](../cloudflare/session.test.mjs) cover session migration and expiration. [Browser privacy](../worker/screen-privacy.test.mjs), [image controls](../worker/image-privacy.test.mjs) and [agent responses](../worker/agent-privacy.test.mjs) cover the outbound data changes.
- [Account controls](../cloudflare/security.test.mjs) cover an expired code, parallel attempts, session revocation, transaction rollback and compatibility with older installations.
- [Member tests](../cloudflare/members.test.mjs) cover workspace boundaries, invitation replacement, simultaneous claims, role changes, revocation and re-invitation with a fresh identity.
- [Owner authenticator tests](../cloudflare/totp.test.mjs) and [member authenticator tests](../cloudflare/member-factor.test.mjs) cover enrollment, verification and replay protection.
- [Database grant checks](../scripts/agent-database-scope.test.mjs) cover scope, access changes, stale writes and revocation. [Activity tests](../worker/agent-activity.test.mjs) cover timestamp updates and removal.
- [Recovery panel checks](../scripts/recovery-status.test.mjs) cover owner isolation and concurrent updates. The [restore drill](../scripts/restore-drill.test.mjs) checks a recovered document, attachment, permissions and invalidation of old credentials on a disposable installation.
- [Backup tests](../scripts/backup.test.mjs) cover damaged data, wrong keys, private file handling, credential removal and restoration to a fresh directory.
- [Browser checks](../scripts/browser-smoke.mjs) use a disposable workspace in Chromium and WebKit, including a dark mobile viewport, a selective Notion ZIP import, a second session, authenticator enrollment, a downloaded recovery code and a password change.
- [Session checks](../scripts/session-browser.mjs) observe the origin and response status at a local server during touch sign-in, loading, saving and reloading. A separate simulated denial checks that retry keeps the link and requires a user action.
- [Worker smoke tests](../scripts/smoke.mjs) exercise Miniflare with local D1, activation, isolation, uploads, agent permissions and an offline restore.
- [Import tests](../scripts/mcp-import-smoke.mjs) cover missing approval, stale receipts, revocation, discard and repeat commits.
- [Node and SQLite tests](../scripts/sqlite.test.mjs) exercise the local HTTP server, transaction rollback and persistence.
- [Vercel adapter tests](../scripts/libsql-smoke.mjs) use a local libSQL file. [Legacy compatibility tests](../scripts/legacy-smoke.mjs) simulate an activated installation and verify that the original snapshot, membership and media mapping survive.
- [Release checks](../scripts/release-check.mjs) inspect source paths, common credential patterns, dependency origins and documentation links. Manual review of the public archive remains necessary.

Review the dependency audit against current advisories each time you build. Package scans cover known advisories and cannot establish application security.

## Remaining operator actions

1. **Protect account access.** Enable two-step verification for the owner and each member. Enrollment is optional per account. Keep the owner recovery code, installation key, authenticator backups and encrypted database backups separate. There is no email reset. Verify a member’s identity privately before replacing a lost account.
2. **Limit data leaving the installation.** Review [privacy controls](privacy.md) and [external data flows](architecture.md) before enabling assistants or remote images. Avoid logging authorization headers, request bodies, upload name headers and legacy query strings containing filenames.
3. **Validate the target environment.** Confirm HTTPS, proxy configuration, private storage, token revocation and restoration with a disposable installation before onboarding real data.

The review covers source and local integration checks. It provides no live penetration test, independent security audit, certification or hosted deployment assurance.

## Reference checklist

The review used the OWASP guidance on [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [account recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) and [authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) as reference points. The checks above cover part of that guidance. They do not establish full OWASP compliance.
