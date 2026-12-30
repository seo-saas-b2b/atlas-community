<img src="docs/atlas.svg" width="56" alt="Atlas">

# Atlas Community

**Keep project notes, tasks and an AI agent’s source material in one workspace. Choose exactly which page or database the agent can read.**

[Français](docs/fr.md) · [Cloudflare deployment](docs/deploy.md) · [Agent quickstart](docs/agents.md) · [Architecture](docs/architecture.md) · [Security](SECURITY.md)

**0.1.0 · MIT · Single owner · English, French and Spanish**

A client brief sits next to internal pricing. An assistant needs the brief to produce a summary. In Atlas, issue a seven-day read token for that one page, check the response and revoke it after delivery. A database token also includes its records. Other pages stay outside that token’s scope.

I built Atlas to use this workflow in agency work. This edition starts with a blank workspace, a separate owner account and storage under the operator’s control.

**Stefan Delaunay** · Creator of Atlas Community

## Run locally

Install **Node.js 24 LTS** and npm. From the project root, run

```sh
npm ci
npm run dev
```

1. Open [http://127.0.0.1:8787](http://127.0.0.1:8787). Use this exact address.
2. On the first visit, choose `.atlas/local/activation.txt` in the setup form or paste its contents. Set a unique password of at least 12 characters. In a macOS file picker, press **Command + Shift + .** to show hidden files.
3. On **Home**, start typing, create a database or connect an agent. The tips are separate from the page content.

Stop with Ctrl+C. Run `npm run dev` again to resume. The local Worker and database run in Miniflare. No Cloudflare account or AI key is required. Local data lives in `.atlas/local/`. Deleting it deletes the local installation. Never share your `.atlas` directory.

## Deploy your own instance

Use a fresh Cloudflare Worker name and a dedicated empty D1 database. The [deployment guide](docs/deploy.md) covers setup, dry run, deployment, backup and recovery. The supplied path targets a `workers.dev` hostname. D1 stores documents and attachments. No R2 bucket is required.

## What you can do

| Workflow | Included |
| --- | --- |
| Write a brief | Rich text, slash commands, nested checklists, columns, images, files, block copy and paste |
| Track delivery | Tables, boards, lists, calendars, galleries, templates, formulas, grouping, CSV and bulk changes |
| Find and recover work | Search, favorites, recent items, teamspace organization, page and record history |
| Connect an agent | 12 operations over MCP and REST, OpenAPI, expiring read scopes, revocation and version checks |
| Work across devices | Responsive editor, light and dark themes, English by default, French and Spanish in settings |

Gemini assistance and Unsplash search are optional. Review [data flows](docs/architecture.md) before enabling them.

## Test a connection

Choose **Settings → Agents & apps** in the account menu. Select a page, choose **Read**, then use the built-in read test. The [agent guide](docs/agents.md) includes a runnable MCP example and a REST request.

```sh
npm run check
```

This builds the Worker, tests the editor and API, starts a disposable D1 installation, activates a fictional owner, saves and reloads content, checks agent boundaries and restores a copy of the test database. It also checks the source tree for common packaging mistakes. No cloud credentials are used.

## Scope of this release

- One owner per installation. Teamspaces organize content. Member invitations, public links and public sign-up are disabled.
- A token for one page or database is read-only. Write access applies to an entire eligible workspace and requires an explicit choice.
- This is an early self-hosted release. It has no password reset by email, live multiplayer editing, automatic Notion synchronization or built-in scheduled backup.
- The deployment scripts support Cloudflare Workers and D1. A Docker or PostgreSQL distribution would require a separate adapter.
- Start with non-sensitive data. Review [security and limitations](SECURITY.md) before introducing client work.

## Contribute

See [CONTRIBUTING.md](CONTRIBUTING.md), the [roadmap](ROADMAP.md) and [release notes](CHANGELOG.md). The project uses the [MIT license](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for icon credits.
