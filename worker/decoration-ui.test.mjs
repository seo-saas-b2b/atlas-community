import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (error) {
  if (error.code !== "MODULE_NOT_FOUND") throw error;
}
const domTest = (label, fn) =>
  test(
    label,
    { skip: JSDOM ? false : "Install jsdom to run header tests" },
    fn,
  );
const tick = () => new Promise((resolve) => setImmediate(resolve));
function fixture(t, lang = "en") {
  const { window: w } = new JSDOM(
    '<!DOCTYPE html><body><main></main><button id="launch">Launch</button><dialog id="sheet" open>Record</dialog></body>',
    {
      url: "https://atlas.test",
      runScripts: "outside-only",
      pretendToBeVisual: true,
    },
  );
  t.after(() => w.close());
  w.matchMedia = () => ({ matches: false });
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new w.Event("close"));
  };
  const sources = [
    "i18n",
    "i18n-app",
    "i18n-editor",
    "i18n-db",
    "i18n-gallery-view",
    "i18n-decoration",
    "icons",
    "dropdown",
    "decoration",
  ].map((k) =>
    readFileSync(new URL("./ui/" + k + ".js", import.meta.url), "utf8"),
  );
  w.eval(sources.join("\n"));
  w.AtlasI18n.use(lang);
  const q = (s) => w.document.querySelector(s),
    all = (s) => [...w.document.querySelectorAll(s)];
  const values = [],
    onPick = (v) => values.push(v),
    anchor = q("#launch");
  return { w, q, all, ui: w.AtlasDecoration, values, onPick, anchor };
}
domTest(
  "Search multilingual icons and select an icon without closing a parent record",
  (t) => {
    const { w, q, all, ui, values, onPick, anchor } = fixture(t, "es");
    ui.chooseIcon({ current: "page", anchor, onPick, nativeOnly: true });
    assert.equal(q(".dec-tab").textContent, "Iconos");
    assert.ok(all(".dec-grid button").length >= 275);
    assert.equal(q('[data-tab="link"]'), null);
    const input = q("input");
    input.value = "cohete";
    input.dispatchEvent(new w.Event("input"));
    const matches = all(".dec-grid button:not([hidden])");
    assert.equal(matches.length, 1);
    matches[0].click();
    assert.equal(values[0], "li:rocket");
    assert.match(ui.icon(values[0], 22), /svg width="22"/);
    assert.equal(q("#sheet").open, true);
    assert.equal(q("dialog.dec-menu"), null);
    ui.chooseIcon({ current: values[0], anchor, onPick });
    q('[data-tab="emoji"]').click();
    assert.ok(all(".dec-grid button").length > 220);
    q('[data-dec="remove"]').click();
    assert.equal(values[1], "");
  },
);
domTest(
  "Cover picker, reposition, cancel, download control, remove and read-only protections",
  (t) => {
    const { w, q, all, ui, values, onPick, anchor } = fixture(t, "fr");
    ui.chooseCover({ current: {}, onPick, anchor });
    assert.equal(all(".dec-gallery button").length, 10);
    all(".dec-gallery button")[1].click();
    const current = values[0];
    assert.equal(current.coverStyle, "sand");
    q("main").innerHTML = ui.cover(current, false);
    const element = q(".page-cover");
    ui.bindCover({ element, current, onPick });
    assert.ok(q('[data-dec="download"]'));
    q('[data-dec="position"]').click();
    let input = q('input[type="range"]');
    input.value = "72";
    input.dispatchEvent(new w.Event("input"));
    assert.equal(element.style.getPropertyValue("--dec-y"), "72%");
    q('[data-dec="cancel"]').click();
    assert.equal(element.style.getPropertyValue("--dec-y"), "50%");
    q('[data-dec="position"]').click();
    q('input[type="range"]').value = "10";
    q('[data-dec="apply"]').click();
    assert.equal(values[1].coverPosition, 10);
    assert.doesNotMatch(ui.cover(current, true), /button/);
    q('[data-dec="change"]').click();
    q('.dec-footer [data-dec="remove"]').click();
    assert.equal(ui.cover(values[2], false), "");
  },
);
domTest(
  "Images accept Atlas uploads, reject unsafe links and never use arbitrary URLs from stored content",
  async (t) => {
    const { w, q, ui, values, onPick, anchor } = fixture(t);
    const upload = async () => ({ url: "/media/abc-42" });
    ui.chooseIcon({ current: "table", anchor, onPick, upload });
    q('[data-tab="link"]').click();
    q('input[type="url"]').value = "javascript:alert(0)";
    q("form").dispatchEvent(new w.Event("submit", { cancelable: true }));
    await tick();
    assert.match(q(".dec-status").textContent, /HTTPS/);
    assert.equal(values.length, 0);
    q('[data-tab="upload"]').click();
    const input = q('input[type="file"]');
    Object.defineProperty(input, "files", {
      value: [new w.File(["imaginary"], "test.png", { type: "image/png" })],
    });
    input.dispatchEvent(new w.Event("change"));
    await tick();
    assert.equal(values[0], "/media/abc-42");
    assert.match(ui.icon(values[0]), /src="\/media\/abc-42"/);
    for (const bad of [
      '" onerror="alert(1)',
      "/media/../file",
      "https://tracker.test/pixel",
      "javascript:alert(1)",
      "data:text/html,test",
    ]) {
      assert.doesNotMatch(ui.icon(bad), /<img|onerror|tracker/);
      assert.doesNotMatch(
        ui.cover({ cover: true, coverImage: bad }, false),
        /onerror|tracker|javascript:|<img/,
      );
    }
  },
);
domTest(
  "Unsplash only loads on demand and selected photos retain attribution",
  (t) => {
    const { q, all, ui, values, onPick, anchor } = fixture(t);
    ui.chooseCover({ current: {}, onPick, anchor });
    assert.equal(q('img[src*="unsplash.com"]'), null);
    q('[data-tab="unsplash"]').click();
    assert.equal(all(".dec-photos a").length, 10);
    q(".dec-photos button").click();
    assert.match(ui.cover(values[0], true), /unsplash.com\/photos\//);
    assert.match(ui.cover(values[0], true), /referrerpolicy="no-referrer"/);
  },
);

function searchPhotos(f, query, submit = true) {
  const input = f.q("[data-photo-query]");
  input.value = query;
  input.dispatchEvent(new f.w.Event("input"));
  if (submit) f.q("[data-photo-submit]").click();
}
const image = (id) => ({
  id,
  src: "https://images.unsplash.com/photo-" + id + "?ixid=abc&fit=crop&w=1080",
  thumb: "https://images.unsplash.com/photo-" + id + "?ixid=abc&w=370",
  alt: 'Forest "onerror" <img>',
  photographer: "Ada <script>1</script>",
  profile: "https://unsplash.com/@ada",
  link: "https://unsplash.com/photos/green-" + id,
  downloadLocation:
    "https://api.unsplash.com/photos/" + id + "/download?ixid=abc",
});

domTest(
  "filter curated covers across languages, reset, open encoded search and paste a CDN link",
  async (t) => {
    const f = fixture(t, "fr"),
      { q, all, ui, values, onPick, anchor, w } = f;
    const requests = [];
    ui.setPhotos(async (req) => {
      requests.push(req);
      return { configured: false };
    });
    ui.chooseCover({ current: {}, anchor, onPick });
    q('[data-tab="unsplash"]').click();
    assert.equal(q("[data-photo-query]").placeholder, "Rechercher des photos");
    for (const word of ["FORET", "bosque", "green forest"]) {
      searchPhotos(f, word, false);
      assert.equal(all(".dec-photos button").length, 1);
      assert.match(q(".dec-photos img").alt, /Forêt/);
    }
    assert.equal(
      requests.length,
      0,
      "typing does not send anything to a provider",
    );
    searchPhotos(f, "café & sunset #1");
    await tick();
    assert.equal(requests.length, 1);
    assert.match(q(".dec-photo-state").textContent, /locale/);
    const a = q("[data-photo-site]");
    assert.equal(a.target, "_blank");
    assert.match(a.rel, /noopener/);
    const link = new URL(a.href);
    assert.equal(link.origin, "https://unsplash.com");
    assert.equal(
      decodeURIComponent(link.pathname),
      "/s/photos/café & sunset #1",
    );
    assert.equal(link.searchParams.get("utm_source"), "atlas");
    q("[data-photo-clear]").click();
    assert.equal(q("[data-photo-query]").value, "");
    assert.equal(all(".dec-photos button").length, 10);
    q("[data-photo-paste]").click();
    const paste = (url) => {
      q(".dec-url input").value = url;
      q(".dec-url").dispatchEvent(new w.Event("submit", { cancelable: true }));
    };
    paste("https://images.unsplash.com.fake.test/photo-test");
    assert.equal(values.length, 0);
    paste(image("forest123").src);
    assert.equal(values[0].coverImage, image("forest123").src);
  },
);

domTest(
  "live search and paging hotlink CDN images, keep credits and track only chosen results",
  async (t) => {
    const f = fixture(t, "es");
    const { q, all, ui, values, onPick, anchor } = f;
    const calls = [];
    const first = image("first123"),
      next = image("second456");
    ui.setPhotos(async (req) => {
      calls.push(JSON.parse(JSON.stringify(req)));
      if (req.download) return { configured: true };
      return {
        configured: true,
        items:
          req.page === 1
            ? [
                first,
                { ...image("invalid"), src: "https://tracking.test/px" },
                { ...image("unsafe"), profile: "javascript:alert(1)" },
              ]
            : [first, next],
        more: req.page === 1,
      };
    });
    ui.chooseCover({
      current: { title: "Private", notes: "Confidential" },
      onPick,
      anchor,
    });
    q('[data-tab="unsplash"]').click();
    searchPhotos(f, "bosque");
    await tick();
    assert.deepEqual(calls, [{ query: "bosque", page: 1, language: "es" }]);
    assert.equal(all(".dec-photos img").length, 1);
    assert.equal(q(".dec-photos img").src, first.thumb);
    assert.equal(q(".dec-photos script"), null);
    assert.equal(q("[data-photo-more]").hidden, false);
    q("[data-photo-more]").click();
    await tick();
    assert.equal(calls[1].page, 2);
    assert.equal(all(".dec-photos img").length, 2);
    assert.equal(q("[data-photo-more]").hidden, true);
    all(".dec-photos button")[1].click();
    assert.deepEqual(calls[2], {
      download: next.id,
      downloadLocation: next.downloadLocation,
    });
    assert.equal(calls.length, 3);
    assert.equal(values[0].coverImage, next.src);
    q("main").innerHTML = ui.cover(JSON.parse(JSON.stringify(values[0])), true);
    assert.equal(q("main .art").src, next.src);
    assert.equal(q("main .art").alt, next.alt);
    assert.equal(q("main script"), null);
    const links = all("main .dec-credit a");
    assert.equal(links.length, 2);
    assert.equal(links[0].textContent, next.photographer);
    assert.equal(new URL(links[0].href).pathname, "/@ada");
    assert.equal(
      new URL(links[1].href).searchParams.get("utm_medium"),
      "referral",
    );
    assert.doesNotMatch(
      ui.cover({ ...values[0], coverPhoto: '{"link":"javascript:e"}' }, true),
      /javascript:|dec-credit/,
    );
  },
);

domTest(
  "stale and failed online requests preserve current results and tab",
  async (t) => {
    const f = fixture(t);
    const { q, ui, onPick, anchor } = f;
    let resolveFirst;
    ui.setPhotos(async ({ query }) => {
      if (query === "old")
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      if (query === "error") throw Error("offline");
      return { configured: true, items: [image("recent1")], more: false };
    });
    ui.chooseCover({ current: {}, onPick, anchor });
    q('[data-tab="unsplash"]').click();
    searchPhotos(f, "old");
    searchPhotos(f, "new");
    await tick();
    resolveFirst({ configured: true, items: [image("older1")] });
    await tick();
    assert.equal(q(".dec-photos img").src, image("recent1").thumb);
    searchPhotos(f, "error");
    await tick();
    assert.match(q(".dec-photo-state").textContent, /unavailable/);
    assert.equal(q("[data-photo-submit]").disabled, false);
    searchPhotos(f, "old");
    q('[data-tab="gallery"]').click();
    resolveFirst({ configured: true, items: [image("older1")] });
    await tick();
    assert.ok(q(".dec-gallery"));
    assert.equal(q(".dec-photos"), null);
  },
);
