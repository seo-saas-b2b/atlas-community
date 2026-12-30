# Changelog

## 0.1.0

First self-hosted Community release, prepared from the Atlas V18 editor.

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
