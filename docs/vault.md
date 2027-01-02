# Encrypted vault

A vault holds private text notes and small files for **one Atlas account**. Titles, text, file names and file bytes are encrypted in your browser before they reach Atlas. You can open them on another trusted device with the same account and vault passphrase. The vault is separate from all workspaces on that installation.

## Recover an unsaved page

If a workspace save fails, keep the tab open and choose **Not saved**. The page options menu also shows **Pending changes** while a save is pending.

1. Select **Encrypted copy** beside a page. Check the label first. For databases, a record-only edit includes changed records when the order and schema are unchanged. Structural changes can include the entire database.
2. Download the `.atlas-note` file. Choose **Show key** and save the one-copy key separately. Anyone holding both can open the copy. Closing the panel discards the key. There is no reset.
3. When online, use **Retry save**. To recover on another device, unlock **Encrypted vault** and choose **Import encrypted copy**. This creates a separate note with text and an attached JSON file. Copy the edits you need after comparing them with the current page. No shared content is overwritten.

The 1 MiB vault limit includes encoded JSON and existing notes. A large page may not fit. A draft stores references to workspace media. It excludes the media bytes. A reload before saving or completing the download can lose the draft.

## First use

1. Open **Encrypted vault** in the sidebar. Use a secure browser over HTTPS or local loopback.
2. Choose a long, unique passphrase with at least 16 characters, different from your Atlas login. Save it in a password manager before creating the vault. **Losing the passphrase means losing access to the contents.** Neither the operator nor the account recovery code can reset it.
3. Choose **New note**. Add a title and text, or use **Attach** to store a small file. Wait for **Encrypted and saved** before switching devices. Use **Lock** when done. On mobile, **All notes** returns to the list.
4. Sign in on a second device and unlock the vault. Search runs locally across titles, text and filenames. Downloading an attachment creates a **decrypted** copy on your device. Treat files from other people as untrusted.

The app covers hidden tabs and checks the account on return. A saved vault locks after a minute in the background, including on resume if browser timers were suspended. A pending or failed save can keep the vault in memory to avoid losing edits. Lock explicitly and wait for confirmation before leaving a shared device. Optional session sign-out and the vault lock are separate controls.

## Transfer an encrypted note

Open a note, choose **Encrypted copy** and download the file. Store the displayed one-copy key separately before leaving the screen. Deliver the file and key through different trusted channels. The recipient opens their own vault, chooses **Import encrypted copy**, selects the file and enters its key. Import decrypts on the recipient's device, then saves a new copy under their vault key. No invitation or access grant is created.

Anyone with both items can read that copy. Copies are independent and cannot be recalled or updated remotely. The file provides confidentiality and integrity with its key. Confirm the sender separately. Do not send the key in the same message as the file.

## Changes, conflicts and backups

- To rotate the passphrase, unlock the vault and choose **Change passphrase**. Enter the current and new phrases. The browser re-encrypts the contents under a newly derived key. Older backups still require their original phrases. Account password changes do not change the vault key.
- Each save must follow the current server revision. If two devices edit the same revision, the second save stops. Export each unsaved note and its key before discarding the local draft. Reopen the current version and import the copies you want to keep. There is no automatic merge.
- Keep encrypted copies of important notes and their keys separately, particularly before losing account access. Removing a member's last workspace retires that identity. Reinviting the same address creates a different identity. Old encrypted rows can remain in the database and backups.
- Database backups include vault ciphertext. Verify a restore with the matching account and phrase. A database integrity check cannot verify whether you remember the phrase.

## Scope and limits

The total serialized vault is limited to 1 MiB, including JSON and base64-encoded files. The maximum is 500 notes and 32 attachments per note. Base64 adds roughly one third to file size. The browser syncs the entire encrypted vault on each save. The dedicated editor supports plain text. No collaborative editing, public link, Calm, MCP, REST agent access, server-side search or ordinary page history is available inside the vault.

Pages, databases, teamspaces, ordinary uploads, history and existing exports keep their original access model. Workspace content does not become encrypted when you create a vault. Copying sensitive information into it cannot erase earlier copies. Storage operators can still read ordinary workspace content and see vault account identifiers, revision numbers, size, timing and network metadata.

## Implementation and trust

The client uses [Web Crypto](https://developer.mozilla.org/en-US/docs/Web/API/SubtleCrypto/deriveKey) with a 16-byte random salt and PBKDF2-HMAC-SHA-256 at 600,000 iterations. It derives a non-extractable AES-256-GCM key. Each write uses a fresh random 96-bit IV, a 128-bit authentication tag and authenticated context containing the format, account ID, revision and salt. Each exported note uses a separate random 256-bit key and a distinct format. See the [client](../worker/ui/vault-crypto.js), [server](../cloudflare/vault.mjs) and [browser checks](../scripts/vault-browser.mjs).

The browser retains the live key in memory. Atlas does not save it to local storage, cookies, logs or the database. Closing a vault drops application references but does not guarantee memory erasure. You must trust the devices, extensions and browser code delivered by this installation. A malicious host serving modified JavaScript, an unlocked browser, a compromised device or a weak passphrase can defeat these protections. A storage administrator can delete or replay an entire older encrypted snapshot. Revision checks prevent ordinary concurrent overwrites and do not provide independent rollback detection. No independent cryptographic audit has been performed.
