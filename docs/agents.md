# Let an agent read one project

[README](../README.md) · [Data flows](architecture.md)

Create a sample database and one record. From the account menu, open **Settings → Agents & apps**. Create a connection for that database, choose **Read**, select seven days and copy the token once. Use **Verify read access** to inspect the scope. Treat any copy of a token as a credential.

## Choose a scope

| Scope | Effective access |
| --- | --- |
| Page | Read the selected page, excluding parent pages and child pages |
| Database | Read the selected database, its schema and visible records |
| Workspace reader | Read the workspace projection available to an agent, subject to access restrictions |
| Workspace editor | Write eligible pages and records. Choose only for a trusted integration. |

Durations are 1, 7, 30 and 90 days. The browser defaults to 7 days. A token has no implicit team membership. Use one token per integration. A scope limits access to a page, not individual columns. Put sensitive fields in a separate restricted database.

## MCP over HTTP

Point an HTTP MCP client that supports bearer headers at `https://YOUR-WORKER.YOUR-SUBDOMAIN.workers.dev/v1/mcp`. Supply `Authorization: Bearer <token>` through its secret store. Atlas responds with JSON and supports tools over POST. Clients requiring OAuth discovery, a separate SSE server or stdio need an adapter.

Run the included [Node example](../scripts/read-pages.mjs) against a local installation. In Bash, enter the token at the hidden prompt. For production, change only `ATLAS_URL` to the exact HTTPS origin.

```bash
export ATLAS_URL=http://127.0.0.1:8787
read -rs -p "Atlas token: " ATLAS_TOKEN
echo
export ATLAS_TOKEN
node scripts/read-pages.mjs
```

The script checks tool discovery and lists up to ten visible pages through MCP. With the database token above, you should see just that database. Titles may be confidential. Do not copy output into public issues.

For a migration, use the [dedicated import connection](notion.md). Its four tools have a separate credential and cannot be called using an ordinary workspace grant.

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

In **Active connections**, revoke the test token and repeat the example. It should fail with HTTP 401. A valid read token cannot write. An out-of-scope page is unavailable even when its ID is known.
