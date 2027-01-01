import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import ts from "typescript";
import { frontend } from "./frontend.mjs";

test("Browser POSTs send only the Atlas origin and never follow redirects", () => {
  // Under Fetch §3.2, inheriting no-referrer can turn Origin into null on
  // a same-origin POST. Chromium alone does not reproduce this consistently.
  const files = frontend();
  files["/login.html"] = readFileSync(
    new URL("./login.html", import.meta.url),
    "utf8",
  );
  let posts = 0;
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith(".css")) continue;
    const js = file.endsWith(".html")
      ? [...JSDOM.fragment(text).querySelectorAll("script:not([src])")]
          .map((script) => script.textContent)
          .join("\n")
      : text;
    const source = ts.createSourceFile(
      file,
      js,
      ts.ScriptTarget.Latest,
      false,
      ts.ScriptKind.JS,
    );
    function visit(node) {
      if (
        ts.isCallExpression(node) &&
        ["fetch", "window.fetch", "globalThis.fetch"].includes(
          node.expression.getText(source),
        )
      ) {
        const [url, options] = node.arguments;
        const where = file + " fetch(" + url.getText(source) + ")";
        assert.ok(options && ts.isObjectLiteralExpression(options), where);
        const values = new Map();
        for (const prop of options.properties) {
          assert.ok(prop.name && !ts.isComputedPropertyName(prop.name), where);
          const value = prop.initializer;
          values.set(
            prop.name.text,
            value && ts.isStringLiteralLike(value) ? value.text : null,
          );
        }
        assert.ok(values.get("method"), where + " requires an explicit method");
        if (values.get("method").toUpperCase() === "POST") {
          posts++;
          assert.equal(values.get("mode"), "same-origin", where + " mode");
          assert.equal(
            values.get("referrerPolicy"),
            "origin",
            where + " referrerPolicy",
          );
          assert.equal(values.get("redirect"), "error", where + " redirect");
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  assert.ok(posts >= 9, "Check the login, app, and editor POSTs");
});
