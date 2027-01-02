# Connect an agent

[README](../README.md) · [Data flows](architecture.md) · [Release checks](production-review.md)

## Give an assistant one document

1. Open a sample page as the installation owner. Go to **Settings → Agents & apps → Connect**.
2. Name the client and project. Leave **One page or database** selected. Confirm the page name and identifier. If the picker has many pages, type part of a name to narrow the list.
3. Choose 1, 7, 30 or 90 days. The default is seven days. Select **Create read token**.
4. Choose **Test read access**. Atlas checks discovery, allowed tools and a read of up to two page summaries. A single-page token must return just that page. The panel shows counts and scope without displaying page names. This check stays on the installation.
5. Copy the token once into the client’s secret store. Use the raw token when a client supplies the Bearer prefix. **Reveal token** temporarily shows the complete header value. A revealed value is hidden after 30 seconds or on backgrounding. Returning to the previous panel discards the token. Clear any clipboard history if appropriate.
6. In **Client setup**, choose the client and copy the template. The template contains no credential. Merge it with the existing client configuration. Keep each project’s token separate.
7. Test a read in the agent using fictional data. Open **Access** to review scopes in expiration order. Revoking a grant ends future requests through both MCP and REST. Batch revocation affects only the listed tokens in this workspace, even if a different tab creates another token before confirmation.

| Scope | Effective access |
| --- | --- |
| Page | Read the selected page, excluding parent pages and child pages |
| Database | Read the selected database, its schema and visible records |
| Database with selected columns | Read selected cells and their schema. Edit only an optional subset. Record IDs, database name, counts and version remain visible. |
| Database editor | Read the database and edit records with `update_row`. Creating a record with `add_row` requires permission to write its title. No schema edits, page edits or access to subpages. |
| Workspace reader | Read eligible workspace content, subject to access restrictions |
| Workspace editor | Six additional operations can change eligible pages, records and properties. This requires explicit confirmation. |

A token has no implicit team membership. By default a database grant includes all eligible columns. Restrict columns when creating the token or use a separate restricted database. Agent grants exclude the personal vault. Credentials cannot recall copies already saved by a client.

## Limit what an agent can read

1. Select one database in **Agents & apps → Connect**. Enable **Restrict readable fields** and select at least one canonical field. For an imported alias, select its primary field. The alias is omitted from restricted reads. Formula outputs cannot be selected.
2. Choose **Create read token** or enable **Restrict writable fields** and pick a nonempty subset of the readable fields for an editor. Excluding the title from writes prevents record creation.
3. Review the field IDs before confirming. Use **Test read access** to compare the grant with the IDs returned by `get_schema`. Replace existing credentials one client at a time and revoke the old ones after checking the replacement.

A limited token can still identify the database, record IDs, visible row count, schema of approved fields and workspace version. It can read the selected values across all active rows, including any personal data contained within them. Search checks the database name and approved cells only. Record bodies, attachments, styling, aliases, calculated fields, templates and saved views are excluded. Specifying a `viewId` fails. Use a separate database for row-level separation.

The same policy applies to REST, `/mcp` and `/v1/mcp`. Clients should obtain `readFields` and, for editors, `writeFields` from `get_schema`. A restricted response can omit the title and text of a row. An [OAuth approval](oauth.md) can limit database reads to specific columns. Workspace credentials and [member views](column-member-access.md) have independent scopes. Review or revoke them separately.

## Delegate record updates

Select **One page or database**, pick a database and choose **Create edit token**. Confirm the database name, ID suffix and duration. An ordinary page offers only the read option. Existing read tokens keep their original rights. Issue a separate token and revoke the old one after testing.

Read the schema first. Include the latest `ifVersion` on each write. On a conflict, read the updated record and check the intended changes before retrying. By default, the edit scope includes all writable record fields. A filtered view does not restrict the agent to the rows currently on screen.

To limit edits, enable **Restrict writable fields** before creating the token. Select the permitted fields and check their IDs in the confirmation. Without a read restriction the token still reads all eligible rows and columns. For example, a **Status** grant can read a task and update its status, while a request that also changes the title fails in full. An agent permitted to create a record can set only approved fields. Atlas initializes its ID and standard defaults.

For a restricted grant, `get_schema` returns the canonical field IDs in `writeFields`. Use these exact IDs in `row`. A linked import alias mirrors its primary value. Formulas stay read-only. The server validates the policy against the current schema at each write. After a property is removed or changes type, review the grant and replace it as needed. Changing a view does not change rights. The in-app check reads back the schema for a restricted grant and compares field IDs without editing a record.

