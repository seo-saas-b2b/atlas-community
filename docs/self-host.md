# Run Atlas with Node.js and SQLite

[Overview](../README.md) · [Agent setup](agents.md) · [Security](../SECURITY.md)

Atlas runs as a single process with a local SQLite database. This path uses the same application bundle as the Cloudflare deployment. It needs one writable, persistent directory and no Cloudflare account. The application starts with one owner and an empty Home page. The owner can invite individual members to selected workspaces. Each installation has its own credentials, pages, media, grants and history.

Use a machine with local persistent storage. Keep one server process per data directory. SQLite operations run synchronously, so large imports can slow down other requests. This setup is intended for a single instance. It does not provide replication, automatic backups or failover.

## Start on your computer

Use an up-to-date Node.js 24 release, at least 24.15, with npm. From the project root run

```sh
npm ci
npm run build
npm run serve
```

Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Choose the generated `.atlas/server/activation.txt` file on the setup screen or paste its contents. Set a unique password and keep it in your password manager. The server removes the one-time file after successful activation. The code cannot reset the password.

Open **Settings → Security → Authenticator app** to enable two-step verification and save the owner recovery code. Use **Settings → Members → Invite** to create a private code for a collaborator. Atlas sends no invitation email. Each member can set up an authenticator under **Settings → Security → Authenticator app**. See [account setup and recovery](account.md). Use a separate browser profile and a fictional address to test access on loopback. For remote members, configure HTTPS first.

Stop with Ctrl+C. Run `npm run serve` again to reopen the same installation. The development emulator and this server use separate data directories.

## Host it under your domain

Use a dedicated operating system account and an HTTPS reverse proxy. The commands below assume a Linux host and a proxy running on the same host. Replace `atlas.example.com` with a domain you control. Point its DNS to your server and allow the proxy to accept HTTPS requests.

Build the app on the host or copy these three files from a trusted build, preserving their relative paths.

- `dist/worker.mjs`
- `scripts/serve.mjs`
- `scripts/sqlite.mjs`

No npm packages are needed at runtime. Start the server as the account that will own the workspace files.

```sh
export ATLAS_ORIGIN=https://atlas.example.com
export ATLAS_DATA_DIR="$HOME/.local/share/atlas/server"
node scripts/serve.mjs
```

The server listens on `127.0.0.1:8787`. Keep this port off the public network. The proxy must preserve the canonical Host, set `X-Forwarded-Proto` to `https` itself, and forward the original Origin header, cookies and authorization header. Disable caching for private responses. Allow request bodies up to 25,000,000 bytes for attachments. The server rejects requests for other hosts and refuses proxied traffic without the HTTPS marker.

For example, the following Caddyfile sends requests from a dedicated HTTPS hostname to Atlas.

```caddy
atlas.example.com {
    reverse_proxy 127.0.0.1:8787 {
        header_up Host atlas.example.com
        header_up X-Forwarded-Proto https
    }
}
```

Access the activation file over a private terminal on that host. Never serve the data directory as static files.

```sh
cat "$ATLAS_DATA_DIR/activation.txt"
```

Visit the HTTPS address in your browser and finish activation. Confirm that `/release.json` reports `Node.js + SQLite`. Open a private window and check that `/` shows sign-in and `/app.js` returns HTTP 401. Create a test page, attach a file and verify both after restarting the service.

### Run as a service

On a systemd host with an existing `atlas` user, install the three runtime files under `/opt/atlas`. For a fresh installation, this example uses `/var/lib/atlas/server`. To keep an existing instance, set `ATLAS_DATA_DIR` to its original location and ensure that the service account owns it. Check the absolute path to Node using `command -v node`.

```ini
[Unit]
Description=Atlas workspace
After=network.target

[Service]
Type=simple
User=atlas
WorkingDirectory=/opt/atlas
Environment=ATLAS_ORIGIN=https://atlas.example.com
Environment=ATLAS_DATA_DIR=/var/lib/atlas/server
StateDirectory=atlas
StateDirectoryMode=0700
ExecStart=/usr/bin/node scripts/serve.mjs
Restart=on-failure
TimeoutStopSec=130
UMask=0077
NoNewPrivileges=true
PrivateTmp=true
ProtectSystem=strict

[Install]
WantedBy=multi-user.target
```

