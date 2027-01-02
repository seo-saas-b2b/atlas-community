# How Atlas works

[README](../README.md) · [Deployment](deploy.md) · [Agent contract](agents.md)

## A page from edit to read

1. `cloudflare/main.mjs` checks the canonical origin and the owner or member session before returning the application UI. Branding, the login page, API specification and release information have no workspace content.
2. `worker/ui/` contains plain JavaScript and CSS. `cloudflare/frontend.mjs` lists the modules in dependency order. The build compresses the assets into the Worker. No separate frontend deployment is needed.
3. `worker/atlas.mjs` validates the request and its scope. It stages a new snapshot, checks workspace and access versions, then updates the current reference. A stale save fails with a conflict. The editor supports selective reconciliation of concurrent changes.
4. `cloudflare/d1-bucket.mjs` stores snapshots, history and media in chunks in D1. The workspace is a document tree. Database records live inside that tree. There is no separate SQL table per user database.
5. `worker/agents.mjs` maps REST and MCP requests to shared operations. The permission projection happens before data reaches an agent. The browser and external agents have separate authentication paths.

## Identities and workspace permissions

The installation owner creates a time-limited invitation for one address, one workspace and one role. Atlas returns a code to the owner for private delivery. It stores a hash and never sends an email. A new collaborator receives a fresh identity. Matching an imported name or email cannot claim its permissions. An existing account must authenticate to accept another workspace.

The server resolves the browser cookie against separate owner and member session tables. The member route checks for active membership. Atlas calculates page access from the workspace role, inherited permissions, restrictions, teamspace membership and direct grants. It filters the document tree before returning it. Owners alone can create agent credentials and approve imports. An agent token has its own scope and lifetime.

An owner or member can enroll an authenticator app. The browser renders the setup QR code locally. The server stores each active secret encrypted under a key derived from the installation key. The login transaction checks the accepted time step to reject repeated use. Changing a member role or removing a membership ends that member’s sessions. Removing their final membership retires their credentials. See [account setup and recovery](account.md).

## Boundaries and limitations

The initial install binds one owner to a dedicated database. The [Cloudflare Worker](deploy.md) uses D1. The [Node service](self-host.md) uses local SQLite. The optional [Vercel function](vercel.md) uses Turso libSQL over HTTPS. Both alternate adapters run batches as transactions. The same application bundle serves all three. The setup transaction stores a fingerprint of the installation key. A mismatched key stops the app. A new activation code cannot replace an existing password.

The core limits workspace snapshots to 12,000,000 bytes and individual attachments to 25,000,000 bytes. Function platforms can impose smaller limits. Some request and storage limits also depend on the Cloudflare plan. Large trees require more memory and longer reads. Measure representative datasets before using a large workspace. History retains up to 30 workspace revisions, subject to a size budget. Keep separate database backups.

There is no background synchronization with other workspaces or document providers. The import parsers handle supported markup. Check imported pages, permissions and files against the source before retiring it.

## External data flows

| Feature | What leaves the installation |
| --- | --- |
| Account setup | The browser exchanges credentials with the Atlas host over the configured connection. The owner chooses how to deliver invitation codes. Authenticator setup stays between Atlas and the user’s chosen authenticator. |
| Personal vault | Atlas receives an authenticated ciphertext envelope per account. The dedicated editor handles decryption and search in the browser. |
| Ordinary page editing | The browser exchanges content with the selected application and database hosts. |
| Notion ZIP | The browser previews the archive locally. The selected pages and referenced attachments go to the server once the import starts. |
| Notion MCP | The user’s MCP client connects to both services. The agent sends selected items to an isolated staging job. The owner approves the exact preview in Atlas. |
| Remote image or cover | Blocked until the viewer allows external images for the current browser session. Remote previews and Unsplash thumbnails can contact the image host. Upload local images to avoid third-party image requests. |
| Unsplash search | When configured and allowed for this session, the Worker sends the query to Unsplash. Photo attribution and usage terms still apply. |
| Calm with Gemini | After review, the Worker sends the prompt, edited excerpt and response language to Google. See [privacy controls](privacy.md) to disable built-in providers. |
| [OAuth for MCP](oauth.md) | The client signs in at the configured issuer. The issuer sees the resource and client. Atlas checks the signed access token locally. The issuer URL appears in public discovery metadata. |
| MCP or REST | The operator’s chosen client receives the permitted results. Its own retention and model policies apply. |

The installation key protects saved provider keys and authenticator secrets. Only the [personal vault](vault.md) and its encrypted transfers use end-to-end encryption. The database operator can read ordinary workspace content and its backups. Operators with database access must be trusted. The app does not require Gemini, Unsplash or an external agent for ordinary editing.

## Source guide

| Area | Entry points |
| --- | --- |
| First run and sessions | `cloudflare/bootstrap.mjs`, `cloudflare/auth.mjs`, `cloudflare/members.mjs` |
| Two-step verification | `cloudflare/totp.mjs`, `cloudflare/member-factor.mjs`, `worker/ui/security.js`, `worker/ui/members.js` |
| Editor and checklists | `worker/ui/editor.js`, `worker/ui/inline-marks.js` |
| Database and records | `worker/ui/db.js`, `worker/ui/record.js` |
| API contract | `worker/agent_contract.mjs`, `worker/agent_fields.mjs` |
| Import | `worker/ui/notion-archive.js`, `worker/migration.mjs`, `worker/notion-mcp.mjs` |
| Alternate hosting | `scripts/serve.mjs`, `scripts/sqlite.mjs`, `scripts/libsql.mjs`, `scripts/vercel-entry.mjs` |
| Permissions and history | `worker/access.mjs`, `worker/collaboration.mjs`, `worker/history.mjs` |
| Release tests | `scripts/smoke.mjs`, `scripts/release-check.mjs` |
