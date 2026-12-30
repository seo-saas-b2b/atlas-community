# Vercel with Turso

[README](../README.md) · [Security](../SECURITY.md) · [Storage](architecture.md)

Use this experimental path for a small workspace. Vercel runs one Node.js function. A dedicated Turso libSQL database stores the pages, attachments and sessions. No Cloudflare account is involved. Atlas has exercised the function adapter with local libSQL. Validate hosted routing, database access and platform limits before introducing sensitive data.

## 1. Prepare the function

Install Node.js 24.15 or a newer 24.x, npm and the [Vercel CLI](https://vercel.com/docs/cli). From an extracted source release, run

```sh
npm ci
npm run vercel:prepare
vercel login
vercel link --cwd .atlas/vercel-app
```

Choose a new project under the intended Vercel account. Use the Other framework preset and default build settings. Choose a stable production domain in the Vercel dashboard. Use only the generated directory `.atlas/vercel-app` as your deployment root. It contains the bundled function and route configuration. The adjacent `.atlas/vercel-private` directory holds the installation key and activation code. Keep that directory out of version control and back it up separately. Running the preparation command again preserves these values.

## 2. Configure storage and access

Create a new, empty [Turso database](https://docs.turso.tech/sdk/ts/reference) and issue a token limited to that database with read and write access. In **Vercel → Project → Settings → Environment Variables**, set the following for **Production only**. Never share them with preview branches. Save credentials as sensitive values where supported.

| Variable | Value |
| --- | --- |
| `ATLAS_ORIGIN` | Exact production origin, for example `https://atlas.example.com` with no trailing slash |
| `ATLAS_KEY` | Contents of `.atlas/vercel-private/atlas.key` |
| `ATLAS_ACTIVATION_CODE` | Contents of `.atlas/vercel-private/activation.txt` |
| `TURSO_DATABASE_URL` | Database URL beginning with `libsql://` and ending in `.turso.io` |
| `TURSO_AUTH_TOKEN` | Scoped database token |

Copy file contents without trailing spaces or newlines. Never put secrets in `vercel.json`, query strings, screenshots or shell history. Keep credentials under the operator’s control.

## 3. Deploy and verify

```sh
vercel --cwd .atlas/vercel-app --prod
```

1. Visit the exact production origin. Other origins are rejected. Use the one-time activation code and set a long unique password.
2. Visit `/release.json` and check the runtime is **Vercel + libSQL**. With an unsigned browser, check `/app.js` returns 401.
3. Create a test page, an attachment and a database. Refresh, sign out, sign in and compare. Try the [sample import](notion.md) and [agent read test](agents.md).
4. Redeploy the same function and check that all test data persists. Verify database backups and a restore before a real cutover.

Keep the exact deployment origin, installation key, database and Vercel project when upgrading. Use a new source checkout with the same private configuration and project link. If changing hosts, plan a database migration separately.

## Constraints

- Use small payloads. The adapter rejects requests with a declared body above 4,000,000 bytes. Vercel and Turso enforce additional [function limits](https://vercel.com/docs/functions/limitations) and database limits. A large snapshot can exceed the response budget even if each attachment is small.
- Login throttling shares one source bucket across visitors on this path. Atlas ignores Cloudflare-specific forwarded IP headers on Vercel.
- Control access to Vercel logs. URLs can contain file names and object identifiers. Do not enable request body or credential logging.
- If the origin, account or database is uncertain, stop before activation. A 503 may indicate missing credentials, a nonempty unrelated database or mismatched installation key. Never point a fresh installation at an existing workspace to resolve an error.
