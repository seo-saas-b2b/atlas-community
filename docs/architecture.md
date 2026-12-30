# How Atlas works

[README](../README.md) · [Deployment](deploy.md) · [Agent contract](agents.md)

## A page from edit to read

1. `cloudflare/main.mjs` checks the canonical origin and the owner session before returning the application UI. Branding, the login page, API specification and release information have no workspace content.
2. `worker/ui/` contains plain JavaScript and CSS. `cloudflare/frontend.mjs` lists the modules in dependency order. The build compresses the assets into the Worker. No separate frontend deployment is needed.
3. `worker/atlas.mjs` validates the request and its scope. It stages a new snapshot, checks workspace and access versions, then updates the current reference. A stale save fails with a conflict. The editor supports selective reconciliation of concurrent changes.
4. `cloudflare/d1-bucket.mjs` stores snapshots, history and media in chunks in D1. The workspace is a document tree. Database records live inside that tree. There is no separate SQL table per user database.
5. `worker/agents.mjs` maps REST and MCP requests to shared operations. The permission projection happens before data reaches an agent. The browser and external agents have separate authentication paths.

## Boundaries and limitations

The initial install binds one owner to a dedicated database. The default Worker uses Cloudflare D1. The Node service uses local SQLite, and the optional Vercel function uses libSQL over HTTPS. Both adapters run batches as transactions. The same application bundle serves all three. The setup transaction stores a fingerprint of the installation key. A mismatched key stops the app. A new activation code cannot replace an existing password.

The core limits workspace snapshots to 12,000,000 bytes and individual attachments to 25,000,000 bytes. Function platforms can impose smaller limits. Some request and storage limits also depend on the Cloudflare plan. Large trees require more memory and longer reads. Measure representative datasets before using a large workspace. History is bounded to at most 30 retained workspace revisions and can retain fewer under its size budget. It is not a backup.

There is no background synchronization with other workspaces or document providers. The bundled import parsers handle supported markup. They are not a full-fidelity migration service.

## External data flows

| Feature | What leaves the installation |
| --- | --- |
| Ordinary page editing | The browser exchanges content with the selected application and database hosts. |
| Notion ZIP | The browser previews the archive locally. The selected pages and referenced attachments go to the server once the import starts. |
| Notion MCP | The user’s MCP client connects to both services. The agent sends selected items to an isolated staging job. The owner approves the exact preview in Atlas. |
| Remote image or cover | The viewer’s browser requests the selected URL. Remote previews and Unsplash thumbnails can contact the image host. Upload local images to avoid third-party image requests. |
| Unsplash search | When configured, the Worker sends the query to Unsplash. Photo attribution and usage terms still apply. |
| Calm with Gemini | On an assistant request, the Worker sends the prompt, selected reference content and response language to Google. Check what is in the document before using it. |
| MCP or REST | The operator’s chosen client receives the permitted results. Its own retention and model policies apply. |

The installation key protects saved provider keys. Workspace contents and backups are not end-to-end encrypted. Operators with database access must be trusted. The app does not require Gemini, Unsplash or an external agent for ordinary editing.

## Source guide

| Area | Entry points |
| --- | --- |
| First run and sessions | `cloudflare/bootstrap.mjs`, `cloudflare/auth.mjs` |
| Editor and checklists | `worker/ui/editor.js`, `worker/ui/inline-marks.js` |
| Database and records | `worker/ui/db.js`, `worker/ui/record.js` |
| API contract | `worker/agent_contract.mjs`, `worker/agent_fields.mjs` |
| Import | `worker/ui/notion-archive.js`, `worker/migration.mjs`, `worker/notion-mcp.mjs` |
| Alternate hosting | `scripts/serve.mjs`, `scripts/sqlite.mjs`, `scripts/libsql.mjs`, `scripts/vercel-entry.mjs` |
| Permissions and history | `worker/access.mjs`, `worker/history.mjs` |
| Release tests | `scripts/smoke.mjs`, `scripts/release-check.mjs` |
