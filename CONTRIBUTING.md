# Contributing to Atlas

Start with a small workflow you can demonstrate using fictional data. For a behavior change, describe who needs it and what should happen when a user lacks access. Discuss schema changes or identity providers in an issue before implementing them.

1. Fork the repository, create a branch, install Node.js 24 and run `npm ci`.
2. Run `npm run dev`. Use the activation file generated for your local workspace.
3. Add a regression test next to the affected module. For an interface change, check narrow screens, keyboard navigation, both themes and the three languages.
4. Run `npm run check` and the [Chromium checks](README.md#test-a-connection). For deployment-related changes, also run the [dry run](docs/deploy.md).
5. Open a pull request with the steps you used to verify it. Use fictional data in any screenshots.

## Project conventions

- Keep localization in the existing dictionaries. English is the default.
- Put permission checks on the server. Hiding an action in the UI is insufficient.
- Keep REST and MCP on their shared schema. Test denied requests as well as successful ones.
- Keep test fixtures synthetic. `scripts/fixtures/` contains schema-only SQL for compatibility tests.
- Update the deployment guide for any change to the install process or data format.
- Keep the original copyright notices for third-party code. By submitting work, you agree to distribute your contribution under the project’s MIT license.

## Release checklist

Update the package version and lockfile, release constant, header and build label together. Update the changelog. Run the tests from a clean checkout. Confirm that Git tracks no secrets, generated assets, private data or installation-specific configuration. Review `git ls-files` before tagging. Build source distributions with `git archive` from the reviewed commit.
