# Deploy Atlas Community

[README](../README.md) · [Security](../SECURITY.md) · [Agent setup](agents.md)

Use Node.js 24 LTS with npm, a Cloudflare account with Workers and D1 enabled, and an existing Workers subdomain for your account. The examples below use **my-atlas** as a new Worker name, **my-atlas-data** as a new database name and **your-subdomain** for the Cloudflare account’s Workers subdomain. Replace all three before running the commands.

## 1. Check your environment

```sh
npm ci
npm run check
npx wrangler login
npx wrangler whoami
```

Check the account and confirm that the Worker name is unused. If you have multiple Cloudflare accounts, set `CLOUDFLARE_ACCOUNT_ID` in your shell to the intended account ID before creating resources. Review your account’s billing and service limits.

## 2. Create dedicated storage

```sh
npx wrangler d1 create my-atlas-data
```

Copy the database UUID. If Wrangler offers to edit a configuration file, decline. Atlas generates its own file. Never point a fresh installation at another app’s database. The installer refuses an unrelated schema and binds its setup to a unique key.

## 3. Generate a private deployment configuration

Replace `YOUR_DATABASE_UUID` and `your-subdomain` in this command. Use the exact origin without a trailing slash.

```sh
npm run configure -- --name my-atlas --database my-atlas-data --database-id YOUR_DATABASE_UUID --origin https://my-atlas.your-subdomain.workers.dev
npm run plan
```

The first command creates private files locally. The second compiles the Worker and runs a Wrangler dry run. Verify the Worker name, database name, UUID and origin in the output. A dry run does not check remote availability, permissions, quotas or account ownership.

| File under `.atlas/production/` | Purpose |
| --- | --- |
| `wrangler.json` | Canonical origin, Worker name and the D1 binding named `DB` |
| `secrets.json` | Installation key and one-time activation code. The deploy script sends these as Worker secrets. |
| `activation.txt` | First-login code. Keep private until consumed. |

Back up this directory in encrypted storage before deploying. It is excluded from Git. Repeating the same configuration preserves the key. A conflicting or incomplete configuration stops the setup. Use a separate checkout for each deployment. Local credentials and content are separate and do not transfer.

## 4. Deploy and activate

```sh
npm run deploy -- --confirm my-atlas
```

This publishes code to the named Worker in your selected account. **An existing Worker of that name will be updated.** The confirmation checks the name only. The CLI does not create a DNS zone or configure a custom domain.

1. Open the exact HTTPS origin you configured. The first request to the app initializes D1.
2. Select `.atlas/production/activation.txt` or paste the code into the activation form. Choose a long unique password and save it in a password manager.
3. Open `/release.json` at your origin and check the version. Confirm that a private window shows the sign-in form and that `/app.js` returns 401 without a session.
4. Save a sample page, reload and verify its content. Check the [read-only agent example](agents.md). Revoke the sample token.

The activation code is consumed once. It cannot reset a password. Preserve the deployment directory for upgrades, even after activation. If the code was disclosed before activation, do not trust the instance. Use a fresh Worker, database and installation key.

## Upgrade and recover

Keep a copy of the last known working source revision. Stop editing and export D1 before upgrading. Keep exports outside the repository. Example for a POSIX shell, with an existing private backup directory and a fresh output filename

```sh
umask 077
npx wrangler d1 export my-atlas-data --remote --output ../private-backups/atlas-before-upgrade.sql
```

Deploy from the same checkout with the same `.atlas/production/`, or restore that directory privately from backup. Run `npm ci`, `npm run check` and `npm run plan` before the confirmed deploy. Do not generate a replacement installation key.

For an isolated recovery drill, create a new empty D1 database and import a private backup before opening the Worker. Use a separate checkout and an unused Worker name. After configuring the recovery checkout with the new database UUID and hostname, replace **its** generated `secrets.json` with the backed-up original before deployment. An activated backup expects the original password and key. The recovery checkout’s new activation code is irrelevant. Keep recovery access restricted. A restored database can contain valid sessions, provider credentials and grants. Revoke unnecessary grants and restrict access to the restored Worker.

```sh
npx wrangler d1 execute my-atlas-restore --remote --file ../private-backups/atlas-before-upgrade.sql
```

For an additional consistency check on a standalone SQLite copy, use the [offline restore checker](d1-restore.md). Verify the restored content, a representative attachment and sign-in before considering a cutover. A JSON or CSV export from the UI is useful for portability but does not restore all permissions, history, sessions or media. The automated test restores a local D1 copy. Run an actual Cloudflare recovery drill before using the installation for critical data.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| 404 on first visit | Match scheme, host and port exactly. The local URL uses `127.0.0.1`. |
| 503 during setup | Check the `DB` binding, empty database, original key, activation code and available D1 resources. Inspect Worker logs without sharing secrets. |
| Activation rejected | The code belongs to a different install or has already been consumed. Try the normal sign-in form if the owner exists. |
| Local port in use | Stop the other local service using port 8787, then restart. |
| Configuration mismatch | Use the original configuration and secrets from backup. Never delete the only copy of a key to retry. |

Cloudflare references include [D1 setup](https://developers.cloudflare.com/d1/get-started/), [data export and import](https://developers.cloudflare.com/d1/best-practices/import-export-data/) and [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).


## Confirm the release on Cloudflare

After building, run `npm run check:worker` to check the compiled Worker against browser worker APIs. The release workflow includes this step. Confirm the application origin, database binding and the last working revision before switching traffic.

Atlas blocks framing on purpose. In the Cloudflare editor use the HTTP panel to inspect a GET request to `/release.json` on the configured origin. Compare the version with the reviewed release. Check the response for `/` separately. An activated private installation should return a sign-in page when signed out. Confirm the page in a normal top-level tab. Do not remove the frame restrictions or enable public preview access to test a private deployment.