**Access** sorts connections by expiration. A reminder appears during the last 72 hours. Last use records a successful REST or MCP tool call, including the in-app read check. Discovery and failed calls do not count. Atlas keeps one approximate timestamp, refreshed at most every 15 minutes. A missing timestamp means no use has been recorded since this feature became available. If tracking is unavailable, the grant can still be revoked.

## MCP clients

Use `https://YOUR-HOST/v1/mcp`. The dashboard already fills in your installation’s origin. Use HTTPS for all remote installations. Local development on loopback also accepts HTTP.

| Client | Setup |
| --- | --- |
| [Codex](https://developers.openai.com/codex/mcp/) | Merge the TOML block into `config.toml`. Supply `ATLAS_TOKEN` to the process launching Codex. |
| [VS Code](https://code.visualstudio.com/docs/agents/reference/mcp-configuration) | Merge the `inputs` and `servers` entries in `mcp.json`. Enter the raw token at the password prompt. |
| Other HTTP clients | Use the HTTP template only if the client supports bearer headers. Adapt the placeholder to the client’s secret syntax. |
| Local stdio clients | Launch `node` with the absolute path to [scripts/mcp-stdio.mjs](../scripts/mcp-stdio.mjs) as the sole argument. Pass `ATLAS_URL` and `ATLAS_TOKEN` through the local process environment. Use the origin only, without `/v1/mcp` or a trailing slash. |
| OAuth clients | [Configure an external authorization server](oauth.md) and approve a client and subject for one page or database. Read-only on the canonical HTTPS MCP endpoint. |

The stdio adapter runs on Node.js 24 without extra packages. It forwards calls to one configured Atlas origin, refuses redirects, caps replies at 4 MiB and allows eight simultaneous calls. Each call times out after 15 seconds. Use smaller pages of results if a reply is too large. Cancelling or timing out does not undo a write. Read the current version before retrying. Never put tokens on the command line or in project files.

### Check the connection without reading any content

Use a disposable reader in a Bash terminal and keep the two scripts together in `scripts/`. The hidden prompt keeps the raw value out of your shell history.

```bash
export ATLAS_URL=http://127.0.0.1:8787
read -rs -p "Atlas token: " ATLAS_TOKEN
echo
export ATLAS_TOKEN
node scripts/read-pages.mjs --check
```

The check calls `server/discover`, `ping` and `tools/list`. Expect six read tools and zero write tools for a reader, six read tools and one or two write tools for a database editor, six of each for a workspace editor, or two of each for a dedicated [Notion import](notion.md) token. Discovery confirms transport and tool scope. It cannot confirm whether a selected page is still readable. To verify actual access, `node scripts/read-pages.mjs` lists up to ten visible titles and IDs. Keep this output private.

### Transport

Atlas supports [Streamable HTTP](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) POST with JSON replies and [stdio](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/stdio) through the adapter. Use a client that supports the 2026-07-28 protocol, or the 2025-11-25, 2025-06-18 or 2025-03-26 handshake. Preserve `Authorization`, `MCP-Protocol-Version`, `Mcp-Method` and `Mcp-Name` on the reverse proxy. Keep them out of analytics and log redaction exceptions. The server validates the modern routing headers against the JSON-RPC message. There is no separate SSE subscription, prompts catalog or resources server. GET to the MCP endpoint returns 405 by design.

If a client fails, check the exact HTTPS origin first. HTTP 401 usually calls for a new grant. A page may also become unavailable after a permissions change. For HTTP 400 check that the proxy preserves mirrored protocol headers. An MCP tool error can be carried in a successful HTTP response. Check both JSON-RPC errors and `result.isError`.

## REST

Read the same projection using the same token. Keep the token out of command history. The example sends the authorization header through standard input to curl.

```bash
printf 'Authorization: Bearer %s\n' "$ATLAS_TOKEN" |
  curl -fsS -H @- -H 'Content-Type: application/json' \
    --data '{"limit":10}' "$ATLAS_URL/v1/list_pages"
unset ATLAS_TOKEN
```


Open `/openapi.json` on your instance for request schemas. The two transports share the same operation names.

| Usage | Operations |
| --- | --- |
| Discover | `search`, `list_pages`, `fetch` |
| Inspect | `get_page`, `get_schema`, `list_rows` |
| Change pages | `create_page`, `update_page` |
| Change records | `add_row`, `update_row` |
| Change fields | `create_property`, `update_property` |

Read the current schema and use field IDs. Set `compact: true` for lighter row lists. For writes, pass the current `ifVersion`. On a conflict, read again and reconcile before retrying. An update supplying `text` replaces the body with plain text. Omit it for a rename. Omit `notes` to preserve a rich record body.
