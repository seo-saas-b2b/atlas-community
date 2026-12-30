import assert from "node:assert/strict";
import test from "node:test";
import { agents } from "./agents.mjs";

function fixture() {
  const person = {
    name: "Alex",
    account: "private-profile",
    email: "private@example.test",
  };
  const row = {
    id: "card",
    title: "Sprint",
    notes: "Visible brief",
    assignee: person,
    status: "Open",
    stale: "private-alias",
    reviewer: JSON.stringify([person]),
    labels: [{ name: "Ready", metadata: "private-label" }, "Plan"],
    points: 0,
    approved: false,
    comments: [
      { text: "private-comment", author: "private-author", name: "private-name" },
    ],
    attachments: [
      {
        id: "private-storage",
        url: "/media/private-file",
        type: "application/pdf; private-mime=1",
        name: "private-folder/guide.pdf?private-query",
        size: 125,
        owner: person,
      },
      { name: "private-deleted", deleted: true },
      {
        name: "sample",
        type: { info: "private-type" },
        size: { real: "private-size" },
      },
      { name: { caption: "private-caption" } },
      null,
    ],
    notesHTML: "<p>Public notes</p>",
    coverPhoto: "private-photo",
  };
  const page = {
    id: "db",
    title: "Launch",
    icon: "/media/private-icon",
    db: {
      fieldAliases: { status: "stale" },
      rows: [row, { id: "old", title: "private-archive", atlasArchived: true }],
      properties: [
        { id: "reviewer", name: "Reviewer", type: "person" },
        { id: "stale", name: "Progress", type: "status" },
        { id: "labels", name: "Labels", type: "multi_select" },
        { id: "points", name: "Points", type: "number" },
        { id: "approved", name: "Approved", type: "checkbox" },
        // Old imported metadata must not become searchable through the schema.
        { id: "coverPhoto", name: "private-cover", type: "text" },
        { id: "comments", name: "private-comments", type: "text" },
        { id: "attachments", name: "private-attachments", type: "text" },
        { id: "atlasArchived", name: "private-flag", type: "checkbox" },
        { id: "sum", name: "Total", type: "formula", formula: "[Points] + 2" },
        {
          id: "display",
          name: "Assigned",
          type: "formula",
          formula: "upper([Reviewer])",
        },
      ],
      query: {
        filters: [{ key: "display", op: "eq", value: "ALEX" }],
      },
    },
  };
  const ctx = {
    role: "viewer",
    load: async () => ({ version: 18, data: { pages: [page] } }),
    save: () => assert.fail("Unexpected write"),
  };
  return { ctx, page };
}

for (const transport of ["/v1/", "/mcp", "/v1/mcp"]) {
  const call = async (ctx, name, args) => {
    const rest = transport === "/v1/";
    const body = rest
      ? args
      : {
          jsonrpc: "2.0",
          id: 8,
          method: "tools/call",
          params: { name, arguments: args },
        };
    const response = await agents(
      new Request("https://atlas.test" + transport + (rest ? name : ""), {
        method: "POST",
        body: JSON.stringify(body),
      }),
      ctx,
    );
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.doesNotMatch(JSON.stringify(data), /private[-@]/);
    if (rest) return data;
    assert.ok(!data.result.isError);
    return JSON.parse(data.result.content[0].text);
  };

  test(transport + " limits cells and attachment metadata", async () => {
    const { ctx, page } = fixture();
    const original = structuredClone(page);
    for (const role of ["viewer", "editor"]) {
      ctx.role = role;
      const [row] = await call(ctx, "list_rows", { id: "db" });
      assert.equal(row.notes, "Public notes");
      assert.ok(!("comments" in row));
      assert.deepEqual(row.attachments, [
        { name: "guide.pdf", type: "application/pdf", size: 125 },
        { name: "sample" },
      ]);
      const [compact] = await call(ctx, "list_rows", {
        id: "db",
        viewId: "main",
        compact: true,
      });
      for (const key of ["notes", "comments", "attachments"])
        assert.ok(!(key in compact));
      assert.equal(compact.assignee, "Alex");
      const cells = {
        reviewer: "Alex",
        stale: "Open",
        labels: ["Ready", "Plan"],
        points: 0,
        approved: false,
        sum: 2,
        display: "ALEX",
      };
      for (const [k, value] of Object.entries(cells))
        assert.deepEqual(compact[k], value);
      for (const name of ["fetch", "get_page"]) {
        const card = await call(ctx, name, { id: "card" });
        assert.deepEqual(card.properties, cells);
        assert.equal(card.assignee, compact.assignee);
      }
      assert.equal((await call(ctx, "get_schema", { id: "db" })).rows, 1);
      assert.equal((await call(ctx, "list_pages", {}))[0].icon, "");
    }
    assert.deepEqual(page, original);
  });

  test(transport + " search ignores discarded metadata", async () => {
    const { ctx } = fixture();
    for (const query of [
      "private-comment",
      "private-alias",
      "private-photo",
      "private@example.test",
      "private-file",
      "guide.pdf",
    ])
      assert.deepEqual(await call(ctx, "search", { query }), []);
    for (const query of ["Alex", "Ready", "Open", "Public notes"])
      assert.deepEqual(
        (await call(ctx, "search", { query })).map((p) => p.id),
        ["db"],
      );
  });
}
