# Encrypted pages

Choose **New page → Encrypted page** at the workspace root. Atlas creates a restricted placeholder. The title in the sidebar is a generic identifier so that the real title stays private.

1. Create a key and keep a copy in a password manager. Atlas shows the key only at creation. If you copy it, check your clipboard history and device sync settings.
2. Confirm that you saved the key. Write the title and body, then select **Save**. Save before switching devices.
3. To collaborate, give an existing member access through **Share** and send the key through a separate trusted channel. They need both page access and the key. Readers can decrypt without editing.
4. Use **Lock** when you finish. After switching tabs, unlock with the same key. Atlas checks access again.

**Lost keys cannot be recovered.** Removing access stops future server reads. It cannot remove a key or content someone already copied. To change keys, create a new encrypted page and grant access only to the intended readers.

## What stays private

Atlas encrypts the title and rich text in your browser. The service can see the placeholder, permissions, identifiers, revision, ciphertext size and access activity. Ordinary pages, files, databases and earlier copies retain their existing protection. There is no automatic conversion. A compromised browser or a modified client can read unlocked content.

The editor supports bold, italic, underline and bulleted lists. Pasted content is sanitized. Links, embeds and uploads are excluded. An encrypted page cannot contain ordinary subpages. Search, comments, agents and ordinary page history cannot use the encrypted body. The server retains the latest ciphertext in a separate table. Workspace JSON exports omit it. Use a full protected database backup and keep page keys separately. Moving a page to the trash does not erase ciphertext or earlier backups.

## Edits and conflicts

Save explicitly. A conflicting save leaves your edits available for copying. **Discard changes** restores the saved version. Locking hides the title, body and key and encrypts unsaved changes in memory. Unlock in the same tab to recover the draft. A reload, crash, access loss or sign-out can discard it. A confirmed access denial clears the editor immediately.

## Component contract

`AtlasSealedPage.mount(host, { wid, pageId, tr, esc, editable, current, read, write })` returns a synchronous cleanup function. `current()` must report whether the account and page are still current. Always call cleanup on page switch, sign-out or access loss. Before ordinary navigation call `cleanup.dirty()` and ask the user before discarding. A `beforeunload` handler warns on reload. Forced sign-out or access loss must clear the component even when changes are unsaved.

`read()` resolves to `{revision: 0}` for a new page or `{revision, nonce, ciphertext}` for a saved page. `write({revision, nonce, ciphertext})` uses the current revision as its compare-and-swap precondition and returns the next revision. A conflict should reject with status 409. The component never passes its key, title or body to these callbacks. Ciphertext is at most 512 KiB. Nonces are 12 random bytes and all binary fields and keys use canonical padded standard base64. Each page gets a random 256-bit AES-GCM key. Each encryption uses a fresh nonce. Associated data is UTF-8 JSON for `["atlas.sealed-page.v1", workspaceId, pageId, newRevision]`. The encrypted UTF-8 JSON has `title` and sanitized `html` fields. Drafts use the same authenticated encryption in memory and are never sent until explicitly saved.

Only the encrypted page component should receive decrypted material. Do not pass it to the normal page editor, title registry, history, search or agents. A compromised browser or application code can read unlocked content and keys. Client-side encryption does not protect against that.

During first-time setup, switching apps or backgrounding the tab hides the displayed key and locks the page. Return to the same tab and enter the key you saved to continue. Until the first save, the key and any encrypted draft are held only in that tab's memory; reloading or closing it loses them. If you did not save the key, use **Restart setup** to discard it and generate a new one. Discarding changes on a new page clears the draft while keeping the same key for the current tab. If another user has already created the page, restart setup and use that page's key instead.
