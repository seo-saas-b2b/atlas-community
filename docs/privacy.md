# Privacy controls

## For team members

- Atlas starts each sign-in with external images blocked. Use **Settings → External images** to allow remote HTTPS images and Unsplash in the current browser session. An image host can receive your IP address and the requested URL. Upload trusted images directly to keep requests on the Atlas host. Switching the preference off cannot recall a request already sent.
- Before sending a request in Calm, review the prompt and the text going to Google Gemini. Edit either field, clear the reference text or mask detected email addresses. Review the result manually. The mask can miss addresses and does not remove names, phone numbers, secrets or other identifying details. Cancel to send nothing. For database autofill, edit the row excerpt before choosing **Generate**.
- A hidden workspace is covered. When you return, Atlas checks the signed-in identity before revealing it. If the check fails because the network is down, reconnect and retry. This is a visual precaution. It cannot prevent screenshots, protect an unlocked device or erase browser memory. Sign out on shared devices.
- Browser sessions expire after 60 minutes of inactivity by default and always end within 14 days. Background sync and media requests alone do not count as activity. Enable an [authenticator](account.md) for your account.

## For operators

Set these optional environment variables on the server or in your deployment's runtime settings. Restart or redeploy, then reload all open tabs. Use the same values for every instance serving the same database.

| Variable | Default | Effect |
| --- | --- | --- |
| `ATLAS_SESSION_IDLE_MINUTES` | `60` | Positive integer from 1 to 1440 for owners and members. Invalid settings fall back to 60. A shorter timeout can sign out existing sessions. |
| `ATLAS_LOCAL_ONLY` | `0` | Set to `1` to block the built-in Gemini integration, Unsplash search and remote image loading. Unset it or use `0` to allow users to opt in again. |

The provider switch does not remove previously stored credentials. Delete unwanted keys separately. It does not isolate your network, prevent opening external links, disable imports or revoke MCP and REST credentials. Use the [data flow table](architecture.md) to review hosting and third-party access.

Give each agent a short-lived, page-specific read token when possible. Agent responses omit internal comments, attachment storage locations and uploader metadata. Authorized document text, property values, filenames and links can still contain personal information. Revoke unused tokens independently of signing out. Check the recipient's storage and model policies before granting access.

Avoid logging cookies, authorization headers, request bodies, upload name headers and query strings. Current clients send filenames in the `X-Atlas-File-Name` header. Older clients may include filenames in URLs. Limit log retention and restrict access to logs and backups. Atlas does not provide end-to-end encryption. The database operator can read workspace content.

## Upgrading an existing installation

Back up the database and keep the installation key separately. Preserve the same bindings, owner and key. Atlas adds creation and activity timestamps to the session tables as needed. It estimates activity for older sessions from their original issue time, so you may have to sign in again. Reload open tabs before using Calm or changing image preferences. Check a fictional account and a restore before adding sensitive data.
