# Back up and restore a Node installation

[README](../README.md) · [Self-hosting](self-host.md) · [Security](../SECURITY.md)

These Atlas Community 0.12.1 commands use built-in Node.js libraries for the [Node.js and SQLite server](self-host.md). They also support activated installations using the earlier 0.1.1 schema. For [Cloudflare Workers and D1](deploy.md) or [Vercel and Turso libSQL](vercel.md), use your database provider’s backup and restore procedure. The local development emulator has a different layout. For a disposable simulation, run the [local D1 export and recovery drill](d1-drill.md).

**Keep two things safe.** The backup folder contains private workspace content in clear text. The original `atlas.key` file lives separately. You need both to restore. Keep a second copy of the key in separate protected storage before relying on the backup. Store the backup on an encrypted volume outside your Git checkout. Never put either item into source control, tickets or CI artifacts.

## Record a verified check

In **Settings → Security → Backup and restore**, the installation owner records the UTC date of a verified external backup and the date of a completed restore drill. The panel highlights missing dates and warns after 7 and 90 days respectively. Use **Clear date** to withdraw an incorrect entry. These are in-app reminders. Atlas does not start a provider backup or send email.

Dates travel with a copied installation database. After a move or restore, verify the new target separately. Run `node --test scripts/restore-drill.test.mjs` for a disposable SQLite rehearsal. This never uses your active installation and cannot verify your own backups.

## What you need to sign in after a restore

Keep access to the password and authenticator that were active at backup time. A protected backup of the authenticator may be necessary if you change devices. The verified snapshot excludes the owner recovery code. A restore cannot reset a forgotten password or remove an enrolled second factor.

| The verified snapshot keeps | The verified snapshot removes |
| --- | --- |
| [Personal vault](vault.md) ciphertext. Keep the matching passphrase separately. | Decrypted vault contents and vault keys never go to the server. |
| Owner and member accounts, password verifiers and active encrypted authenticator secrets | All browser sessions, incomplete authenticator setups and owner recovery codes |
| Memberships, teamspace rules and page permissions | Pending invitations and temporary grants |
| Documents, history, attachments and staged import data | Agent tokens, MCP import credentials and pending MCP approvals |

These rules apply to the snapshot produced by `npm run backup`. A volume copy or a provider export can retain sessions, invitation codes and grants. Test any restore privately and review access before reconnecting users.

## Create and verify a backup

Use Node.js 24.15 or a newer 24.x with the same operating system account that runs Atlas. Finish owner activation first. Pause editing, let imports reach a checkpoint and stop the server. In a POSIX shell at the project root, choose the correct data directory and an encrypted location for the backup.

```sh
umask 077
export ATLAS_DATA_DIR="$PWD/.atlas/server"
mkdir -p "$HOME/atlas-backups"
backup_dir="$HOME/atlas-backups/atlas-$(date -u +%Y%m%dT%H%M%SZ)"
npm run backup -- --out "$backup_dir"
npm run backup:verify -- --from "$backup_dir"
```

Replace the first path when your server uses a different directory. To override `ATLAS_DATA_DIR` for a single backup, use `--data /absolute/path/to/server`. The backup script uses [SQLite's backup API](https://sqlite.org/backup.html) to copy a consistent database snapshot, including committed changes in the write-ahead log. It opens the source read-only and removes the temporary credentials listed above from the copy.

- The output folder must be a **new name** under an existing directory. Atlas never replaces a previous backup.
- Keep the two files `atlas.snapshot` and `manifest.json` together in their own directory. Do not add files to it. Keep the installation key elsewhere.
- Use real paths without links. On Unix, keep private directories at mode `0700` and files at `0600` with the service account as owner.
- Save the Atlas version, owner account settings and a copy of the private server configuration separately. The backup contains no runtime environment variables, proxy configuration or application code.
- A successful verification reports the creation date, SHA-256 checksum and inventory. Review detached file or permission counts. These can occur after a page is removed. If verification fails, retain the previous known-good backup and the original installation.

## Restore to a new directory

Test on an isolated machine or on loopback with the original server stopped. Replace the three paths with your saved backup folder, separately stored key and an unused directory name under a private location.

```sh
umask 077
backup_dir="/private/backups/atlas-example"
key_file="/private/keys/atlas.key"
restored="$HOME/atlas-restore-test"
npm run backup:verify -- --from "$backup_dir" --key "$key_file"
npm run restore -- --from "$backup_dir" --key "$key_file" --out "$restored"
ATLAS_DATA_DIR="$restored" ATLAS_ORIGIN=http://127.0.0.1:8787 ATLAS_PORT=8787 npm run serve
```

Run `npm run build` first in a new checkout. The commands default to the key in `ATLAS_DATA_DIR` or `.atlas/server` when `--key` is omitted. Restore requires a new output directory, even if an existing directory is empty. The tool rechecks the copy before writing the key into the restored data directory.

1. Open [the local server](http://127.0.0.1:8787) and sign in using the **owner password and any enrolled authenticator in use at backup time**. If an old password or authenticator should no longer work, change it in isolation before putting the restored service online.
2. Compare workspace and page counts. Check a restricted teamspace, open a record, inspect a revision and download a sample attachment. Review member access and remove accounts that should no longer have access. Verify your provider settings before enabling integrations.
3. Create a fresh [owner recovery code](account.md). Replace necessary invitations and reissue any required agent tokens. Review unfinished imports and replace the MCP connection for any that should resume. New staging changes require fresh approval.
4. Only after the checks pass, point one service at the verified directory. Keep the previous directory untouched until the cutover is confirmed. Never run two writers against the same directory.

## What verification covers

Atlas authenticates the manifest with the installation key and checks the database file's SHA-256 checksum. It validates the installation fingerprint, activated owner, SQLite integrity, object chunks and sizes, page structure, revision references, team and permission metadata, attachment records and staged import checksums. It also checks that temporary access credentials have been removed from the snapshot. The source installation keeps its original credentials.

Checksums protect against changes after capture. They cannot establish that every document was correct at capture time. Uploaded files remain private data, and the backup may contain stored provider credentials. Protect it accordingly. This tool is for your own trusted Atlas backups. It supports the built-in Node schema only and never imports SQL scripts.
