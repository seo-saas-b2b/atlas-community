import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { createRequire } from "node:module";

const source = (name) =>
  readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8");
function fixture(config = {}, extra = {}) {
  const w = { document: { documentElement: {} } };
  w.window = w;
  for (const name of ["i18n", "i18n-gallery-view", "gallery-view"])
    runInNewContext(source(name), w);
  const esc = (s) =>
    String(s ?? "")
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const state = { writes: 0, draws: 0, reads: 0 };
  const db = { rows: [], ...config };
  const ctx = {
    tr: w.AtlasI18n.t,
    esc,
    svg: (name) => "<svg>" + name + "</svg>",
    db,
    navItem: (...args) => args.join(" "),
    back: (title) => title,
    chooser: () => "",
    divider: "",
    notify: () => state.writes++,
    draw: () => state.draws++,
    cell: (r, k) => (k === "title" ? esc(r.title) : "status-dot"),
    rowClass: () => "custom-color",
    handle: () => "handle",
    rename: () => "rename",
    metaCells: () => "meta",
    commentBadge: () => "comments",
    bodyText: (r) => {
      state.reads++;
      return r.notes;
    },
    paintMenu(html, parent, callback) {
      Object.assign(state, { html, parent, callback });
    },
    ...extra,
  };
  return { db, state, api: w.AtlasGallery.create(ctx) };
}

test("Gallery renders ordered cards using existing actions and metadata, never changing records", () => {
  const { api, state } = fixture();
  const rows = Object.freeze([
    Object.freeze({
      id: 'r"1',
      title: "Roadmap",
      notes:
        "Roadmap\nPlanning\n[x] Done\n[ ] Pending\n- Review\n<img onerror=bad>",
    }),
    Object.freeze({ id: "second", title: "Empty", notes: "Empty" }),
  ]);
  const html = api.render(rows);
  assert.equal(api.render([]), "");
  assert.match(html, /data-row="r&quot;1" draggable="true"/);
  assert.ok(html.indexOf("Roadmap") < html.indexOf("Empty"));
  assert.equal(html.match(/Roadmap/g).length, 1);
  assert.equal(html.match(/ndb-gallery-text/g).length, 1);
  assert.match(html, /ndb-gallery-task is-done/);
  assert.match(html, /ndb-gallery-bullet/);
  assert.match(html, /&lt;img onerror=bad&gt;/);
  assert.match(html, /custom-color/);
  assert.match(html, /status-dotRoadmaprenamehandle/);
  assert.match(html, /metacomments/);
  assert.equal(state.writes, 0);
});

test("Attachment previews are lazy, escaped and limited to local images", () => {
  const { api, state } = fixture();
  const row = {
    id: "r",
    notes: "Text",
    attachments: [
      null,
      ...[
        "https://example.test/x",
        "//remote.test/x",
        "/media/..",
        "/media/../file",
        "/media/x?x",
        "/media/a%2fb",
        "/media/logo.svg",
        "/media/file.pdf",
      ].map((url) => ({ url, type: "image/png" })),
      { url: "/media/fake.jpg", type: "application/pdf" },
      { url: "/media/image-01", type: "image/avif", name: 'x" onload="bad' },
    ],
  };
  const html = api.render([row]);
  assert.match(
    html,
    /<img src="\/media\/image-01" loading="lazy" decoding="async" draggable="false" alt="x&quot; onload=&quot;bad">/,
  );
  assert.equal(state.reads, 0);
  row.attachments.pop();
  assert.doesNotMatch(api.render([row]), /<img|https:|%2f|onload=/);
  row.attachments.push({ url: "/media/file", name: "asset.webp" });
  assert.match(api.render([row]), /src="\/media\/file"/);
});

test("Size, image fit and preview controls keep back navigation, validate values and redraw only on change", () => {
  const { api, state, db } = fixture({
    gallerySize: "x",
    galleryPreview: "invalid",
  });
  const parent = () => {};
  api.settingsMenu(parent);
  assert.match(
    api.settings(),
    /data-gallery-settings gallery Gallery cards Medium/,
  );
  state.callback({ gallerySize: "large" });
  state.callback({ gallerySize: "large" });
  state.callback({ galleryFit: "" });
  state.callback({ galleryPreview: "text" });
  state.callback({ galleryPreview: "bogus" });
  state.callback({ galleryFit: "" });
  assert.equal(state.parent, parent);
  assert.equal(state.writes, 3);
  assert.equal(state.draws, 3);
  assert.equal(db.galleryFit, true);
  assert.equal(db.gallerySize, "large");
  assert.doesNotMatch(state.html, /data-gallery-fit/);
  const rows = [
    { id: "r", attachments: [{ url: "/media/x.png" }], notes: "Preview" },
  ];
  assert.match(api.render(rows), /Preview/);
  state.callback({ galleryPreview: "none" });
  assert.doesNotMatch(api.render(rows), /Preview|<img/);
  assert.equal(state.reads, 1);
});

