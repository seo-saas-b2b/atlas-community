# Security policy

Atlas Community 0.12.1 supports one owner and individually authenticated members. Fixes target the latest source revision. The project has not had an independent security audit. Start with fictional data and verify the deployment and restore process on your own infrastructure.

Configure [privacy controls](docs/privacy.md) before enabling external services. Read the [release security review](docs/security-review.md) for the controls checked, limits and remaining work.

## Reporting an issue

Use **Security → Report a vulnerability** on the repository when private reporting is enabled. If it is unavailable, contact the maintainer privately through their profile and request a secure reporting channel. Do not put credentials, private URLs, database exports, live customer data or vulnerability details into a public issue.

Include the version, environment, expected behavior, observed impact and a minimal reproduction with fictional data. Only test installations that you own or have permission to assess.

## Operator checklist

- Explain the [encrypted vault](docs/vault.md) before onboarding. Keep vault passphrases separate from login credentials. Account recovery cannot recover a lost vault passphrase. Review encrypted exports with departing members.

- Give each installation a separate application and database. Keep the remote service on its exact HTTPS origin. Do not expose the loopback development server to the network.
- Use a unique password for each account and enable [two-step verification](docs/account.md) for the owner and each member. Enrollment is optional per person. Protect the QR code and manual setup key as credentials.
- Keep the owner recovery code, installation key, authenticator backup and [database backup](docs/backup.md) in separate protected locations. Replace the recovery code after changing the owner password. There is no email reset.
- Verify recipients before delivering invitation codes privately. Atlas sends no email. A code plus the invited address can activate a new member account. Revoke unused invitations and check page and teamspace permissions when changing roles.
- Remove departing members from all workspaces. Removing the last membership deletes their credentials. Review any live integrations that could still expose data.
- Keep `.atlas/` private. It contains keys, generated deployment configuration and possibly local data. Do not upload archives made by compressing a working directory.
- Keep [page keys](docs/sealed-pages.md) separate from backup keys and browser sessions. Account recovery cannot restore a page key.
- Treat SQL exports as confidential. They may contain documents, files, password verifiers, encrypted authenticator secrets, sessions, invitations, API grants and provider credentials. Retain the matching installation key.
- Prefer read-only, short-lived, page-specific tokens. Revoke them when work ends. Do not store them in browser scripts, URLs, source files, screenshots or issue reports.
- Treat unfinished imports as private data. Use **Import from Notion → Unfinished imports** to discard an abandoned job. Token revocation alone preserves staged items so you can resume.
- Review [external data flows](docs/architecture.md) before enabling assistants or external media. Use fictional data in public demos.
- Verify restores before relying on backups. A verified Node snapshot retains active authenticators and memberships. Review access in isolation before routing traffic. Raw exports can also restore old sessions, invitations and agent grants.

## Maintainers

Enable private vulnerability reporting and branch protection before opening a public repository. Review dependency updates with `npm run check` and `npm run test:browser`. The included checks are regression tests and basic packaging checks. They do not prove the absence of security issues.
