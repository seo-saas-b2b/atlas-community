// Load a synthetic, already-activated installation without bootstrapping it.
import assert from "node:assert/strict";
import { openSQLite } from "./sqlite.mjs";
import { authSchema, digest } from "../cloudflare/auth.mjs";
import { appSchema, d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { gzipSync } from "node:zlib";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// Exercise the browser's real envelope format on each storage adapter. Only
// encrypted records are given to the Worker. Keys stay in this local fixture.
export async function syntheticVault(account, revision = 1, full = false) {
  const window = {};
  runInNewContext(
    readFileSync(
      new URL("../worker/ui/vault-crypto.js", import.meta.url),
      "utf8",
    ),
    { window, crypto, atob, btoa, TextEncoder, TextDecoder },
  );
  const client = window.AtlasVaultCrypto;
  const salt = client.salt();
  const key = await client.derive(randomBytes(32).toString("base64"), salt);
  const notes = [
    {
      title: "Fictional private note",
      body: "Local only",
      files: [
        {
          name: "example.txt",
          data: Buffer.from("A fictional attachment").toString("base64"),
        },
      ],
    },
  ];
  if (full) notes[0].body += "x".repeat(client.limit - client.size(notes));
  const record = {
    ...(await client.encrypt(notes, key, account, revision, salt)),
  };
  return {
    write: { account, record },
    async verify(response) {
      const found = await response.json();
      assert.ok(
        found.record?.payload === record.payload,
        "The encrypted payload must survive storage",
      );
      assert.deepEqual(Object.keys(found), ["record"]);
      assert.deepEqual(found.record, record);
      const decoded = await client.decrypt(found.record, key, account);
      assert.ok(
        JSON.stringify(decoded) === JSON.stringify(notes),
        "The original client can open the retrieved vault",
      );
    },
  };
}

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
      // Start with the two-column session table of earlier installations.
      // Sign-in must add its own columns, without reinitializing the owner.
      "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY NOT NULL, expires INTEGER NOT NULL)",
      ...authSchema.filter((sql) => /atlas_(owner|attempts) /.test(sql)),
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
    const account = "prior-user";
    const fixture = await syntheticVault(account);
    await send("/api/vault", { account: "owner" }, 403);
    await send("/api/vault", fixture.write);
    await send("/api/vault", fixture.write, 409);
    await fixture.verify(await send("/api/vault", { account }));
    const state = await (await send("/api/load", { id: "prior-space" })).json();
    assert.ok(!JSON.stringify(state).includes(fixture.write.record.payload));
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
      "OK · existing owner, personal vault, unchanged snapshot and membership, display overrides and legacy attachment",
    );
  } finally {
    db.close();
  }
}
