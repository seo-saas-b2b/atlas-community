# Privacy controls

## For team members

- Use the [encrypted vault](vault.md) for personal notes and small files. Keep the passphrase safe. Creating a vault leaves existing pages, files and history unchanged.

- Atlas starts each sign-in with external images blocked. Use **Settings → External images** to allow remote HTTPS images and Unsplash in the current browser session. An image host can receive your IP address and the requested URL. Upload trusted images directly to keep requests on the Atlas host. Switching the preference off cannot recall a request already sent.
- Before sending a request in Calm, review the prompt and the text going to Google Gemini. Edit either field, clear the reference text or mask detected email addresses. Review the result manually. The mask can miss addresses and does not remove names, phone numbers, secrets or other identifying details. Cancel to send nothing. For database autofill, edit the row excerpt before choosing **Generate**.
- Atlas covers a hidden workspace, conceals its tab title and masks revealed recovery and invitation codes. When you return, Atlas checks the session before revealing the editor. If the network is down, reconnect and retry. This visual precaution cannot prevent screenshots, protect an unlocked device or erase browser history. Sign out on shared devices.
- Save edits in every tab before signing out or changing accounts. Within the same browser, supported tabs notify each other to recheck the session. A tab with an earlier session cannot submit edits using the new session. Unsaved edits in older tabs may be lost. Other devices and suspended tabs may continue to show previously loaded content until they reconnect and recheck access.
- Idle sign-out starts off unless the administrator sets a limit. Use **Settings → Security → Sign out after inactivity** to choose a shorter timeout on a shared device. Your choice applies to tabs in the same browser session and resets at your next sign-in. Every session ends within 14 days. Background sync and media requests alone do not count as activity. Enable an [authenticator](account.md) for your account.

## For operators

Set these optional environment variables on the server or in your deployment's runtime settings. Restart or redeploy, then reload all open tabs. Use the same values for every instance serving the same database.

| Variable | Default | Effect |
| --- | --- | --- |
| `ATLAS_MCP_OAUTH` | Unset | Opt in to [read-only MCP OAuth](oauth.md). The public discovery response identifies the external issuer. The server stores an identity digest and a readable approval label. |
| `ATLAS_SESSION_IDLE_MINUTES` | `0` | Unset or `0` leaves idle sign-out optional. Set an integer from 1 to 1440 to enforce a maximum idle period in minutes. Owners and members can shorten this limit. Invalid nonempty settings fall back to 60. Enabling or shortening a limit can sign out existing sessions. |
| `ATLAS_LOCAL_ONLY` | `0` | Set to `1` to block the built-in Gemini integration, Unsplash search, remote image loading and external MCP OAuth access. Unset it or use `0` to allow users to opt in again. |

The provider switch does not remove previously stored credentials. Delete unwanted keys separately. It does not isolate your network, prevent opening external links, disable imports or revoke MCP and REST credentials. Use the [data flow table](architecture.md) to review hosting and third-party access.

Give each agent a short-lived, page-specific read token when possible. Agent responses omit internal comments, attachment storage locations and uploader metadata. Authorized document text, property values, filenames and links can still contain personal information. Revoke unused tokens independently of signing out. Check the recipient's storage and model policies before granting access.

Preserve the `X-Atlas-Document` header when forwarding browser requests. The current editor uses it to detect a session change between loading a document and submitting an action. This marker grants no access. Older clients and proxies that omit the header continue to use normal session checks without this additional protection.

Avoid logging cookies, authorization headers, document markers, request bodies, upload name headers and query strings. Current clients send filenames in the `X-Atlas-File-Name` header. Older clients may include filenames in URLs. Limit log retention and restrict access to logs and backups. The [encrypted vault](vault.md) protects its own notes and attachments end to end. The database operator can read ordinary workspace content.

## Upgrading an existing installation

Back up the database and keep the installation key separately. Preserve the same bindings, owner and key. Atlas updates session tables as needed. Existing valid sessions keep their original 14-day limit. Expired sessions stay expired. To retain the previous one-hour idle limit, set `ATLAS_SESSION_IDLE_MINUTES=60` before updating. Reload open tabs before using Calm or changing image preferences. Check a fictional account and a restore before adding sensitive data.
