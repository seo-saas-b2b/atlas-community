# Changelog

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