test("Read-only, content-only and temporary layouts do not persist settings", () => {
  for (const extra of [
    { ro: true },
    { schemaLocked: true },
    { isLocal: () => true },
  ]) {
    const { api, state } = fixture({}, extra);
    api.settingsMenu(() => {});
    state.callback({ gallerySize: "small" });
    assert.equal(state.writes, 0);
    assert.equal(state.draws, 1);
    const html = api.render([{ id: "r" }]);
    assert.match(html, /data-gallery-size="small"/);
    if (extra.ro) assert.match(html, /draggable="false"/);
  }
});

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
test(
  "Database integration with local HTML media, fallback, settings, click and drag",
  { skip: JSDOM ? false : "Install jsdom on NODE_PATH for DOM integration" },
  (t) => {
    const w = new JSDOM('<main><div id="d"></div></main>', {
      runScripts: "outside-only",
      pretendToBeVisual: true,
      url: "https://site.test",
    }).window;
    t.after(() => w.close());
    const doc = w.document;
    w.HTMLElement.prototype.showPopover = function () {
      this.dataset.isOpen = "1";
    };
    w.HTMLElement.prototype.hidePopover = function () {
      delete this.dataset.isOpen;
      this.ontoggle?.();
    };
    const matches = w.Element.prototype.matches;
    w.Element.prototype.matches = function (text) {
      if (text === ":popover-open") return !!this.dataset.isOpen;
      return matches.call(this, text);
    };
    w.matchMedia = () => ({ matches: false });
    w.structuredClone = structuredClone;
    w.HTMLElement.prototype.scrollIntoView = () => {};
    for (const name of [
      "i18n",
      "i18n-db",
      "i18n-editor",
      "i18n-gallery-view",
      "i18n-table-controls",
      "clean",
      "row-content",
      "editor",
      "dropdown",
      "picker",
      "record",
      "views",
      "query-rules",
      "table-controls",
      "row-selection",
      "gallery-view",
      "calendar-view",
      "record-templates",
      "db",
    ])
      w.eval(source(name));
    const db = {
      view: "gallery",
      properties: [],
      rows: [
        {
          id: "one",
          title: "First",
          notesHTML:
            '<p>Backup</p><img src="https://invalid.test/img"><img src="/media/photo" onload="bad" srcset="//external.test/x" alt="Photo">',
        },
        { id: "two", title: "Second", notes: "![Diagram](/media/diagram)" },
      ],
    };
    let changes = 0,
      opened;
    const q = (s) => doc.querySelector(s),
      click = (s) => {
        assert.ok(q(s), s);
        q(s).click();
      };
    w.renderDB(q("#d"), db, {
      change() {
        changes++;
      },
      members: [],
    });
    q("#d").openRow = (id) => {
      opened = id;
    };
    assert.equal(q('[data-row="one"] img').getAttribute("src"), "/media/photo");
    assert.doesNotMatch(
      q(".ndb-gallery").innerHTML,
      /srcset|onload|external.test|invalid.test/,
    );
    assert.equal(
      q('[data-row="two"] img').getAttribute("src"),
      "/media/diagram",
    );
    click('[data-row="one"] .ndb-gallery-cover');
    assert.equal(opened, "one");
    q('[data-row="one"] img').dispatchEvent(new w.Event("error"));
    assert.match(q('[data-row="one"]').textContent, /Backup/);
    click("[data-tools]");
    click("[data-gallery-settings]");
    click('button[data-gallery-size="large"]');
    click("button[data-gallery-fit]");
    assert.equal(db.galleryFit, true);
    assert.equal(db.gallerySize, "large");
    assert.equal(changes, 2);
    assert.equal(q(".ndb-gallery").dataset.galleryFit, "true");
    click("[data-menu-back]");
    assert.ok(q("[data-gallery-settings]"));
    const target = q('[data-row="one"]');
    const over = new w.Event("dragover", { bubbles: true, cancelable: true });
    target.dispatchEvent(over);
    assert.equal(over.defaultPrevented, true);
    const drop = new w.Event("drop", { bubbles: true, cancelable: true });
    drop.dataTransfer = { getData: () => "two" };
    target.dispatchEvent(drop);
    assert.equal(db.rows[0].id, "two");
    assert.equal(db.rows[0].status, undefined);
    q("#d")._dbCleanup();
    for (const [lang, access, title] of [
      ["es", { readonly: true }, "Galería"],
      ["fr", { contentOnly: true }, "Galerie"],
    ]) {
      w.AtlasI18n.use(lang);
      const writes = changes;
      w.renderDB(q("#d"), db, {
        ...access,
        members: [],
        change() {
          changes++;
        },
      });
      assert.equal(q(".ndb-gallery").getAttribute("aria-label"), title);
      if (access.readonly) {
        assert.equal(q(".ndb-gallery-card").draggable, false);
        assert.equal(q(".ndb-gallery [data-edit]"), null);
      }
      click("[data-tools]");
      click("[data-gallery-settings]");
      click('button[data-gallery-preview="none"]');
      click('button[data-gallery-size="small"]');
      assert.equal(q(".ndb-gallery img"), null);
      assert.equal(q(".ndb-gallery").dataset.gallerySize, "small");
      assert.equal(changes, writes);
      assert.equal(db.galleryPreview, undefined);
      assert.equal(db.gallerySize, "large");
      q("#d")._dbCleanup();
    }
  },
);
