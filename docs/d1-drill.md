# D1 backup and restore drill

Run the disposable local drill from the repository root after installing dependencies.

```sh
node scripts/d1-backup-drill.mjs
```

It creates a synthetic D1 database using the application schema, exports it with local Wrangler through the [encrypted export helper](d1-export.md) using a temporary random key, authenticates and decrypts it, then imports the SQL into a separate empty local persistence directory. It compares a workspace, grant and object payload across both databases. The drill also exercises the Node SQLite backup, verification and restore commands. It decrypts a synthetic encrypted page after each restore. It uses a temporary configuration and home directory, passes no Cloudflare credentials to Wrangler, disables telemetry, and removes its temporary files on exit. The source uses Wrangler's default local state under its temporary configuration directory. The destination uses another directory. All commands specify `--local`.

A pass tests this local encrypted export/import path only. The injected exporter runs local Wrangler. It does not exercise the helper’s remote Wrangler invocation. It does not verify a production backup, Time Travel, scheduled exports, production encryption keys, an Atlas login, or recovery of real attachments. Perform a separate restricted recovery exercise using your own backup and original installation secrets. See [Deploy and recover](deploy.md#upgrade-and-recover) and the [offline restore checker](d1-restore.md).

## Operator checklist

- [ ] Confirm the production D1 database and its storage version in Cloudflare. [Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/) is automatic for supported databases. Legacy `alpha` databases use a different backup mechanism. Confirm the current plan's retention window and record the recovery procedure. Time Travel is not an independent export.
- [ ] Before a risky change, record a Time Travel bookmark or timestamp and take an independent export. Restore to a timestamp or bookmark only after verifying the target database. Restoring replaces its current state and loses subsequent writes. Plan a controlled recovery and check the result.
- [ ] Arrange and monitor scheduled full D1 exports independently of Time Travel. Choose a frequency and retention period that meet the acceptable data-loss window. Alert on missed, failed or stale exports. Confirm the export includes data and schema. Cloudflare documents [D1 export and import](https://developers.cloudflare.com/d1/best-practices/import-export-data/).
- [ ] Encrypt exports, restrict access, and keep copies in an independent failure domain. Protect and separately back up the encryption keys and the original Atlas installation secrets. Verify that authorized recovery operators can retrieve them. Exports can contain private content, sessions and credentials. Do not commit them or leave unencrypted copies in shared locations.
- [ ] Regularly restore a selected export to a fresh, isolated database. Verify expected workspace content, a representative attachment, sign-in with the original installation key, and required permissions. Restrict the restored environment and revoke unnecessary sessions and grants. Record the backup age, restore time, result and corrective actions.
