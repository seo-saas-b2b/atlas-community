# Changelog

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
