# Check a restored D1 backup

Use this check after restoring a trusted Atlas export into an isolated SQLite file. The command opens the restored copy read-only. It never connects to Cloudflare, executes an SQL export or starts the application.

## Prepare a copy

1. Keep the original backup and installation key in separate protected locations.
2. Follow the [Cloudflare recovery guide](deploy.md) for a hosted drill. For this offline check, use an isolated, standalone SQLite copy with the same schema and data. Only open files from a trusted source.
3. Close all database connections and finish checkpointing the copy. A file with an adjacent `-wal` or `-shm` file will be rejected. Never discard those files to force the check.
4. From the project root, run the first command with Node.js 24.15 or later. To compare with an earlier verified copy, run the second command instead.

```sh
npm run d1:verify -- /private/disposable/restored.sqlite
npm run d1:verify -- /private/disposable/restored.sqlite --baseline /private/disposable/earlier.sqlite
```

## Read the result

The report contains counts only. Keep it private because the totals reveal operational volumes.

| Exit code | Meaning | Next step |
| --- | --- | --- |
| 0 | All current checks passed and no tracked count fell. | Test sign-in, a sample document, permissions, history, file downloads and revocation in isolation. |
| 1 | Inconsistent data or a reduction from the supplied baseline. | Investigate the reported counts before any cutover. A planned deletion can also explain a decrease. |
| 2 | Verification could not finish. | Check the file, permissions, database schema and command arguments. |

The checker verifies SQLite integrity, declared foreign keys, chunk order, encoding, lengths and gzip decompression. It checks active snapshot JSON, unique page IDs, referenced history objects, owner membership, access list structure, selected team and user references, and the media objects associated with uploads. An empty installation or a workspace without an owner fails.

With `--baseline`, a reduction in workspaces, owners, members, pages, encrypted placeholders, saved encrypted records, database records, uploads or valid stored media fails the check. Compare against a copy that has passed on its own. Errors in the baseline appear in the report but do not independently change the exit code. Orphan parts are informational.

Encrypted pages are counted separately from their saved records. The checker verifies the workspace and page reference, revision, nonce and ciphertext format. A newly created page can have no saved record. Use a baseline to detect a drop in saved records. To verify a key and the actual content, unlock a sample page in an isolated restore. Never provide keys to this command.

## Limits

Matching counts cannot establish content identity, backup freshness or authenticity. This check covers selected references and structural rules. It cannot confirm every permission, the contents of an attachment, external storage or actual application startup. The checker processes one object at a time and rejects objects larger than 25,000,000 bytes after decompression. A valid compressed object can exceed this offline limit. Retain the original export and dispose of test copies following your retention policy.
