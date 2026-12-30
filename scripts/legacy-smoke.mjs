// Load a synthetic, already-activated installation without bootstrapping it.
import assert from "node:assert/strict";
import { openSQLite } from "./sqlite.mjs";
import { authSchema, digest } from "../cloudflare/auth.mjs";
import { appSchema, d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { gzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
export async function testLegacy(worker) {
  const db = openSQLite(":memory:");
  try {
    const apply = (s, ...a) =>
      db
        .prepare(s)
        .bind(...a)
        .run();
    const origin = "https://existing.example.test";
    const id = "a".repeat(32),
      html = "<p>One</p>";
    const page = {
      id,
      source: "https://app.notion.com/p/" + id,
      icon: "page",
      title: "Example",
      html,
    };
    const content = JSON.stringify({ pages: [page] });
    const presentation = {
      styles: [
        [
          html.length,
          await digest(id + "\n" + html),
          false,
          [
            [
              [3, 0, "<strong>"],
              [6, 0, "</strong>"],
            ],
          ],
        ],
      ],
      icons: [[await digest(id + "\npage"), "li:archive"]],
    };
    const env = {
      ATLAS_ORIGIN: origin,
      ATLAS_PROFILE: "legacy-v18",
      ATLAS_PRESENTATION: gzipSync(JSON.stringify(presentation)).toString(
        "base64",
      ),
      DB: db,
    };
    const secret = () => randomBytes(32).toString("hex");
    const pwd = secret(),
      salt = secret();
    for (const s of [
      ...authSchema,
      ...appSchema,
      "CREATE TABLE atlas_private(id INTEGER PRIMARY KEY,uid TEXT,ownerEmail TEXT,ownerName TEXT,storageKey TEXT,version INTEGER,verified INTEGER)",
      "CREATE TABLE atlas_imports(name TEXT PRIMARY KEY,objectName TEXT)",
    ])
      await apply(s);
    await apply(
      "INSERT INTO atlas_owner VALUES(1,NULL,?,?,?)",
      secret(),
      salt,
      await digest("atlas-verifier:v1:" + salt + ":" + pwd),
    );
    await apply(
      "INSERT INTO atlas_private VALUES(1,'prior-user','legacy@example.invalid','Owner',?,18,1)",
      randomBytes(32).toString("base64"),
    );
    await apply(
      "INSERT INTO people(id,name,email) VALUES('prior-user','Owner','legacy@example.invalid')",
    );
    await apply(
      "INSERT INTO members VALUES('prior-space','prior-user','owner')",
    );
    await apply(
      "INSERT INTO spaces(id,name,icon,version,ref,acl) VALUES('prior-space','Sample','layers',39,'snap/prior','{}')",
    );
    await apply("INSERT INTO atlas_imports VALUES('atlas-src2','import/2')");
    const bucket = d1Bucket(db);
    await bucket.put("snap/prior", content);
    await bucket.put("import/2", "Original document");
    let cookie = "";
    async function send(path, body, expected = 200) {
      const res = await worker.fetch(
        new Request(origin + path, {
          method: body ? "POST" : "GET",
          headers: { origin, cookie, "content-type": "application/json" },
          body: body ? JSON.stringify(body) : undefined,
        }),
        env,
      );
      assert.equal(res.status, expected, path);
      return res;
    }
    await send("/media/atlas-src2", null, 401);
    const auth = await send("/_atlas/login", { password: pwd });
    cookie = auth.headers.get("set-cookie").split(";")[0];
    const state = await (await send("/api/load", { id: "prior-space" })).json();
    assert.equal(state.version, 39);
    assert.equal(state.role, "owner");
    assert.equal(state.iconHints[id], "li:archive");
    assert.equal(state.formatting[id], "<p><strong>One</strong></p>");
    assert.equal(state.data.pages[0].html, html);
    assert.equal(
      await (await send("/media/atlas-src2")).text(),
      "Original document",
    );
    await send("/api/importList", {});
    const j = await (
      await send("/api/importStart", { name: "New", mode: "mcp" })
    ).json();
    await send("/api/importDiscard", { workspaceId: j.workspaceId });
    assert.equal(await (await bucket.get("snap/prior")).text(), content);
    assert.equal(
      (await db.prepare("SELECT count(*) AS n FROM members").first()).n,
      1,
    );
    assert.equal(
      (await db.prepare("SELECT count(*) AS n FROM atlas_imports").first()).n,
      1,
    );
    assert.equal(
      await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE name='atlas_installation'",
        )
        .first(),
      null,
    );
    console.log(
      "OK · existing owner, unchanged snapshot and membership, display overrides and legacy attachment",
    );
  } finally {
    db.close();
  }
}
