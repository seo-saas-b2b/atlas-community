import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const js = (name) =>
  readFileSync(new URL("./ui/" + name + ".js", import.meta.url), "utf8");
const packages = [
  "decoration",
  "library",
  "formulas",
  "editor",
  "picker",
  "db",
  "app",
  "sharing",
  "sealed-page",
  "discussion",
  "history",
  "collab",
  "views",
  "table-controls",
  "row-selection",
  "csv-import",
  "calendar-view",
  "gallery-view",
  "record-templates",
  "query-rules",
  "readers",
  "teamspaces",
  "conditional-color",
  "automations",
  "view-settings",
].map((name) => js("i18n-" + name));
function boot(initial) {
  const storage = new Map([["atlas.language", initial]]);
  const context = {
    document: { documentElement: {} },
    localStorage: {
      getItem: (key) => storage.get(key),
      setItem: (k, v) => storage.set(k, v),
    },
    navigator: { language: "fr-FR" },
  };
  context.window = context;
  runInNewContext([js("i18n"), ...packages].join("\n"), context);
  return { context, storage, i18n: context.AtlasI18n };
}
test("English first, including on a French device, and a supported user preference takes precedence", () => {
  const { context, storage, i18n } = boot();
  assert.equal(i18n.lang, "en");
  assert.equal(i18n.t("Paramètres"), "Settings");
  assert.equal(boot("de").i18n.lang, "en");
  assert.equal(boot("fr").i18n.lang, "fr");
  for (const [code, label, due, lang] of [
    ["es", "Ajustes", "Fecha límite", "es-ES"],
    ["fr", "Paramètres", "Échéance", "fr-FR"],
    ["en", "Settings", "Due date", "en-GB"],
  ]) {
    i18n.use(code);
    assert.equal(i18n.locale, lang);
    assert.equal(i18n.t("Paramètres"), label);
    assert.equal(i18n.t("Échéance"), due);
    assert.equal(storage.get("atlas.language"), code);
    assert.equal(context.document.documentElement.lang, code);
  }
});
test("messages are complete, cover the editable views and preserve placeholders", () => {
  const keys = new Map();
  const ctx = {
    window: {
      AtlasI18n: {
        register: (dict) =>
          Object.entries(dict).forEach(([key, pair]) => keys.set(key, pair)),
      },
    },
  };
  runInNewContext(packages.join("\n"), ctx);
  const params = (s) => s.match(/\{\d+\}/g)?.sort() ?? [];
  for (const [key, pair] of keys) {
    assert.equal(pair.length, 2, key);
    for (const translation of pair) {
      assert.ok(translation.trim(), key);
      assert.deepEqual(params(translation), params(key), key);
    }
  }
  for (const name of [
    "app",
    "clean",
    "sharing",
    "member-excerpts",
    "sealed-page",
    "discussion",
    "history",
    "collab-ui",
    "views",
    "table-controls",
    "row-selection",
    "csv-import",
    "calendar-view",
    "gallery-view",
    "record-templates",
    "query-rules",
    "decoration",
    "formulas",
    "formula-editor",
    "cell-tools",
    "editor",
    "picker",
    "db",
    "record",
    "row-content",
  ]) {
    const source = js(name);
    for (const [, key] of source.matchAll(
      /\btr\(\s*("(?:\\.|[^"\\])*")\s*[,)]/g,
    )) {
      assert.ok(keys.has(JSON.parse(key)), name + " missing " + key);
    }
  }
});
test("switch display language without changing stored names, options or dates", () => {
  const { context, i18n } = boot();
  const imported = { fieldAliases: { status: "prop_3" } };
  for (const [lang, action, month] of [
    ["en", "In progress", "Dec"],
    ["fr", "En cours", "déc"],
    ["es", "En curso", "dic"],
  ]) {
    i18n.use(lang);
    runInNewContext(js("picker"), context);
    assert.equal(i18n.label(imported, "status", "En cours"), "En cours");
    assert.equal(i18n.label({}, "status", "En cours"), action);
    assert.equal(
      i18n.label({}, "status", "My custom status"),
      "My custom status",
    );
    assert.equal(i18n.label({}, "tag", "En cours"), "En cours");
    const val = context.AtlasPicker.display(
      { type: "datetime" },
      "2026-12-31T14:00",
    );
    assert.ok(val.includes(month) && val.includes("14:00"), val);
  }
});
