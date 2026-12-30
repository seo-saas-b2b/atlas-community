# Security policy

Atlas Community 0.2.x is an early single-owner release. Fixes target the latest source revision. It has not had an independent security audit. Run it first with non-sensitive data.

Read the [release security review](docs/security-review.md) for the controls checked, limits and remaining work.

## Reporting an issue

Use **Security → Report a vulnerability** on the repository when private reporting is enabled. If it is unavailable, contact the maintainer privately through their profile and request a secure reporting channel. Do not put credentials, private URLs, database exports, live customer data or vulnerability details into a public issue.

Include the version, environment, expected behavior, observed impact and a minimal reproduction with fictional data. Only test installations that you own or have permission to assess.

## Operator checklist

- Give each installation a separate application and database. Keep the remote service on its exact HTTPS origin. Do not expose the loopback development server to the network.
- Use a unique owner password. Set up [account recovery](docs/account.md) before you need it. Keep the recovery code, installation key and [backups](docs/backup.md) in separate protected locations. There is no email reset.
- Keep `.atlas/` private. It contains keys, generated deployment configuration and possibly local data. Do not upload archives made by compressing a working directory.
- Treat SQL exports as confidential. They may contain documents, files, password verifiers, sessions, API grants and provider credentials. Retain the matching installation key.
- Prefer read-only, short-lived, page-specific tokens. Revoke them when work ends. Do not store them in browser scripts, URLs, source files, screenshots or issue reports.
- Treat unfinished imports as private data. Use **Import from Notion → Unfinished imports** to discard an abandoned job. Token revocation alone preserves staged items so you can resume.
- Review [external data flows](docs/architecture.md) before enabling assistants or external media. Use fictional data in public demos.
- Verify restores before relying on backups. Revocation of sessions and grants may need to be repeated after a restore.

## Maintainers

Enable private vulnerability reporting and branch protection before opening a public repository. Review dependency updates with `npm run check` and `npm run test:browser`. The included checks are regression tests and basic packaging checks. They do not prove the absence of security issues.
