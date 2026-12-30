# Protect your Atlas account

[README](../README.md) · [Security policy](../SECURITY.md) · [Node backups](backup.md)

An installation has one owner. These settings apply to **every workspace on this installation**. Open the account menu at the bottom of the sidebar and choose **Settings → Security**. On a phone, open the sidebar first.

## Set up recovery before you need it

1. Choose **Recovery code** and enter your current password. Select **Create recovery code**.
2. Save the code and its expiry date in a secure place separate from your password. Anyone with this code can reset your password. The download is a plain text file. Remove it from Downloads and clear any clipboard history after storing it.
3. Close the dialog. Atlas keeps a hash of the code. You cannot retrieve the original from Atlas. Replace it before the displayed expiry date.

Only the newest code works. It expires after 180 days or on first use. If you lose it while you still know the password, create a replacement immediately. You can also choose **Revoke recovery code**.

## If you forget your password

1. Open the sign-in screen on your own Atlas domain. Choose **Use a recovery code**.
2. Paste the code or choose the downloaded file. Set a new unique password of at least 12 characters. Confirm it and submit.
3. Sign in with the new password. Create a fresh recovery code.
4. Review your workspaces and unfinished imports. Reconnect trusted agents with new, narrowly scoped tokens. Reissue an import token and review the preview before approving a resumed MCP import.

Recovery requires a valid code created in advance. Atlas has no email reset or default password. The original activation file cannot unlock an activated account. A [verified Node backup](backup.md) still requires the password in use when it was taken. Keep a working copy of that password in protected storage.

## Control access

| Action | Browser sessions | Recovery code | Agent and MCP import tokens |
| --- | --- | --- | --- |
| Sign out other sessions | Current session stays open | Unchanged | Unchanged |
| Sign out everywhere | All end | Unchanged | Unchanged |
| Change password | All end | Invalidated | Unchanged |
| Reset with a recovery code | All end | Consumed | Revoked, including pending MCP import approvals |
| Restore a verified Node snapshot | Start a new session | Excluded | Excluded |

Sessions last up to 14 days. The list shows start and expiry times and identifies the current session. Several tabs can share a session. A revoked browser loses server access immediately. Unsaved edits on signed-out devices may be lost. A visible tab normally returns to sign-in at its next access check. Disconnected devices may still show previously loaded data.

If a device is lost, sign out other sessions and change your password. Review tokens under **Settings → Agents & apps** and unfinished imports under **Import from Notion**. Revoke unknown access. Rotate any credentials that may have left your control at their respective providers. Resetting an Atlas password cannot revoke an external provider's credentials.

Raw database exports and full volume copies can preserve older access. Test such restores in isolation, revoke old sessions, codes and tokens, then reconnect only the clients you still trust.
