import test from "node:test";
import assert from "node:assert/strict";
import { crc32, deflateRawSync } from "node:zlib";
import "./ui/clean.js";
import "./ui/row-content.js";

globalThis.window = globalThis;
await import("./ui/csv-import.js");
await import("./ui/notion-archive.js");
const { parse, limits } = globalThis.AtlasNotionArchive;

// Build real ZIPs in memory, including stored, DEFLATE, data descriptor
// and directory entries. No network, customer archive or ZIP library.
function zip(records) {
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, body, options = {}] of records) {
    const filename = Buffer.from(name);
    const bytes = Buffer.from(body);
    const method = options.method ?? 8;
    const packed = method === 8 ? deflateRawSync(bytes) : bytes;
    const flags = 0x800 | (options.flags || 0);
    const head = Buffer.alloc(30),
      trailer = Buffer.alloc(46);
    const fields = Buffer.alloc(12);
    fields.writeUInt32LE(options.crc ?? crc32(bytes));
    fields.writeUInt32LE(packed.length, 4);
    fields.writeUInt32LE(options.size ?? bytes.length, 8);
    head.writeUInt32LE(0x04034b50);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(method, 8);
    if (!(flags & 8)) fields.copy(head, 14);
    head.writeUInt16LE(filename.length, 26);
    trailer.writeUInt32LE(0x02014b50);
    trailer.writeUInt16LE(0x0314, 4);
    head.copy(trailer, 6, 4);
    fields.copy(trailer, 16);
    trailer.writeUInt32LE((options.mode ?? 0x81a4) * 65536, 38);
    trailer.writeUInt32LE(options.offset ?? offset, 42);
    const blob = Buffer.concat([
      head,
      filename,
      packed,
      ...(flags & 8 ? [fields] : []),
    ]);
    local.push(blob);
    central.push(trailer, filename);
    offset += blob.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(records.length, 8);
  end.writeUInt16LE(records.length, 10);
  end.writeUInt32LE(Buffer.concat(central).length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, ...central, end]);
}

