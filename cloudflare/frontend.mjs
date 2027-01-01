import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";
const read = (file) =>
  readFileSync(new URL("../worker/ui/" + file, import.meta.url), "utf8");
const concatenate = (parts) =>
  parts
    .map((p) => (p.endsWith(".js") || p.endsWith(".css") ? read(p) : p))
    .join("\n");
// Render authenticator QR codes entirely on the device. Never pass a setup
// URI to a third-party image service or create a network URL for it.
let qr;
function localQRCode() {
  const base = new URL("../", import.meta.url);
  const notice = ["qrcode/license", "dijkstrajs/LICENSE.md"]
    .map((file) => readFileSync(new URL("node_modules/" + file, base), "utf8"))
    .join("\n");
  qr ??= buildSync({
    stdin: {
      contents:
        'import qr from "qrcode"; window.AtlasQR = (canvas, uri) => qr.toCanvas(canvas,uri,{margin:4,scale:6,errorCorrectionLevel:"M"});',
      resolveDir: fileURLToPath(base),
    },
    banner: { js: "/*!" + notice + "*/" },
    bundle: true,
    write: false,
    platform: "browser",
    format: "iife",
    minify: true,
    target: "es2022",
  }).outputFiles[0].text;
  return qr;
}
export function frontend() {
  return {
    "/index.html": read("index.html"),
    "/app.js": read("app.js"),
    "/vault.js": concatenate(["vault-crypto.js","vault.js"]),
    "/theme.js": read("theme.js"),
    "/record.css": read("record.css"),
    "/picker.css": read("picker.css"),
    "/editor.css": read("editor.css"),
    "/style.css": concatenate([
      "style.css",
      "sharing.css",
      "discussion.css",
      "collab.css",
      "history.css",
      "decoration.css",
      "library.css",
      "readers.css",
      "teamspaces.css",
      "import-wizard.css",
      "security.css",
      "members.css",
      "vault.css",
    ]),
    "/db.css": concatenate([
      "db.css",
      "table-controls.css",
      "conditional-color.css",
      "automations.css",
      "formulas.css",
      "cell-tools.css",
      "query-rules.css",
      "views.css",
      "row-selection.css",
      "gallery-view.css",
      "record-templates.css",
      "calendar-view.css",
      "csv-import.css",
    ]),
    "/atlas-ui.js": concatenate([
      "i18n.js",
      "i18n-readers.js",
      "i18n-teamspaces.js",
      "teamspaces.js",
      "i18n-conditional-color.js",
      "i18n-view-settings.js",
      "i18n-automations.js",
      "i18n-formulas.js",
      "i18n-library.js",
      "i18n-decoration.js",
      "i18n-editor.js",
      "i18n-picker.js",
      "i18n-db.js",
      "i18n-app.js",
      "i18n-sharing.js",
      "i18n-discussion.js",
      "i18n-history.js",
      "i18n-collab.js",
      "i18n-calendar-view.js",
      "calendar-view.js",
      "i18n-record-templates.js",
      "record-templates.js",
      "i18n-gallery-view.js",
      "gallery-view.js",
      "i18n-csv-import.js",
      "csv-import.js",
      "i18n-row-selection.js",
      "row-selection.js",
      "i18n-table-controls.js",
      "i18n-query-rules.js",
      "i18n-views.js",
      "reconcile.js",
      "save-sync.js",
      "formulas.js",
      "formula-editor.js",
      "cell-tools.js",
      "table-controls.js",
      "query-rules.js",
      "conditional-color.js",
      "readers.js",
      "automations.js",
      "views.js",
      "icons.js",
      "decoration.js",
      "collab-ui.js",
      "sharing.js",
      "discussion.js",
      "history.js",
      "inline-marks.js",
      "block-clipboard.js",
      "window.activateAtlasWidgets = function () {",
      "clean.js",
      "row-content.js",
      "notion-archive.js",
      "import-coordinator.js",
      "import-wizard.js",
      localQRCode(),
      "security.js",
      "send-review.js",
      "screen-privacy.js",
      "members.js",
      "editor.js",
      "picker.js",
      "record.js",
      "db.js",
      "};",
    ]),
  };
}
