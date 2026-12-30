import test from "node:test";
import assert from "node:assert/strict";
import { schema, customValues } from "./agent_fields.mjs";
import {
  notionTools,
  validateNotionArgs,
  mapNotionItems,
} from "./notion-mcp.mjs";

const parent = "a".repeat(32),
  database = "b".repeat(32),
  row = "c".repeat(32);
const makePage = (extra = {}) => ({ id: parent, title: "Studio", ...extra });
const makeDB = (extra = {}) => ({
  id: database,
  title: "Milestones",
  parent,
  type: "database",
  ...extra,
});
const makeRow = (values = {}, extra = {}) => ({
  id: row,
  title: "Publish",
  type: "row",
  parent: database,
  values,
  ...extra,
});
const stage = (...items) => validateNotionArgs("notion_stage", { items }).items;
const bad = (fn) => assert.throws(fn, (e) => e.status === 400);
const field = (id, type, extra = {}) => ({ id, name: id, type, ...extra });

test("The migration connection advertises four isolated tools and accepts only a preview receipt for commits", () => {
  assert.deepEqual(
    notionTools.map((t) => [t.name, t.annotations.readOnlyHint]),
    [
      ["notion_stage", false],
      ["notion_preview", true],
      ["notion_commit", false],
      ["notion_status", true],
    ],
  );
  for (const tool of notionTools) {
    assert.equal(tool.annotations.openWorldHint, false);
    assert.equal(tool.annotations.destructiveHint, false);
    assert.equal(tool.inputSchema.additionalProperties, false);
    assert.equal(tool.inputSchema.type, "object");
  }
  assert.deepEqual(validateNotionArgs("notion_preview"), {});
  assert.deepEqual(
    validateNotionArgs("notion_commit", { receipt: "d".repeat(64) }),
    { receipt: "d".repeat(64) },
  );
  for (const args of [
    { receipt: parent },
    { receipt: 1 },
    { receipt: "z".repeat(64) },
    { receipt: parent.repeat(2), id: database },
  ]) {
    bad(() => validateNotionArgs("notion_commit", args));
  }
  bad(() => validateNotionArgs("notion_status", { workspace: "existing" }));
  assert.throws(
    () => validateNotionArgs("update_page", {}),
    (e) => e.status === 404,
  );
});

test("Retry normalization is deterministic across source ID formats, CRLF and object key ordering", () => {
  const a = stage(
    makePage({
      id: "AAAAAAAA-AAAA-AAAA-AAAA-AAAAAAAAAAAA",
      content: "<content>\r\n# Intro\r\n</content>",
    }),
    makeRow({ a: 2, b: false }),
  );
  const b = stage(
    makePage({ content: "# Intro", type: "page" }),
    makeRow({ b: false, a: 2 }),
  );
  assert.equal(JSON.stringify(a), JSON.stringify(b));
  assert.equal(a[0].id, parent);
  assert.throws(
    () =>
      stage(
        ...Array.from({ length: 5 }, (_, i) =>
          makePage({ id: String(i).repeat(32), content: "a".repeat(170000) }),
        ),
      ),
    (e) => e.status === 413,
  );
  bad(() => stage());
  bad(() => stage(...Array.from({ length: 11 }, () => makePage())));
  bad(() => stage(makePage(), makePage()));
  bad(() => stage(makePage({ content: "X".repeat(200001) })));
});

test("No identity overrides, implicit parent escalation, raw Atlas fields or executable option settings are accepted", () => {
  const poison = JSON.parse('{"__proto__":"polluted"}');
  for (const item of [
    makePage({ id: "workspace" }),
    makePage({ id: "notion-" + parent }),
    makePage({ parent }),
    makePage({ icon: "https://example.test/secret.jpg" }),
    makePage({ html: "<script></script>" }),
    makePage({ acl: {} }),
    makePage({ token: "example" }),
    makePage({ sourceURL: "https://example.test" }),
    makePage({ teamspace: "x".repeat(81) }),
    makePage({ content: "<content>cut off" }),
    makeDB({ teamspace: "Team" }),
    makeDB({ properties: [field("__proto__", "text")] }),
    makeDB({
      properties: [
        field("status", "status", {
          options: [{ name: "Done", color: "purple", script: "x" }],
        }),
      ],
    }),
    makeDB({
      properties: [
        field("s", "select", { options: [{ name: "A", color: "high" }] }),
      ],
    }),
    makeDB({ properties: [field("name", "formula", { formula: "x" })] }),
    makeDB({ rows: [] }),
    makeRow({}, { parent: undefined }),
    makeRow(poison),
    makeRow({ x: { script: "x" } }),
    makeRow({ x: "https://files.test/?access_token=secret" }),
  ])
    bad(() => stage(item));
  assert.equal({}.polluted, undefined);
});

