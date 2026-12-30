# Atlas Community 0.2.0 security review

**Release engineering self-review · 29 December 2026**

**Recommendation** — Start with a private, single-owner installation and synthetic data. Before adding confidential records, verify the hosting controls and restore procedure on your chosen platform. For disclosure and support, see [Security](../SECURITY.md).

## Trust model

One owner controls every workspace in an installation. Teamspaces organize content and restrict agent access. Public links, invitations and external member sign-in are disabled. Use separate deployments, databases and secrets for independent owners.

The review considered unauthorized web requests, overbroad agent permissions, stale writes, accidental disclosure through imports and loss of access after a restore. It assumes the owner controls their browser, the hosting account, the database and any reverse proxy. Administrators with database access can read workspace content. The installation key protects saved provider credentials. Documents, attachments and backups have no end-to-end encryption.

## Controls and changes verified in source

| Area | Behavior in 0.2.0 |
| --- | --- |
| First use | Standard setup requires an empty database, binds it to a key fingerprint and consumes a one-time activation code. Repeating setup cannot reset the owner. |
| Owner sessions | Login uses a browser-derived password value, a salted verifier and database-backed throttling. Session tokens are random, stored as hashes and expire after 14 days. HTTPS cookies use `Secure`, `HttpOnly` and `SameSite=Lax`. The owner can sign out a single current session, every other session or all sessions. |
| [Owner recovery](account.md) | Creating a code requires the current password and an active session. Atlas stores a hash and expiry. Recovery consumes the code and invalidates browser sessions, agent credentials and MCP import approvals in one transaction. Ordinary password changes invalidate sessions and the recovery code while preserving agent tokens. |
| [SQLite backups](backup.md) | A separate installation key authenticates a manifest that includes the snapshot checksum. Restore checks file integrity and access metadata and requires a fresh directory. Backups contain readable content. Use encrypted storage. |
| Browser requests | Atlas checks the configured origin and requires a matching origin for session writes. Private responses use `no-store`. Headers restrict framing, content sniffing, camera, microphone, location and payments. HSTS applies on HTTPS. |
| Agent permissions | Both MCP endpoints and REST require an explicit bearer credential. A browser session gives no fallback access. The default lifetime fell from 90 to 7 days. Page tokens are read-only. Only a workspace editor token can write. Credential issuance and import approval recheck the owner session inside the database write. |
| Agent reads and writes | Read-only discovery omits write tools. Direct record lookup, search and lists exclude deleted and archived rows. Atlas rechecks grants and workspace revisions after reading a snapshot and verifies editor privileges again when saving. |
| Request limits | JSON and agent handlers count streamed bytes even without `Content-Length`. Login, normal agent requests and migration batches have separate limits. |
| Existing installations | The optional `legacy-v18` profile verifies the active owner, membership and snapshot metadata before opening an existing installation. Legacy media requires the owner session. Only files with a WebP signature display inline. |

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
node_modules/.bin/playwright-core install chromium --only-shell
npm run test:browser
```

The release run passed 303 automated tests and separate integration and browser checks. Set `ATLAS_CHROMIUM` to use an existing local executable instead of downloading Chromium. The checks include the following.

- [Account controls](../cloudflare/security.test.mjs) cover an expired code, parallel attempts, session revocation, transaction rollback and compatibility with older installations.
- [Backup tests](../scripts/backup.test.mjs) cover damaged data, wrong keys, private file handling, credential removal and restoration to a fresh directory.
- [Browser checks](../scripts/browser-smoke.mjs) use a disposable workspace in Chromium, including a dark mobile viewport, a selective Notion ZIP import, a second session, a downloaded recovery code and a password change.
- [Worker smoke tests](../scripts/smoke.mjs) exercise Miniflare with local D1, activation, isolation, uploads, agent permissions and an offline restore.
- [Import tests](../scripts/mcp-import-smoke.mjs) cover missing approval, stale receipts, revocation, discard and repeat commits.
- [Node and SQLite tests](../scripts/sqlite.test.mjs) exercise the local HTTP server, transaction rollback and persistence.
- [Vercel adapter tests](../scripts/libsql-smoke.mjs) use a local libSQL file. [Legacy compatibility tests](../scripts/legacy-smoke.mjs) simulate an activated installation and verify that the original snapshot, membership and media mapping survive.
- [Release checks](../scripts/release-check.mjs) inspect source paths, common credential patterns, dependency origins and documentation links. Manual review of the public archive remains necessary.

The initial npm report listed two high-severity entries associated with one advisory, [GHSA-wp8c-jm64-5g84](https://github.com/advisories/GHSA-wp8c-jm64-5g84), in the test dependency tree. Upgrading jsdom from 26.1.0 to 31.3.0 brought in parse5 8.1.1. The repeat audit reported zero findings on the review date. Advisory data changes over time.

## Remaining operator actions

1. **Protect owner access.** Set up a recovery code. Atlas has no built-in MFA or email reset. Use a unique password, enable MFA on hosting accounts and keep the installation key apart from encrypted backups. Recheck revoked sessions and grants after a restore.
2. **Limit data leaving the installation.** Review [external data flows](architecture.md) before enabling assistants or remote images. Avoid logging authorization headers, request bodies and upload query strings containing filenames.
3. **Validate the target environment.** Confirm HTTPS, proxy configuration, private storage, token revocation and restoration with a disposable installation before onboarding real data.

The review excluded live penetration testing, production systems, live Vercel and Turso connections, and Docker Engine execution. No independent audit or certification was performed.

## Reference checklist

The review used the OWASP guidance on [session management](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html), [account recovery](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html) and [authorization](https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html) as reference points. The checks above cover part of that guidance. They do not establish full OWASP compliance.