const sample = () => {
  const uid = "a".repeat(32);
  return [
    ["Export/", "", { method: 0, mode: 0x41ed }],
    [
      "Export/Studio/Overview " + uid + ".md",
      "# Overview\n\n**Bold** and *italic*.\n- [x] Ordered\n  - [ ] Draft\n\n" +
        '<p color="green_bg">\n<strong>Title</strong>\n</p>\n\n' +
        "[Base](Project%20list.csv)\n[Design](Project%20list/Card.md)\n" +
        "![Icon](Brand%20assets/Logo.png)\n[Second](Brand%20assets/Logo.png)\n" +
        "[Unknown](no-file.png)\n`[code](fake.md)`\n```\n[Ignored](secret.txt)\n```",
      { flags: 8 },
    ],
    ["Export/Studio/Project list.csv", "Name,Status\nPartial,Open"],
    [
      "Export/Studio/Project list_all.csv",
      'Name,Status,Due date,Quantity,Done,Reference\nCard,Open,2027-01-03,12,true,00123\n"Quote, comma",Done,2027-01-04,1,false,"One\nTwo"',
    ],
    [
      "Export/Studio/Project list/Card.md",
      "# Card\n\n[Brief](https://www.notion.so/Overview-" +
        uid +
        ")\n[Read](../Terms.pdf)\n[Back](../Overview%20" +
        uid +
        ".md)\n\n**Design**",
    ],
    [
      "Export/Studio/Project list/Card/Équipe.md",
      "# Équipe\n\nBody",
      { method: 0 },
    ],
    ["Export/Studio/Terms.pdf", "demo", { method: 0 }],
    ["Export/Studio/Brand assets/Logo.png", Buffer.from([1, 2, 3])],
    ["Export/Studio/secret.txt", "unused"],
    ["Export/Studio/Ignore.md", " \n"],
    ["Export/__MACOSX/._Info.md", "junk"],
  ];
};
test("archive preserves hierarchy, Markdown, colors, CSV, page/row links and attachment ownership", async () => {
  const doc = new File([zip(sample())], "Export.zip");
  const progress = [];
  const result = await parse(doc, { onProgress: (p) => progress.push(p) });
  assert.equal(progress.at(-1).done, progress.at(-1).total);
  const { pages, teamspaces, media, stats, skipped } = result;
  assert.deepEqual(stats, {
    pages: 4,
    databases: 1,
    rows: 2,
    media: 2,
    skipped: 4,
    missing: 1,
  });
  assert.deepEqual(skipped.map((x) => x.reason).sort(), [
    "blank",
    "duplicate-view",
    "missing",
    "unreferenced",
  ]);
  assert.ok(skipped.every((x) => typeof x.message === "string"));
  const [team] = pages;
  const overview = pages.find((p) => p.title === "Overview");
  const db = pages.find((p) => p.db);
  const child = pages.find((p) => p.title === "Équipe");
  assert.deepEqual(teamspaces, [{ name: "Studio", pageId: team.id }]);
  assert.equal(team.importPath, "Export/Studio/");
  assert.equal(overview.parent, team.id);
  assert.equal(db.parent, team.id);
  assert.equal(db.title, "Project list");
  assert.equal(child.parent, db.id);
  assert.equal(child.sourceRow, db.db.rows[0].id);
  assert.ok(
    overview.html.includes("<strong>Bold</strong> and <em>italic</em>"),
  );
  assert.ok(overview.html.includes('data-bg="green"'));
  assert.equal(
    (overview.html.match(/<input type="checkbox"/g) || []).length,
    2,
  );
  assert.ok(
    overview.html.includes("#page=" + db.id + "&amp;row=" + child.sourceRow),
  );
  assert.ok(overview.html.includes("#page=" + db.id + '">Base'));
  const [first, second] = db.db.rows;
  assert.equal(first.status, "Open");
  assert.equal(first.due, "2027-01-03");
  assert.equal(first.prop_3, 12);
  assert.equal(first.prop_4, true);
  assert.equal(first.prop_5, "00123");
  assert.equal(second.title, "Quote, comma");
  assert.equal(second.prop_5, "One\nTwo");
  assert.deepEqual(
    db.db.properties.map((p) => p.type),
    ["number", "checkbox", "text"],
  );
  assert.equal(first.notesHTML.split("#page=" + overview.id).length, 3);
  assert.ok(first.notesHTML.includes("<strong>Design</strong>"));
  const image = media.find((m) => m.name === "Logo.png"),
    pdf = media.find((m) => m.name === "Terms.pdf");
  assert.equal(image.pageId, overview.id);
  assert.equal(image.file.type, "image/png");
  assert.deepEqual(
    [...new Uint8Array(await image.file.arrayBuffer())],
    [1, 2, 3],
  );
  assert.equal(overview.html.split(image.placeholder).length, 3);
  assert.equal(pdf.pageId, db.id);
  assert.equal(pdf.file.type, "application/pdf");
  assert.ok(first.notesHTML.includes(pdf.placeholder));
  const rerun = await parse(zip(sample().reverse()));
  assert.deepEqual(rerun.pages, pages);
  assert.deepEqual(
    rerun.media.map((x) => x.placeholder),
    media.map((x) => x.placeholder),
  );
});

test("supports Notion part ZIPs, not arbitrary nesting, and directly selected files", async () => {
  const part = zip([["Team/Brief.md", "# Brief\nPlan"]]);
  const wrapped = zip([
    ["Export-1.zip", part],
    ["index.html", "unsupported"],
  ]);
  const a = await parse(wrapped);
  const b = await parse([new File(["# Brief\nPlan"], "Team/Brief.md")]);
  assert.deepEqual(a.pages, b.pages);
  assert.equal(a.skipped[0].reason, "unsupported");
  assert.equal(
    (await parse(new File(["# Solo\nTest"], "Solo.md"))).pages[0].title,
    "Solo",
  );
  await assert.rejects(parse(zip([["extra.zip", wrapped]])), {
    code: "UNSUPPORTED",
  });
});

test("duplicate row titles are never arbitrarily merged and active HTML cannot reach editor markup", async () => {
  const x = await parse(
    zip([
      ["Tasks.csv", "Name,Status\nSame,Open\nSame,Done"],
      [
        "Tasks/Same.md",
        '# Same\n\n<script>alert(1)</script>\n<a onclick="bad()" href="javascript:bad">No</a>\n<img src="https://example.invalid/x.png" onerror="bad()">\n<todo checked="true">Ok</todo>',
      ],
      ["Blank.csv", "Name,Due"],
      ["Bad.csv", "Name,Status\nbad"],
    ]),
  );
  assert.equal(x.stats.pages, 3);
  assert.equal(x.skipped[0].reason, "csv");
  assert.ok(
    x.pages.find((p) => p.title === "Tasks").db.rows.every((r) => !r.notesHTML),
  );
  const detached = x.pages.find((p) => p.title === "Same");
  assert.doesNotMatch(detached.html, /script|onclick|onerror|<img /i);
  assert.match(detached.html, /type="checkbox" checked/);
  assert.equal(x.pages.find((p) => p.title === "Blank").db.rows.length, 0);
});

