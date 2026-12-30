// A self-contained, fictional Notion-style Markdown & CSV export.
// Run with npm run example. No network access or credentials required.
import { crc32, deflateRawSync } from "node:zlib";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const brief = "Campaign brief " + "a".repeat(32);
const tasks = "Launch tracker " + "b".repeat(32);
const checklist = "Creative checklist " + "c".repeat(32);
const landing = "Review landing page " + "d".repeat(32);
const path = encodeURIComponent;

const files = [
  [
    "Studio/" + brief + ".md",
    `# Campaign brief

## Northline · Spring launch

**Goal** — Turn weekend explorers into first-time subscribers.

> One route. One good story. Every Friday.

Reach readers who want *one great walk* near their city, without spending hours on research.

- [x] Agree on the headline
- [ ] Approve the first email

[Creative checklist](${path(brief)}/${path(checklist)}.md)

[Launch tracker](${path(tasks)}.csv)

[Approved copy](${path(brief)}/Approved%20copy.txt)
`,
  ],
  [
    "Studio/" + brief + "/" + checklist + ".md",
    `# Creative checklist

## Landing page

- [x] Choose the route photograph
- [ ] Check the sign-up form
  - [ ] Test on mobile
  - [ ] Verify the confirmation email

[Review the brief](../${path(brief)}.md)
`,
  ],
  [
    "Studio/" + tasks + ".csv",
    `Name,Status,Priority,Due date,Channel,Hours
Draft the newsletter,Done,Medium,2027-03-01,Email,2
Review landing page,In progress,High,2027-03-03,Web,3
Schedule launch,To do,Medium,2027-03-05,Social,1
`,
  ],
  [
    "Studio/" + tasks + "/" + landing + ".md",
    `# Review landing page

Compare the **headline** with the approved brief.

- [x] Check contrast
- [ ] Test the call to action

[Creative checklist](../${path(brief)}/${path(checklist)}.md)
`,
  ],
  [
    "Studio/" + brief + "/Approved copy.txt",
    `Northline
Find your next walk.
A local route, a field note and a map in your inbox every Friday.
Sign up for the free newsletter.
`,
  ],
  [
    "Internal notes.md",
    `# Internal notes

## Weekly planning

Keep one afternoon open for revisions. Review the project estimate on Thursday.

This fictional note is intentionally outside the Studio folder. Use it to check the scope of an import or a page token.
`,
  ],
];

export function exampleArchive() {
  return archiveEntries(files);
}

export function archiveEntries(files) {
  // Fixed DOS date and no metadata keep the archive free of usernames,
  // machine paths and timestamps from the host running the example.
  const local = [],
    central = [];
  let offset = 0;
  for (const [name, source] of files) {
    const filename = Buffer.from(name);
    const data = Buffer.from(source);
    const packed = deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(0x0800, 6);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0x5c21, 12);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(packed.length, 18);
    head.writeUInt32LE(data.length, 22);
    head.writeUInt16LE(filename.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    head.copy(entry, 6, 4);
    entry.writeUInt32LE(offset, 42);
    local.push(head, filename, packed);
    central.push(entry, filename);
    offset += head.length + filename.length + packed.length;
  }
  const index = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(index.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, index, end]);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  mkdirSync(".atlas", { recursive: true, mode: 0o700 });
  const file = ".atlas/example.zip";
  const bytes = exampleArchive();
  try {
    writeFileSync(file, bytes, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    if (!readFileSync(file).equals(bytes))
      throw Error(
        "A different .atlas/example.zip exists. Move it before generating this example.",
      );
  }
  console.log(
    "Ready: " +
      file +
      " · Import from Notion → Choose a ZIP. Select Studio for the project only.",
  );
}
