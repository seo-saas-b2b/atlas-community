# Accounts, invitations and recovery

[README](../README.md) · [Security policy](../SECURITY.md) · [Node backups](backup.md)

Atlas Community 0.10.0 has one installation owner. Each collaborator signs in with an individual member account. A person's password and authenticator apply across their workspaces on this installation. The owner chooses each member's role separately per workspace.

Open the account menu at the bottom of the sidebar to reach **Settings**. On a phone, open the sidebar first.

## Enable two-step verification

Atlas supports authenticator apps that generate six-digit time-based codes (TOTP). Each person opts in separately. Enabling it for the owner leaves member accounts unchanged.

| Account | Where to start | After entering the current password |
| --- | --- | --- |
| Owner | **Settings → Security → Authenticator app** | Select **Set up authenticator** |
| Member | **Settings → Security → Authenticator app** | Select **Set up** |

1. Scan the QR code in your authenticator app. On the same device, expand the manual setup key and enter it in the app. Atlas generates the QR code locally. Keep both the QR code and the setup key private.
2. Within ten minutes, enter the current six-digit code in Atlas. Select **Verify and enable** as the owner or **Enable verification** as a member. Setup ends your other sessions. Each accepted code works once. Wait for the next code if you just used one.
3. **Owners** receive a new recovery code that replaces any previous one. Save it before leaving the screen. **Members** should keep a protected backup of their authenticator. The owner can replace a lost member account using the procedure below.
4. Sign in from a second browser to check both factors. Keep your original session open until this works. If codes consistently fail, check that your device and server clocks are accurate.

To turn verification off, return to the same setting and provide your current password and a fresh code. This also signs out your other sessions. Anyone who knows your password can then sign in.

## Invite a collaborator

1. Switch to the intended workspace. Choose **Settings → Members → Invite** and check the workspace name.
2. Enter the person's email and select **Viewer** to read, **Commenter** to read and comment, or **Editor** to create and edit pages. The invitation grants access to workspace pages. Restricted pages retain their own rules. Review direct page grants and teamspace membership separately.
3. Choose **Create invitation code** and then **Copy code**. Deliver the installation URL and the code privately to the intended person. Atlas sends no email and does not verify mailbox ownership. Anyone who has both the code and invited address can claim a new account. Keep codes out of URLs, group chats and tickets.
4. The recipient opens the installation and selects **Member → Use an invitation code**. Enter the invited address, name and code. Choose and confirm a unique password of at least 12 characters. For an existing account here, use its current password and provide a fresh authenticator code if enabled. Choose **Join workspace**.
5. On later visits, select **Member** and use the same address and password. Owners select **Owner**.

An invitation expires after 24 hours or on first use. You can have up to 100 pending invitations per workspace. Atlas displays each code once. Creating a replacement for the same workspace and address invalidates the previous code. To cancel one, go to **Members → Invite → Pending invitations** and select **Revoke**.

## Change or remove access

Open **Settings → Members** and select the member. Choose a new workspace role or select **Remove from workspace** and confirm. Either action signs that member out on all devices across the installation. Warn them to save their work first.

Changing a role leaves existing page and teamspace grants in place. Check those grants when reducing access. Removal clears the person's direct page grants and team memberships in that workspace. Access to other workspaces continues after signing in again. Removing the last membership deletes the member's login and authenticator. Historical contributions remain.

**If a member loses their password or authenticator**, verify the person's identity privately. Record their intended workspace, teamspace and page permissions. The owner must remove them from every workspace on that installation before creating a replacement invitation. The new account receives a new identity. Restore only the access it still needs and set up verification again. Atlas offers no email reset.

## Handling codes

You can copy a new invitation or recovery code without showing it. **Show** displays the code for up to 30 seconds. Switching to another tab or using the copy button hides it immediately. If clipboard access is blocked, choose **Show** and copy manually. Atlas cannot clear a clipboard, a screenshot or a file saved outside the app.

## Protect and recover the owner account

Keep the single-use owner recovery code separate from your password and authenticator. Anyone who has it can replace the owner's password and remove the owner's second factor. Treat a downloaded code as plain text. Move it into protected storage and clear the download and clipboard history.

- To issue or replace a code, go to **Settings → Security → Recovery code**, enter the current password and a fresh authenticator code if enabled, then choose **Create recovery code** or **Replace recovery code**. To cancel one, choose **Revoke recovery code**.
- Only the latest code works. It expires after 180 days or on first use. Atlas stores a hash and cannot display it again. Replace it before expiry and after a password change.
- To recover access, open **Owner → Use a recovery code** on your own sign-in page. Paste the saved code or choose its file. Set and confirm a new password of at least 12 characters. Sign in again, reconnect an authenticator and save the new recovery code.

Recovery signs out the owner and all members, cancels pending invitations and revokes agent and migration credentials, including pending MCP approvals. Existing memberships and members' enrolled authenticators remain. Review access, replace necessary invitations and reconnect trusted agents. Review unfinished imports before approving them again.

Recovery requires a valid code created in advance. The activation file cannot unlock an activated account. A [verified Node backup](backup.md) still requires the password and any authenticator in use at backup time.

## If the workspace does not open

If a previous version shows “Unavailable · Home” after sign-in, reload the tab to load version 0.5.2 or later. **Retry** keeps the page link. **Back to home** opens the workspace without that link. If HTTP 403 persists, open the configured Atlas address directly in your browser. Tell the operator the status and version shown. Keep passwords, cookies and recovery codes private. Operators should check the configured origin and proxy forwarding before changing account settings.

## Sessions and credentials

In **Settings → Security → Sign out after inactivity**, choose a timeout for the current browser session. This setting starts off unless an administrator sets a limit. All sessions end within 14 days. The [privacy guide](privacy.md) explains how to adjust the timeout and what happens when you reopen a tab. The owner's **Settings → Security → Browser sessions** lists only owner sessions and identifies the current one. Several tabs can share a session. **Sign out other sessions** keeps the current owner session. **Sign out everywhere** ends all owner sessions. A revoked session loses server access immediately. Disconnected devices may still show previously loaded data.

Owners and members use **Settings → Security → Change password**. A password change ends that account's sessions and keeps its active authenticator. An owner password change invalidates the recovery code. Ordinary sign-out and password changes leave agent tokens active. Review them separately under **Settings → Agents & apps**. Rotate any exposed external credentials at their providers.
