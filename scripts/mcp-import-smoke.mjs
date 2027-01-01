// Run from smoke.mjs against the compiled Worker with a throwaway D1 instance.
// No Notion connection, bearer token or customer data leaves this test runtime.
import assert from "node:assert/strict";

export async function checkMcpImport({
  api,
  request,
  json,
  mcp,
  auth,
  reader,
  checkGrant,
}) {
  const account = () => json("/api/me", {}, auth);
  const original = await api("load");
  const priorIds = (await account()).workspaces.map((w) => w.id);
  const list = { jsonrpc: "2.0", method: "tools/list", id: 9 };
  const toolNames = async (headers) =>
    (await json("/v1/mcp", list, headers)).result.tools
      .map((t) => t.name)
      .sort();
  const rejected = async (headers, name, args = {}) => {
    const response = await json(
      "/v1/mcp",
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: { name, arguments: args },
      },
      headers,
    );
    assert.equal(
      response.result?.isError,
      true,
      name + " should return a tool error",
    );
  };
  const pageId = "a".repeat(32),
    dbId = "b".repeat(32),
    rowId = "c".repeat(32);
  const page = {
    id: pageId,
    title: "Release notes",
    type: "page",
    teamspace: "Product",
    content:
      '<content>\n# Launch\n<todo checked="true"><b>Publish</b></todo>\n[Tracker](https://www.notion.so/' +
      dbId +
      ")\n</content>",
  };
  const table = {
    id: dbId,
    parent: pageId,
    type: "database",
    title: "Tracker",
    properties: [
      {
        id: "phase",
        name: "Status",
        type: "status",
        options: [{ name: "Delivered", color: "green", done: true }],
      },
      { id: "count", name: "Count", type: "number" },
      { id: "check", name: "Checked", type: "checkbox" },
    ],
  };
  const record = {
    id: rowId,
    parent: dbId,
    type: "row",
    title: "Documentation",
    values: { phase: "Delivered", count: 0, check: false },
    content: '<p color="blue_bg"><i>Notes</i></p>',
  };

  // Ordinary workspace tokens cannot create an import or invoke migration tools.
  assert.ok(!(await toolNames(reader)).some((x) => x.startsWith("notion_")));
  await rejected(reader, "notion_stage", { items: [page] });
  await request(
    "/api/importStart",
    { name: "Unauthorized", mode: "mcp" },
    reader,
    401,
  );
  const job = await api("importStart", {
    name: "Sample migration",
    mode: "mcp",
  });
  const workspaceId = job.workspaceId;
  assert.ok(workspaceId && !priorIds.includes(workspaceId));
  const bearer = ({ token }) => ({ authorization: "Bearer " + token });
  const initial = bearer(job);
  const scope = await checkGrant(job.token);
  assert.equal(scope.readTools, 2);
  assert.equal(scope.writeTools, 2);
  assert.deepEqual(await toolNames(initial), [
    "notion_commit",
    "notion_preview",
    "notion_stage",
    "notion_status",
  ]);
  await rejected(initial, "list_pages");
  await rejected(initial, "update_page", { id: "home", title: "Rejected" });
  await request("/api/load", { id: original.id }, initial, 401);
  await rejected(initial, "notion_stage", { items: [{ ...page, acl: {} }] });
  await rejected(initial, "notion_stage", {
    items: [page],
    workspaceId: original.id,
  });
  const held = await mcp(initial, "notion_stage", { items: [table] });
  assert.equal(held.added, 1);
  await rejected(initial, "notion_preview");
  const status = await mcp(initial, "notion_status");
  assert.equal(status.complete, false);
  assert.deepEqual(status.sourceIds, [dbId]);

  // Rotation must not lose the saved batch. An identical retry is a no-op.
  const active = bearer(await api("importRotate", { workspaceId }));
  await request("/v1/mcp", list, initial, 401);
  const retry = await mcp(active, "notion_stage", { items: [table, page] });
  assert.equal(retry.added, 1);
  assert.equal(retry.skipped, 1);
  await rejected(active, "notion_stage", {
    items: [{ ...page, title: "Changed" }],
  });
  const before = await mcp(active, "notion_preview");
  assert.equal(before.counts.rows, 0);
  assert.match(before.receipt, /^[a-f0-9]{64}$/);
  assert.equal(
    (await mcp(active, "notion_stage", { items: [record] })).staged,
    3,
  );
  await rejected(active, "notion_commit", { receipt: before.receipt });
  assert.deepEqual(
    (await account()).workspaces.map((w) => w.id),
    priorIds,
  );
  const result = await mcp(active, "notion_preview");
  assert.notEqual(result.receipt, before.receipt);
  assert.deepEqual(result.counts, {
    pages: 2,
    databases: 1,
    rows: 1,
    teamspaces: 1,
    media: 0,
  });
  assert.equal((await mcp(active, "notion_preview")).receipt, result.receipt);

  const commit = () =>
    mcp(active, "notion_commit", { receipt: result.receipt });
  await rejected(active, "notion_commit", { receipt: result.receipt });
  const ownerReview = await api("importReview", { workspaceId });
  assert.equal(ownerReview.ownerApproved, false);
  assert.equal(ownerReview.names.length, 2);
  assert.equal(ownerReview.receipt, result.receipt);
  await api("importApprove", { workspaceId, receipt: before.receipt }, 409);
  await api("importApprove", { workspaceId, receipt: ownerReview.receipt });
  assert.equal((await mcp(active, "notion_preview")).ownerApproved, true);
  const imported = await commit();
  assert.ok(imported.complete && imported.verified);
  assert.equal(imported.workspaceId, workspaceId);
  assert.equal((await commit()).workspaceId, workspaceId);
  await rejected(active, "notion_stage", { items: [page] });
  assert.deepEqual(
    (await account()).workspaces.map((w) => w.id),
    [...priorIds, workspaceId],
  );
  const final = await mcp(active, "notion_status");
  assert.ok(final.complete && final.verified);
  assert.equal(final.staged, 3);
  assert.equal((await api("importStatus", { workspaceId })).verified, true);
  const current = await api("load", { id: workspaceId });
  assert.equal(current.role, "owner");
  assert.equal(current.members.length, 1);
  assert.equal(current.teams.length, 1);
  const team = current.teams[0];
  assert.equal(team.name, "Product");
  assert.equal(team.visibility, "private");
  assert.deepEqual(team.members, [
    { userId: current.members[0].id, role: "manager" },
  ]);
  const home = current.data.pages.find((p) => p.id === "notion-" + pageId);
  const database = current.data.pages.find((p) => p.id === "notion-" + dbId);
  assert.deepEqual(current.teamPages[team.id], [home.id]);
  assert.match(
    home.html,
    /<input type="checkbox" checked disabled><b>Publish<\/b>/,
  );
  assert.ok(home.html.includes('href="#page=' + database.id + '"'));
  assert.equal(database.parent, home.id);
  assert.equal(database.db.rows.length, 1);
  const row = database.db.rows[0];
  assert.equal(row.id, "notion-" + rowId);
  assert.equal(row.status, "Delivered");
  assert.equal(row[database.db.properties[1].id], 0);
  assert.equal(row[database.db.properties[2].id], false);
  assert.equal(row.notesHTML, '<p data-bg="blue"><i>Notes</i></p>');
  await api("importRevoke", { workspaceId });
  await request("/v1/mcp", list, active, 401);
  await api("importRotate", { workspaceId }, 409);
  assert.equal((await api("importStatus", { workspaceId })).revoked, true);
  await api("importDiscard", { workspaceId }, 409);
  const discarded = await api("importStart", {
    mode: "mcp",
    name: "Unfinished",
  });
  await mcp(bearer(discarded), "notion_stage", { items: [page] });
  assert.ok(
    (await api("importUnfinished")).some(
      (x) => x.workspaceId === discarded.workspaceId,
    ),
  );
  await api("importDiscard", { workspaceId: discarded.workspaceId });
  await request("/v1/mcp", list, bearer(discarded), 401);
  await api("importStatus", { workspaceId: discarded.workspaceId }, 404);
  const unchanged = await api("load");
  assert.equal(unchanged.version, original.version);
  assert.deepEqual(unchanged.data, original.data);
  console.log(
    "OK · MCP import scope, checkpoint, rotation, stale preview, duplicate protection, private teamspace, typed rows and revocation",
  );
}