Save the unit as `/etc/systemd/system/atlas.service`. Stop any foreground Atlas process on this port before starting the service.

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now atlas
sudo systemctl status atlas
```

## Docker Compose

This option includes the build step. Use a host with Docker Compose and the same HTTPS proxy configuration. Run these commands from the repository root.

```sh
export ATLAS_ORIGIN=https://atlas.example.com
docker compose up --build --detach
docker compose logs atlas
docker compose exec atlas cat /var/lib/atlas/server/activation.txt
```

The last command applies only before activation. Open the configured HTTPS address and enter the code. Keep the same Compose project name across updates so the service reuses its named volume.

The container runs as the `node` user with a read-only application filesystem. Its writable named volume mounts at `/var/lib/atlas`. Only `127.0.0.1:8787` is published on the host. Atlas listens on all interfaces inside the container to allow Docker port mapping. Keep the container isolated from untrusted networks and never expose its internal HTTP port directly.

## Configuration

| Variable | Behavior |
| --- | --- |
| `ATLAS_PORT` | Internal HTTP port, default `8787`. Adjust the reverse proxy and any Docker port mapping if changed. |
| `ATLAS_ORIGIN` | Exact public HTTPS origin with no path or trailing slash. Local Node runs default to `http://127.0.0.1:8787` with the configured port. HTTP is accepted only for the loopback address or `localhost`. |
| `ATLAS_DATA_DIR` | Defaults to `.atlas/server` relative to the starting directory. Use an absolute path for services. |
| `ATLAS_OWNER_NAME` and `ATLAS_OWNER_EMAIL` | Optional owner profile values. Set these before first launch and keep them stable. The owner signs in through **Owner**. Members use their individual email addresses and passwords through **Member**. |
| `UNSPLASH_ACCESS_KEY` | Optional provider key for image search. Configure only when the instance should connect to that provider. |
| `ATLAS_CONTAINER` | The supplied image sets `1`. This permits an internal bind to `0.0.0.0` and requires an HTTPS origin. Leave unset outside an isolated container. |

The server ignores forwarded client IP headers. Users behind the same proxy share a source limit. Member sign-ins also have per-address limits. Keep the host clock accurate for authenticator codes. Exclude cookies, authorization headers, codes, setup keys and request bodies from proxy logs.

## Back up, upgrade and restore

For a standard Node installation, use the [verified backup and restore commands](backup.md). The snapshot retains member access and active encrypted authenticators. It excludes pending enrollment, browser sessions, invitations, recovery codes and agent credentials. Keep a protected copy of the corresponding `atlas.key` in a separate location. After restoring, sign in with the owner password and any authenticator in use at backup time. Review membership and [set up recovery again](account.md).

### Full volume copy for Compose or a manual rollback

Keep the entire data directory, including `atlas.sqlite`, any SQLite sidecar files and `atlas.key`. Protect the directory and backups as sensitive data. The installation key does not encrypt the entire SQLite database. Use encrypted storage and keep backups outside the checkout. Full directory copies can contain active owner and member sessions, recovery codes, pending invitations, encrypted authenticators and agent grants.

1. Stop the service and confirm that it has exited. Use `sudo systemctl stop atlas` for the unit above or `docker compose stop atlas` for Compose.
2. Copy the full directory into a fresh private backup destination. Preserve ownership and permissions. On Unix, Atlas expects a directory readable only by the service account with mode `0700`, and files with mode `0600`.
3. Build the new release, run `npm run check` in the source checkout and install the matching three files together. For Compose, run `docker compose up --build --detach`. Keep the previous release until you verify sign-in, a page, a representative attachment and agent access.
4. For recovery, stop Atlas and restore the complete backup into a **new empty directory**. Point the original release at that directory. Verify it privately before routing users to it. Review all accounts, sign out old sessions, replace the owner recovery code and revoke obsolete invitations and agent grants. An activated backup expects the previous password and any enrolled authenticator.

For example, with the Compose service stopped, use the following command on a POSIX host. Choose an encrypted backup location with enough free space. The helper container reads the existing volume and writes the archive to the host through standard output.

```sh
umask 077
docker compose run --rm --no-deps -T atlas tar -C /var/lib/atlas -cf - server > "$HOME/atlas-$(date +%Y%m%d-%H%M%S).tar"
```

To restore a Compose archive, use a fresh project name and empty volume. Keep the original volume intact. Set `ATLAS_ORIGIN` in the shell and replace the example archive path.

```sh
docker compose -p atlas-recovery build
docker compose -p atlas-recovery run --rm --no-deps -T atlas tar -C /var/lib/atlas -xf - < /private/atlas-backup.tar
```

Start the recovery project with `docker compose -p atlas-recovery up --detach` only when its loopback port is free and the proxy is restricted for testing. Avoid `docker compose down --volumes` on an installation you want to keep.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| HTTP 421 | The incoming Host must match `ATLAS_ORIGIN`, including any nonstandard port. |
| HTTP 403 | Check the browser origin and the proxy’s HTTPS marker. Use the exact configured URL. |
| HTTP 413 | Check the proxy body limit and Atlas’s file size limit. Split large imports by teamspace. |
| HTTP 429 | Wait for the login attempt window to expire. Requests from one proxy share the same limit. |
| Incomplete installation or key mismatch | Restore the matching data directory and key together. Keep the originals until recovery is verified. |
| Permission error | Use a dedicated directory owned by the account running Atlas. Check the volume mount and Unix permissions. |
| Empty Home page after moving servers | Check the absolute data directory and Compose project name before adding new data. |