test("Enhanced Notion bodies keep annotations and cross-chunk references but never fetch or embed remote resources", () => {
  const source = `<page>
<properties>metadata-only</properties>
<content>
<h1 color="blue_bg">
Launch <i>plan</i>
</h1>
<todo checked="true"><b><span color="purple">Send it</span></b></todo>
- [ ] **Follow up**
[Tasks](https://www.notion.so/${database})
[Schedule](https://www.notion.so/${row})
<image source="https://files.test/thumb.jpg?X-Amz-Signature=private"/>
<img src="/media/private">
<script>unsafe()</script>
<a href="javascript:bad()" onclick="bad()">label</a>
<a href="https://example.test">Guide</a>
</content>
</page>`;
  const first = stage(
    makePage({ content: source, teamspace: "Design", icon: "board" }),
  );
  assert.doesNotMatch(first[0].content, /metadata-only|X-Amz-Signature/);
  const second = stage(makeRow(), makeDB());
  const { pages, warnings } = mapNotionItems([...first, ...second]);
  assert.equal(pages.length, 2);
  const [home, db] = pages;
  assert.equal(home.id, "notion-" + parent);
  assert.equal(db.parent, home.id);
  assert.equal(home.icon, "board");
  assert.equal(home.teamspace, "Design");
  assert.equal(home.atlasBlocks, true);
  assert.match(home.html, /<h1 data-bg="blue">Launch <i>plan<\/i><\/h1>/);
  assert.match(
    home.html,
    /<input type="checkbox" checked disabled><b><span data-ink="violet">Send it/,
  );
  assert.match(
    home.html,
    /<input type="checkbox" disabled><strong>Follow up<\/strong>/,
  );
  assert.ok(home.html.includes('href="#page=notion-' + database + '"'));
  assert.ok(
    home.html.includes(
      'href="#page=notion-' + database + "&amp;row=notion-" + row + '"',
    ),
  );
  assert.ok(home.html.includes('href="https://example.test"'));
  assert.doesNotMatch(
    home.html,
    /X-Amz|\/media\/|<script|<img|onclick|javascript:|metadata-only/,
  );
  assert.ok(warnings.some((m) => m.includes("temporary")));
});

test("Rows can arrive first and remain typed, editable and correctly aliased on deterministic reassembly", () => {
  const props = [
    field("State", "status", {
      options: [{ name: "Complete", color: "green", done: true }],
    }),
    field("Tags", "multi_select"),
    field("Points", "number"),
    field("Approved", "checkbox"),
    field("Due date", "date"),
    field("Assignee", "people"),
    field("Priority", "select"),
    field("Total", "formula"),
    field("id", "rich_text"),
    field("Name", "title"),
  ];
  const first = stage(
    makeRow(
      {
        State: "Complete",
        Tags: ["Press", "Site"],
        Points: 0,
        Approved: false,
        "Due date": "2028-02-29T13:15:40Z/2028-03-01T14:10:00+01:00",
        Assignee: ["Sam", "Lee"],
        Priority: "High",
        Total: 42,
        id: "Original",
        Name: "Publish",
      },
      { content: "## Review\n**Sign off** and *publish*" },
    ),
  );
  const items = [
    ...first,
    ...stage(makeDB({ properties: props })),
    ...stage(makePage()),
  ];
  const frozen = JSON.stringify(items);
  const { pages, warnings } = mapNotionItems(items);
  assert.equal(frozen, JSON.stringify(items));
  assert.deepEqual(mapNotionItems(items), { pages, warnings });
  const db = pages[0].db,
    task = db.rows[0];
  assert.equal(pages[0].type, "db");
  assert.equal(db.view, "table");
  assert.equal(task.id, "notion-" + row);
  assert.equal(task.status, "Complete");
  assert.equal(task.priority, "High");
  assert.equal(task.due, "2028-02-29T13:15/2028-03-01T14:10");
  assert.equal(task.assignee, "Sam, Lee");
  assert.equal(
    task.notesHTML,
    "<h2>Review</h2><p><strong>Sign off</strong> and <em>publish</em></p>",
  );
  assert.match(task.notes, /Sign off and publish/);
  assert.deepEqual(db.hiddenColumns, []);
  const values = customValues(db, task);
  const byName = Object.fromEntries(
    db.properties.map((p) => [p.name, values[p.id]]),
  );
  assert.equal(byName.Points, 0);
  assert.equal(byName.Approved, false);
  assert.equal(byName.Total, "42");
  assert.equal(byName.id, "Original");
  assert.deepEqual(byName.Tags, ["Press", "Site"]);
  const fields = schema(pages[0], 1).fields;
  assert.equal(fields.find((f) => f.name === "Total").type, "text");
  assert.equal(fields[0].aliasOf, "status");
  assert.deepEqual(fields[0].options, [
    { name: "Complete", color: "green", done: true },
  ]);
  assert.ok(warnings.some((m) => m.includes("display snapshots")));
  assert.ok(warnings.some((m) => m.includes("time zones")));
});

test("A missing database or an invalid typed value cannot become a partial workspace", () => {
  bad(() => mapNotionItems(stage(makeRow())));
  bad(() => mapNotionItems(stage(makeRow(), makePage({ id: database }))));
  for (const [type, value] of [
    ["number", "0"],
    ["checkbox", "false"],
    ["date", "2027-02-29"],
    ["datetime", "2028-02-29T25:00"],
    ["url", "javascript:bad"],
    ["multi_select", ["same", "same"]],
    ["person", 17],
  ]) {
    bad(() =>
      mapNotionItems(
        stage(
          makePage(),
          makeDB({ properties: [field("x", type)] }),
          makeRow({ x: value }),
        ),
      ),
    );
  }
  bad(() => mapNotionItems(stage(makeDB(), makeRow({ unknown: true }))));
  const { pages } = mapNotionItems(stage(makeDB()));
  assert.equal(pages[0].parent, "notion-" + parent);
});
