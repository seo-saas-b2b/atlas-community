import assert from "node:assert/strict";
import "./ui/clean.js";
import "./ui/row-content.js";

const { rowContentHTML: html, rowContentText: text } = globalThis;
const id = "a".repeat(32),
  child = "b".repeat(32),
  block = "c".repeat(32);
const pages = [
  { id, title: "Projets", db: { rows: [{ id: child, title: "La fiche" }] } },
];
const render = (notes, extra = {}) =>
  html({ id: child, notes, ...extra }, pages);

assert.equal(render(""), "");
assert.equal(render("corps original", { notesHTML: "" }), "");
assert.equal(
  render("ancien", { notesHTML: "<h2>Nouveau</h2>" }),
  "<h2>Nouveau</h2>",
);

const input =
  "## Un titre\n\n- [ ] **Première**\n  - Envoyer [un message](mailto:a@example.com)\n- [x] Fini\n\n---\n\n> Citation";
const checklist = render(input);
assert.equal(
  checklist,
  '<h2>Un titre</h2><ul><li data-task="true"><input type="checkbox" disabled><strong>Première</strong><ul><li>Envoyer <a href="mailto:a@example.com">un message</a></li></ul></li><li data-task="true"><input type="checkbox" checked disabled>Fini</li></ul><hr><blockquote>Citation</blockquote>',
);
assert.equal(
  text(checklist),
  "Un titre\n[ ] Première\n  - Envoyer un message\n[x] Fini\n---\nCitation",
);
assert.equal(text(render("3. Un\n4. Deux")), "3. Un\n4. Deux");
assert.equal(
  render("<b>Contenu</b> <br />• Liste\n• Deux"),
  "<p><b>Contenu</b></p><ul><li>Liste</li><li>Deux</li></ul>",
);
assert.equal(text(render("<b>Titre</b><br />Suite")), "Titre\nSuite");
assert.equal(text(render("10 < 24 & 12 > 6")), "10 < 24 & 12 > 6");
assert.equal(
  render("<code><article></code>"),
  "<p><code>&lt;article&gt;</code></p>",
);
assert.equal(
  render("```html\n<script>literal</script>\n```"),
  "<pre><code>&lt;script&gt;literal&lt;/script&gt;</code></pre>",
);
assert.equal(
  text(
    "<table><tbody><tr><th>A</th><th>B</th></tr><tr><td>1</td><td>2</td></tr></tbody></table>",
  ),
  "A\tB\n1\t2",
);
assert.equal(
  render(
    '<page url="https://app.notion.com/p/' +
      id +
      '">\nLien\n</page>\n<mention url="https://app.notion.com/p/' +
      child +
      '" />',
  ),
  '<p><a href="#page=' +
    id +
    '">Lien</a></p><p><a href="#page=' +
    id +
    "&amp;row=" +
    child +
    '">La fiche</a></p>',
);
const file =
  "notion-file-block://" +
  block +
  "/" +
  child +
  "?space_id=" +
  id +
  "&name=image.png";
const image = '<image source="' + file + '" />';
assert.equal(
  render(image, { notionMedia: { [file]: "/media/atlas-demo.png" } }),
  '<figure><img src="/media/atlas-demo.png" alt=""></figure>',
);
assert.equal(
  render(image, { notionMedia: { [file]: "//example.com/missing" } }),
  '<p><a href="https://www.notion.so/' +
    child +
    "#" +
    block +
    '">Voir l’image dans Notion</a></p>',
);
assert.equal(
  render("![Schéma](https://example.com/image.png)"),
  '<p><a href="https://example.com/image.png">Schéma</a></p>',
);
assert.equal(
  render("![Schéma](/media/avatar)"),
  '<figure><img src="/media/avatar" alt="Schéma"></figure>',
);
assert.equal(render("[Lien](javascript:alert(1))"), "<p>Lien</p>");
assert.equal(
  render('<script>alert(1)</script><b onclick="bad()">Hello</b>'),
  "<p><b>Hello</b></p>",
);
assert.equal(render('<a href="//example.com">Lien</a>'), "<p>Lien</p>");
assert.equal(
  render("https://example.com/a?foo=2&bar=3"),
  '<p><a href="https://example.com/a?foo=2&amp;bar=3">https://example.com/a?foo=2&amp;bar=3</a></p>',
);
assert.equal(
  render("| Col A | Col B |\n| --- | --- |\n| A | B |"),
  "<table><tbody><tr><th>Col A</th><th>Col B</th></tr><tr><td>A</td><td>B</td></tr></tbody></table>",
);
assert.equal(text(render('<todo checked="true">\nLire\n</todo>')), "[x] Lire");
assert.equal(
  render('<h2 color="blue">\nDécisions\n</h2>'),
  '<h2 data-ink="blue">Décisions</h2>',
);
assert.equal(
  render('<callout icon="x">\nA\nB\n</callout>'),
  "<blockquote>A<br>B</blockquote>",
);
assert.equal(
  render("[Un lien](<https://example.com/a_(b)>)"),
  '<p><a href="https://example.com/a_(b)">Un lien</a></p>',
);
assert.equal(
  render("[Un titre \\[exemple\\] \\| suite](https://example.com/page)"),
  '<p><a href="https://example.com/page">Un titre [exemple] | suite</a></p>',
);
assert.equal(
  render('<toggle heading="h2">\nRésumé\n\nAutre\n</toggle>'),
  "<h2>Résumé</h2><p>Autre</p>",
);
assert.equal(
  text(render('<todo checked="false">\n  Parent\n  - [x] Enfant\n</todo>')),
  "[ ] Parent\n  [x] Enfant",
);
assert.equal(
  render(
    '<unknown url="https://app.notion.com/p/' +
      id +
      "#" +
      block +
      '" alt="Autre" />',
  ),
  '<p><a href="https://www.notion.so/' + id + "#" + block + '">Autre</a></p>',
);
assert.equal(
  render("<ul>\n<li>\nUn\n</li>\n<li>\nDeux\n</li>\n</ul>"),
  "<ul><li>Un</li><li>Deux</li></ul>",
);
assert.equal(render('<date start="2026-12-01" />'), "<p>2026-12-01</p>");
assert.equal(
  render("<file source='" + file + "' />", {
    notionMedia: { [file]: "/media/atlas-demo.pdf" },
  }),
  '<p><a href="/media/atlas-demo.pdf">Pièce jointe</a></p>',
);
assert.equal(
  render(image, { notionMedia: { [file]: { url: "/media/atlas-demo.png" } } }),
  '<figure><img src="/media/atlas-demo.png" alt=""></figure>',
);
assert.equal(
  render(image, {
    notionMedia: { [file]: { url: "https://example.com/image.png" } },
  }),
  render(image),
);
console.log("Atlas rich row conversion and text projection tests passed");
