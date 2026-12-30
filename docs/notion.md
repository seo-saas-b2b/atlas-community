# Import from Notion

[README](../README.md) · [Agent access](agents.md)

As the owner, open **Settings → Import from Notion** or use the first-run Home shortcut. Each import creates a separate private workspace. Existing workspaces stay unchanged. Notion memberships, access rules and sharing settings stay in Notion. Atlas sends no invitations.

| Choose | Best for | What reaches Atlas |
| --- | --- | --- |
| **Choose a ZIP** or **Choose an extracted folder** | Pages, nested folders, CSV records and attachments | Selected pages and referenced local files after you start the import |
| **Use an MCP client** | A selected set of pages and typed database properties | Content sent by your agent for review. Attachments remain links or labels. |

Both methods produce a snapshot. Later changes in Notion do not sync.

## Try a fictional project

Run `npm run example` from the repository root. It creates `.atlas/example.zip` without a Notion account. If your file picker hides dot folders, copy the ZIP to a visible folder.

1. Choose the ZIP and name the workspace **Example Studio**.
2. Keep **Studio** selected, clear **Internal notes** and enable **Create teamspaces from top-level folders**.
3. Choose **Preview import**. Expect **4 pages**, including **1 database**, **3 rows**, **1 file**, **1 teamspace** and no skipped or missing items. The five planned changes are four pages and one upload.
4. Choose **Start import**, then **Open workspace**. Open **Campaign brief** and follow the links to **Creative checklist**, **Launch tracker** and **Approved copy**. Open the **Review landing page** record to inspect its checklist. **Internal notes** should be absent.

## Import your own export

In Notion, [export the source](https://www.notion.com/help/export-your-content) as **Markdown & CSV**. Include subpages, files and images. Keep the directory structure and filenames intact. Use a current browser to select the ZIP, or choose the extracted directory if your browser offers folder selection.

**Atlas parses the entire export locally before selection.** If it exceeds a reading limit, export smaller sections in Notion first.

1. Name the workspace. All top-level items start selected. To select a subset, use **Clear visible** before filtering. The filter alone does not change the selection.
2. Select the roots you need. Their descendants are included. Optionally create private teamspaces from top-level folders.
3. Choose **Preview import**. Check counts, missing files and links outside your selection. Some warnings concern the whole export. Use **Back** to adjust the selection before uploading.
4. Choose **Start import** and keep the window open. Atlas stages pages and files, checks the structure and compares counts with the preview before creating the workspace.

CSV types are inferred. A valid `_all.csv` takes precedence over its matching filtered CSV. A uniquely matched record page becomes the row body. Blank files, unreferenced attachments and unreadable tables can be skipped. Review the warnings even after a successful import.

### Resume or discard

- **Pause** stops at a checkpoint. Choose **Resume**, or **Retry** after an interruption.
- After closing, reselect the same export, workspace name, roots and teamspace setting. Preview and start again. Atlas reuses matching checkpoints. Replaying a completed import checks the existing result and preserves subsequent edits.
- To abandon either method, choose **Unfinished imports → Discard** and confirm. This deletes the unfinished job, its staged data, files and token. It cannot remove a completed workspace.

## Import through an MCP client

A trusted client connects to both servers and transfers the content. The Atlas token cannot restrict its separate Notion permissions.

1. [Connect Notion](https://developers.notion.com/guides/mcp/get-started-with-mcp) in the client. Check the [available Notion tools](https://developers.notion.com/guides/mcp/mcp-supported-tools). Limit source access and enable only the reads needed where possible.
2. In Atlas, choose **Use an MCP client**, enter a workspace name and choose **Create connection**. Add the displayed `/v1/mcp` URL to the same client using HTTP POST with JSON responses. Save the 24-hour import token as a bearer credential in its secret store. Keep it out of prompts and URLs. Ordinary Atlas workspace tokens cannot run these four import tools.
3. Choose **Copy instructions**. Specify the allowed pages and forbid Notion writes or invitations. The agent calls `notion_status`, then `notion_stage` in batches. Staging stores data on Atlas before approval. Compare `notion_preview` counts and warnings with Notion.
4. **In Atlas**, choose **Refresh status → Review and approve**. Check page titles and record counts, then choose **Approve this batch**. This approves the exact preview receipt. A chat confirmation alone cannot authorize the import.
5. The agent must call `notion_preview` again. Only when `ownerApproved` is `true` may it send the returned `receipt` to `notion_commit`. New items or a replacement token require fresh review. Check `notion_status`, refresh Atlas, open the workspace and revoke the import token.

Resume from **Use an MCP client → Previous connections**. **Replace token** invalidates the old token and preserves staged items. Check `sourceIds` in `notion_status` and continue with missing items. Identical retries are safe. Changed content under the same ID requires a fresh import. **Revoke token** stops access and preserves the data.

### Typed example

For `notion_stage`, use source UUIDs. Declare the schema once. Give each row its database ID as `parent` and key values by property ID.

```json
{
  "items": [
    {
      "id": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "type": "database",
      "title": "Launch tracker",
      "teamspace": "Studio",
      "properties": [
        { "id": "hours", "name": "Hours", "type": "number" },
        { "id": "ready", "name": "Approved", "type": "checkbox" },
        { "id": "channels", "name": "Channels", "type": "multi_select" }
      ]
    },
    {
      "id": "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
      "type": "row",
      "parent": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
      "title": "Review landing page",
      "values": { "hours": 3, "ready": false, "channels": ["Web", "Email"] },
      "content": "Check the **headline** against the approved brief."
    }
  ]
}
```

MCP transfers formulas, rollups, relations, unique IDs and file properties as display snapshots. Send people as display names and omit temporary file URLs. Dates retain local minute precision. Complex blocks can flatten or disappear. Pages nested under records move under the containing database.

## Limits and verification

| Stage | Limits |
| --- | --- |
| ZIP or folder | 50 MiB compressed ZIP, 100 MiB extracted, 3,000 entries, 25 MB per file, 60 path components. Use UTF-8 and an unencrypted, single-volume ZIP without ZIP64. |
| Local conversion | 11.5 MB of source text and 11.5 MB of converted page data. Each selected page, including its database rows, must fit in 950 KB. |
| Each CSV | 1 MiB, 100 columns, 1,000 data rows, 50,000 data cells and 20,000 characters per cell |
| Each MCP staging call | 1–10 items, 800,000 bytes of normalized arguments, 850,000 bytes for the HTTP body. Up to 200,000 content characters per item and 100 properties per database. |
| Each import | 8,000 staged items and 11.5 MB of staged JSON, with attachment bytes stored separately. Final workspace JSON must fit in 12 MB. Hosting limits can be lower. |

**Import verified** means Atlas checked the saved workspace snapshot and access rules against the import hashes and counted upload records. Archive imports also compare preview counts and check file bytes during upload. **Verify again** checks the saved state without downloading every attachment again. Later edits can produce a difference.

Atlas cannot detect everything omitted by an export or agent. Before retiring the original, spot-check pages, dates, links, downloads and row bodies against Notion. Review access and rebuild views, formulas or relations as needed.