test("invalid paths, inconsistent central records, encrypted entries and corrupt CRC fail closed", async () => {
  for (const path of [
    "../outside.md",
    "A/../../x.csv",
    "/etc/test",
    "a//b.md",
    "d:\\temp\\file",
    "name\0.md",
  ]) {
    await assert.rejects(parse(zip([[path, "x"]])), { code: "BAD_PATH" });
  }
  for (const [opts, code] of [
    [{ crc: 0 }, "ZIP_INVALID"],
    [{ offset: 9000 }, "ZIP_INVALID"],
    [{ method: 12 }, "ZIP_UNSUPPORTED"],
    [{ flags: 1 }, "ZIP_UNSUPPORTED"],
    [{ mode: 0xa1ff }, "BAD_PATH"],
    [{ size: 3 }, "ZIP_INVALID"],
    [{ size: limits.entry + 1 }, "TOO_LARGE"],
  ]) {
    await assert.rejects(parse(zip([["Page.md", "This is a test", opts]])), {
      code,
    });
  }
  await assert.rejects(
    parse(
      zip([
        ["A.md", "A"],
        ["A.md", "B"],
      ]),
    ),
    { code: "DUPLICATE_PATH" },
  );
  await assert.rejects(
    parse(
      zip([
        ["é.md", "A"],
        ["e\u0301.md", "B"],
      ]),
    ),
    { code: "DUPLICATE_PATH" },
  );
  const mismatch = zip([["a.md", "ok"]]);
  mismatch[30] = 98;
  await assert.rejects(parse(mismatch), { code: "ZIP_INVALID" });
  await assert.rejects(parse(new Uint8Array(2)), { code: "ZIP_INVALID" });
  await assert.rejects(parse(zip([["A.md", Buffer.from([255, 254, 0])]])), {
    code: "UTF8",
  });
  await assert.rejects(parse(zip([["index.html", "<p>Wrong export</p>"]])), {
    code: "UNSUPPORTED",
  });
  await assert.rejects(parse(zip([["Empty.md", "\n"]])), { code: "EMPTY" });
  const abort = new AbortController();
  abort.abort();
  await assert.rejects(parse(zip(sample()), { signal: abort.signal }), {
    name: "AbortError",
  });
});

test("agency fixture uses the same deterministic export for independent previews", async () => {
  const { exampleArchive } = await import("../scripts/notion-fixture.mjs");
  const content = exampleArchive();
  assert.ok(Buffer.isBuffer(content));
  assert.deepEqual(exampleArchive(), content);
  const a = await parse(content);
  assert.deepEqual(a.stats, {
    pages: 5,
    databases: 1,
    rows: 3,
    media: 1,
    skipped: 0,
    missing: 0,
  });
  assert.deepEqual(
    a.teamspaces.map((t) => t.name),
    ["Studio"],
  );
  const outside = a.pages.find((p) => p.title === "Internal notes");
  assert.ok(outside && !outside.parent);
  const [studio] = a.teamspaces;
  const brief = a.pages.find((p) => p.title === "Campaign brief");
  assert.equal(brief.parent, studio.pageId);
  assert.equal(
    a.pages.find((p) => p.title === "Creative checklist").parent,
    brief.id,
  );
  assert.equal(a.media[0].pageId, brief.id);
  assert.equal(a.media[0].name, "Approved copy.txt");
  const record = a.pages
    .find((p) => p.db)
    .db.rows.find((row) => row.title === "Review landing page");
  assert.match(record.notesHTML, /<strong>headline<\/strong>/);
  assert.match(record.notesHTML, /href="#page=/);
});

test("sanitization drops hidden file references; a malformed full export never shadows a valid view", async () => {
  const a = await parse(
    zip([
      ["Tasks.csv", "Name,Status\nDeliver,Ready"],
      ["Tasks_all.csv", 'Name,Status\n"Open'],
      [
        "Brief.md",
        "# Brief\n<script>[secret](confidential.txt)</script>\n[Open](Tasks.csv)",
      ],
      ["confidential.txt", "unused text"],
    ]),
  );
  assert.equal(a.stats.rows, 1);
  assert.equal(a.stats.media, 0);
  assert.equal(a.skipped.filter((x) => x.reason === "csv").length, 1);
  assert.equal(a.skipped.filter((x) => x.reason === "unreferenced").length, 1);
  assert.ok(
    a.pages
      .find((p) => p.title === "Brief")
      .html.includes("#page=" + a.pages.find((p) => p.db).id),
  );
});
