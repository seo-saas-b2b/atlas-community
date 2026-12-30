import test from "node:test";
import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { libsqlDatabase, endpoint } from "./libsql.mjs";
const origin = "https://example.test";
test("libSQL batch rolls back completely and records row counts", async (t) => {
  const c = createClient({ url: "file::memory:" });
  t.after(() => c.close());
  const db = libsqlDatabase(c);
  await db.prepare("CREATE TABLE sample(id INTEGER PRIMARY KEY)").run();
  const insert = db.prepare("INSERT INTO sample VALUES(?)").bind(1);
  await assert.rejects(db.batch([insert, insert]));
  assert.equal(
    await db.prepare("SELECT count(*) as n FROM sample").first("n"),
    0,
  );
  assert.equal((await insert.run()).meta.changes, 1);
});
test("Rewritten URLs use only the exact production origin and ignore untrusted IP headers", () => {
  const send = (path, o = origin) =>
    endpoint(
      new Request(o + path, { headers: { "cf-connecting-ip": "test" } }),
      { ATLAS_ORIGIN: origin },
    );
  assert.equal(send("/", "https://preview.test"), null);
  assert.equal(send("/api/entry?atlas_route=bad&atlas_route=other"), null);
  const req = send("/api/entry?atlas_route=api%2Fload&id=42");
  assert.equal(req.url, origin + "/api/load?id=42");
  assert.equal(req.headers.has("cf-connecting-ip"), false);
});
