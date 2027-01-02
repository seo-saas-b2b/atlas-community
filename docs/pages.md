# Deploy to Cloudflare Pages with D1

Use this route for an independent Atlas installation from the Cloudflare dashboard. The project needs one empty D1 database. The advanced-mode Worker serves the entire app. For automated deployment with Wrangler, use the [Workers guide](deploy.md).

## Create the installation

1. Extract the source archive and install Node.js 24.15 or a newer 24.x with npm. From the project root, run the following commands.

```sh
npm ci
npm run check
npm run pages:prepare -- --init
```

2. Store the generated `.atlas/pages-private/` directory offline in protected storage. Keep it separate from source and database exports. The initialization step refuses to replace existing credentials.
3. In Cloudflare, create a **D1 database** with a new name. In **Workers & Pages**, create a **Pages** project using **Direct Upload**. Note its exact production address.
4. Open the new project's **Settings** and select **Production**. Add the values below. Use the contents of the two private files without surrounding spaces or line breaks.

| Type | Name | Value |
| --- | --- | --- |
| D1 binding | `DB` | The new empty D1 database |
| Text | `ATLAS_ORIGIN` | Exact production origin, for example `https://my-atlas.pages.dev` with no trailing slash |
| Secret | `ATLAS_KEY` | Contents of `.atlas/pages-private/atlas.key` |
| Secret | `ATLAS_ACTIVATION_CODE` | Contents of `.atlas/pages-private/activation.txt` |

5. Upload only `dist/atlas-pages-v0.12.0.zip` as a production deployment. Check that the dashboard recognizes `_worker.js`. A deployment created before configuration needs another upload after saving the bindings. Keep preview environments separate. Only the exact production origin serves the application.
6. Visit `/release.json` at that origin and verify the version. Open the site and choose your private activation file. Set a unique password. Follow the [account guide](account.md) to enable two-step verification and protect your recovery code.
7. Test a new page, file access, a scoped agent and a [D1 restore](deploy.md) with disposable data before adding client records. A successful visit to the login page verifies only the initial deployment.

## Update

Back up D1 and keep the original private configuration. In a clean checkout of the next release, run `npm ci`, `npm run check` and `npm run pages:prepare`. Keep the existing binding, key, activation secret and production URL. Verify the last live deployment before uploading to avoid replacing a newer version.

## Optional public release page

Maintainers can use `npm run pages:prepare -- --with-source` after [preparing a tagged release](releases.md). This explicitly publishes a landing page at `/community/` with the reviewed source archive, checksum, license, security notes and fictional ZIP example. Review all source and the generated manifest before publication. This mode is for the public Community project. It excludes the static release path from application routing. The default private build omits these assets.

References include [Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/), [advanced mode](https://developers.cloudflare.com/pages/functions/advanced-mode/) and [bindings](https://developers.cloudflare.com/pages/functions/bindings/).
