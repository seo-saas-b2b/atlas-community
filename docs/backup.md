# Back up and restore a Node installation

[README](../README.md) · [Self-hosting](self-host.md) · [Security](../SECURITY.md)

These commands work with the [Node.js and SQLite server](self-host.md), including an activated Community 0.1.1 installation. They use built-in Node.js libraries. For [Cloudflare D1](deploy.md) and [Vercel with Turso](vercel.md), use the hosting provider's own backup and restore procedure. The local development emulator uses a different layout.

**Keep two things safe.** The backup folder contains private workspace content in clear text. The original `atlas.key` file lives separately. You need both to restore. Keep a second copy of the key in separate protected storage before relying on the backup. Store the backup on an encrypted volume outside your Git checkout. Never put either item into source control, tickets or CI artifacts.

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

Replace the first path when your server uses a different directory. To override `ATLAS_DATA_DIR` for a single backup, use `--data /absolute/path/to/server`. The backup script uses [SQLite's backup API](https://sqlite.org/backup.html) to copy a consistent database snapshot, including committed changes in the write-ahead log. It opens the source read-only and removes active credentials from the separate copy.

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

1. Open [the local server](http://127.0.0.1:8787) and sign in using the **password that was active when the backup was taken**. If an old password should no longer work, change it in isolation before putting the restored service online.
2. Compare workspace and page counts. Check a restricted teamspace, open a record, inspect a revision and download a sample attachment. Verify your provider settings before enabling integrations.
3. Create a fresh [owner recovery code](account.md). Reissue any required agent tokens. Review unfinished imports and replace the MCP connection for any that should resume. New staging changes require fresh approval.
4. Only after the checks pass, point one service at the verified directory. Keep the previous directory untouched until the cutover is confirmed. Never run two writers against the same directory.

## What verification covers

Atlas authenticates the manifest with the installation key and checks the database file's SHA-256 checksum. It validates the installation fingerprint, activated owner, SQLite integrity, object chunks and sizes, page structure, revision references, team and permission metadata, attachment records and staged import checksums. The backup excludes active sessions, recovery codes, API grants and pending MCP credentials and approvals. Memberships and page access rules remain in place. The source installation keeps its original credentials.

Checksums protect against changes after capture. They cannot establish that every document was correct at capture time. Uploaded files remain private data, and the backup may contain stored provider credentials. Protect it accordingly. This tool is for your own trusted Atlas backups. It supports the built-in Node schema only and never imports SQL scripts.
