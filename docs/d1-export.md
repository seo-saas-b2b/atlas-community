# Scheduled encrypted D1 exports

This optional operator-run command exports a specified **remote** D1 database with the installed Wrangler, encrypts the SQL with AES-256-GCM, verifies the authentication tag, and publishes the encrypted file. It does not schedule itself. A separate scheduler, monitoring and independent storage are required. This is independent of D1 Time Travel. See [D1 backup and restore drill](d1-drill.md).

Install the project's pinned dependencies on a trusted machine. Configure Wrangler authentication and an explicit Wrangler configuration with the intended database name. Use a dedicated service account with the least Cloudflare permissions needed for export. Protect its credentials and never place them in this repository or command arguments. Consult [Cloudflare's D1 export documentation](https://developers.cloudflare.com/d1/best-practices/import-export-data/) for current permissions and limits.

Create a dedicated, private key directory and backup directory. Generate one 32-byte key using a cryptographically secure source. Keep separate protected copies of the key in an independent recovery location. Losing it makes all exports encrypted with it unrecoverable. Never place the key beside the backups or in the repository. After creating the private directories, run this once. It refuses to overwrite an existing key.

```sh
umask 077
node -e 'require("node:fs").writeFileSync("/private-keys/atlas-d1.key", require("node:crypto").randomBytes(32), { flag: "wx", mode: 0o600 })'
```

The key file must be an owned, non-symlink regular file with no group or other access and exactly 32 raw bytes. The destination directory must be owned by the service account, private (0700), and have no symlink in its resolved path. Supply a new output filename each run. Existing output is never replaced.

```sh
node /path/to/atlas/scripts/d1-export.mjs export \
  --config /private-config/wrangler.json \
  --database YOUR_D1_NAME \
  --key /private-keys/atlas-d1.key \
  --output /private-backups/atlas-2027-01-02.enc
```

Wrangler writes a plaintext SQL dump to a private temporary directory on the local machine. It is removed on normal success and handled errors. Abrupt termination, host failure, filesystem snapshots or forensic recovery can leave traces. Use an encrypted, access-restricted temporary filesystem, disable unwanted snapshots, and inspect and remove abandoned `atlas-d1-export-*` temporary directories after an interruption. Deletion is not secure erasure. The encrypted output is written and authenticated in a private temporary directory on the destination filesystem before being atomically published without overwrite. The fixed format header identifies version `ATLD1E01` and contains a fresh random 96-bit nonce. The header is authenticated as additional data. The file stores ciphertext and a 128-bit GCM tag. It does not record the database name or export time. Record those separately in the operator's inventory. Protect the ciphertext even though it is encrypted.

## Schedule and monitor

For example, a cron entry on the trusted export host can invoke a private wrapper containing the command below. Replace every path and the database name. Ensure the job has its required Wrangler authentication and that the mounted destination is available before starting. Use a scheduler lock to prevent overlapping runs, alert on nonzero exit, missed or stale backups, and monitor free space. The command never overwrites a file, so a duplicate timestamp fails. Keep logs private. The command suppresses Wrangler output and does not print SQL or credentials.

```sh
#!/bin/sh
set -eu
umask 077
stamp=$(date -u +%Y%m%dT%H%M%SZ)
exec /absolute/path/to/node /absolute/path/to/atlas/scripts/d1-export.mjs export \
  --config /private-config/wrangler.json --database YOUR_D1_NAME \
  --key /private-keys/atlas-d1.key \
  --output "/private-backups/atlas-$stamp.enc"
```

Example crontab line, after installing the executable wrapper and arranging private log handling.

```cron
0 2 * * * /private-bin/atlas-d1-export
```

Store retained encrypted copies off-host in an independent failure domain, preferably on an encrypted volume with restricted access. Set and enforce a retention policy. Preserve enough history for delayed discovery of corruption. Monitor both the export and off-host copy, including freshness and restoration. Encryption here protects the file. It does not itself copy or schedule it, manage keys, or prove application-level recoverability.

## Restore and verify

Restore to a **new**, private file in a private directory. Authentication is checked before the file becomes visible at the requested path. Wrong keys and altered files fail. Restore produces plaintext SQL, so use an encrypted private filesystem and remove the file when finished.

```sh
node /path/to/atlas/scripts/d1-export.mjs restore \
  --input /private-backups/atlas-2027-01-02.enc \
  --key /private-keys/atlas-d1.key \
  --output /private-restore/restore.sql
```

Import only into a fresh isolated D1 database, never into the live database for a drill. Follow [deployment recovery](deploy.md#upgrade-and-recover), using the original Atlas installation secrets in the isolated environment, and check sign-in, representative workspace content and attachments. Restrict access and revoke unnecessary restored sessions and grants. Record the recovery time and result. The automated synthetic test (`node --test scripts/d1-export.test.mjs`) uses a stub exporter and performs no remote export. It tests authentication, tampering, wrong keys and overwrite refusal, not provider connectivity or production recovery.
