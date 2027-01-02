import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { readFileSync } from "node:fs";

function client() {
  const window = { AtlasI18n: { register() {}, t: (s) => s } };
  for (const file of ["vault-crypto", "row-content", "pending-drafts"])
    runInNewContext(
      readFileSync(new URL("./ui/" + file + ".js", import.meta.url), "utf8"),
      { window, crypto, TextEncoder, TextDecoder, atob, btoa, Uint8Array },
    );
  return window;
}

test("Encrypted draft exports only changed records without overwriting the original", async () => {
  const { AtlasDrafts: drafts } = client();
  const hidden = "Unchanged record text";
  const pages = [
    { id: "notes", title: "Notes", html: "<p>Elsewhere</p>" },
    {
      id: "db",
      title: "Plan",
      db: {
        rows: [
          { id: "one", title: "Example", notesHTML: "<p>Old</p>" },
          { id: "two", title: hidden },
        ],
      },
    },
  ];
  const baseline = new Map(pages.map((p) => [p.id, JSON.stringify(p)]));
  assert.equal(drafts.entries(pages, baseline).length, 0);
  pages[1].db.rows[0].notesHTML = "<p>Réunion</p>";
  const [entry] = drafts.entries(pages, baseline);
  const { code, packet } = await drafts.pack(entry);
  const reader = client().AtlasVaultCrypto;
  assert.ok(!packet.includes(code) && !packet.includes("Réunion"));
  const note = await reader.unpack(packet, code);
  const json = new TextDecoder().decode(reader.decode(note.files[0].data));
  assert.deepEqual(JSON.parse(json), {
    pageId: "db",
    rows: [pages[1].db.rows[0]],
  });
  assert.ok(!json.includes(hidden));
  assert.match(note.body, /Réunion/);
  assert.ok(!note.body.includes(hidden));
  assert.ok(!baseline.get("db").includes("Réunion"));
});

test("New pages retain rich text and oversized copies never silently truncate", async () => {
  const { AtlasDrafts: drafts, AtlasVaultCrypto: box } = client();
  const page = {
    id: "new",
    title: "Research",
    html: "<strong>Fictional</strong>",
  };
  const [entry] = drafts.entries([page], new Map());
  const { code, packet } = await drafts.pack(entry);
  const note = await box.unpack(packet, code);
  assert.equal(note.body, "Fictional");
  assert.deepEqual(JSON.parse(atob(note.files[0].data)), { page });
  page.html = "a".repeat(box.limit);
  await assert.rejects(drafts.pack(entry), /size/);
});
