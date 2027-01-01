# Releasing Atlas Community

[README](../README.md) · [Contributing](../CONTRIBUTING.md) · [Changelog](../CHANGELOG.md) · [Deployment](deploy.md)

Keep one canonical GitHub repository for the application. Review changes in pull requests against `main` and give each stable release an immutable Git tag. Each installation chooses when to adopt a release. Record its installed tag and checksum in a private operations log.

Tenant data, credentials, DNS, access rules, backups and hosting configuration belong to the installation. Keep them out of source, Git history, issues, screenshots and Actions artifacts. Use a clean checkout for release engineering and separate working directories for installations. Test with synthetic workspaces only.

## Set up the repository

- Require reviews and passing checks on `main`. Restrict changes to `.github/workflows/` to trusted reviewers. Protect `v*` tags against deletion, updates and creation by unauthorized users. A tag selects the workflow code that will run.
- Allow GitHub Actions to create releases with the repository token. The verification job uses read-only repository access. Only the publish job requests `contents: write`. It downloads the reviewed bundle by ID, checks its integrity and runs the GitHub CLI without checking out or executing the application.
- For approval before publication, configure a GitHub environment named `release` with required reviewers, prevent self-review where available and restrict it to release tags. Leave its secrets empty. **Without an approval rule, a valid tag publishes automatically.** No customer deployment runs in this workflow.
- Configure a public Git identity in this checkout. Replace both example values with your chosen public name and the exact no-reply address shown in your GitHub email settings.

```sh
git config --local user.name "Example Contributor"
git config --local user.email "YOUR_VERIFIED_GITHUB_NOREPLY_ADDRESS"
git config --local pull.ff only
git config --local push.default simple
git config --local fetch.prune true
git remote -v
```

Confirm `origin` points to the canonical repository. Never embed credentials in a remote URL. Keep the output private if it contains account information.

## Write changes for readers

Use English [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) with a short, imperative summary. The squash-merge title becomes the public subject. Explain the effect on users, any migration and how to roll back in the changelog.

```text
feat(editor): add keyboard navigation to table cells
fix(import): preserve nested page links
docs(setup): explain how to restore a backup
feat(api)!: require a workspace on write requests
```

Use `!` for a breaking change and explain the migration in the commit body under `BREAKING CHANGE:`. Release notes use the exact English changelog section followed by non-merge commit subjects and abbreviated commit IDs since the highest lower stable tag reachable from the selected commit. The first release includes all non-merge subjects. The generator omits suspicious subjects and leaves out commit bodies, author details and tag messages. Review the whole Git history before making it public. A filtered release note cannot clean past commits.

## Prepare a version

1. Choose a stable [semantic version](https://semver.org/). After 1.0, use a patch for compatible fixes, a minor for compatible features and a major for breaking changes. During 0.x, flag incompatible changes explicitly in a new minor release. The workflow accepts only `vX.Y.Z` without leading zeros, prerelease suffixes or build metadata.
2. On a release branch, set the version with `npm version 0.2.0 --no-git-tag-version`, replacing the example with the next version. Check `package.json`, both root version fields in `package-lock.json` and the `release` constant in `worker/agent_contract.mjs`. Check the displayed version and Worker build label together.
3. Add exactly one nonempty heading such as `## 0.2.0` or `## [0.2.0] - 2026-02-01` to [CHANGELOG.md](../CHANGELOG.md). Reserve level-two headings for releases and use level three inside a section.
4. Run `npm ci` and `npm run check`. Review `git ls-files` for unwanted files, open a pull request and merge it after validation.

## Publish from GitHub

From a phone or desktop, open **Actions → Release Atlas Community → Run workflow** on the repository. Select **main** and enter the new version including the `v` prefix. Leave the commit field empty to release the selected revision of `main`. To package an already reviewed commit, enter its full 40-character ID. The workflow accepts an earlier commit only if the changes since then are confined to this guide and the release workflow.

The verification job checks out that exact commit, prepares a temporary local tag and runs all checks. After any configured environment approvals, the publishing job creates a new lightweight tag and a release. This route needs permission for `main` to use the `release` environment. If the environment only accepts tags or you require signed tags, use the Git route below. Never run both routes for the same version. Publication does not update a hosted workspace.

## Review and publish with Git

Use a full clone with Git and Node.js 24. From a clean checkout, prepare the release locally before pushing a tag.

```sh
git switch main
git fetch origin --tags
git pull --ff-only origin main
git status --short
npm ci
npm run check
node_modules/.bin/playwright-core install chromium webkit --only-shell
npm run test:browser
ATLAS_TEST_BROWSER=webkit npm run test:browser
tag="v$(node -p 'require("./package.json").version')"
git tag -a "$tag" -m "Atlas Community $tag"
npm run release:prepare -- "$tag"
(
  cd "dist/releases/$tag"
  cat release-notes.md
  unzip -l "atlas-community-$tag.zip"
  sha256sum --check SHA256SUMS
)
```

Use `git tag -s` for a signed tag if configured. On macOS, `shasum -a 256 -c SHA256SUMS` also verifies the files. Preparation requires the exact tagged checkout, a commit reachable from `origin/main` and a matching Worker built by the checks. In a standalone test repository without `origin` it checks local `main`. An existing output directory stops preparation. Preserve the prior output and use a clean checkout for a repeat build.

After reviewing every file and the notes, push only the intended tag.

```sh
git push origin "refs/tags/$tag"
```

In GitHub Actions, open **Release Atlas Community**. The verification summary links to a seven-day review artifact and records its SHA-256 digest. If reviewer approval is enabled, download the artifact before approving, compare the downloaded archive digest with that summary, extract it into an empty directory, inspect `release-notes.md` and verify `SHA256SUMS`. Review the tagged source and Worker version. Stop if anything is unexpected.

The publish job checks the tag object again and refuses an existing release. It attaches three files and uses `release-notes.md` as the release description.

| Asset | Purpose |
| --- | --- |
| `atlas-community-vX.Y.Z.zip` | Tracked files from `git archive` at the reviewed commit. Use for fresh installs and source builds. |
| `atlas-worker.mjs` | The tested, generic Cloudflare Worker for an already configured, compatible installation. |
| `SHA256SUMS` | SHA-256 checksums for both attached files. These checksums do not cover GitHub's automatically generated source archives. |

If validation fails, inspect the failed step. Retry a transient failure on the same commit only after confirming that no release or partial draft exists. For a code or packaging correction, prepare a new version. Never force-push a published tag or replace release assets.

## Adopt a release privately

Verify the trusted repository and exact tag, download both named assets and `SHA256SUMS` into an empty directory and run `sha256sum --check SHA256SUMS`. Compare the hashes with the verification summary when available. Checksums detect corruption. They cannot establish publisher identity on their own.

For a new installation, follow the [deployment guide](deploy.md) from the source ZIP. For an existing compatible Cloudflare installation, review migration requirements and back up D1, configuration and the previous code first. Use the verified `atlas-worker.mjs` with your existing private deployment tooling to update code only. Preserve the Worker name, routes, bindings, configured origin, installation key and other secrets. The bundle provisions no database or access credentials. Test against an isolated installation, then check `/release.json`, sign-in, a saved page and read-only agent access after rollout. Use the source upgrade path when bindings, schema preparation or runtime settings change.
