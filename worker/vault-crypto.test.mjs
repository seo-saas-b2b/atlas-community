import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { runInNewContext } from "node:vm";

function device() {
  const view = {
    window: {},
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    crypto,
    Uint8Array,
  };
  runInNewContext(
    readFileSync(new URL("./ui/vault-crypto.js", import.meta.url), "utf8"),
    view,
  );
  return view.window.AtlasVaultCrypto;
}
const sample = {
  title: "Fictional 研修",
  body: "Résumé of a training session",
  files: [{ name: "notes-sample.txt", data: btoa("lesson") }],
};
const uid = "synthetic-owner";
const pass = () => randomBytes(24).toString("base64");
test("Vault round trip on a second device keeps the key non-extractable and the wire free of text", async () => {
  const desktop = device(),
    mobile = device();
  const phrase = pass(),
    salt = desktop.salt(),
    key = await desktop.derive(phrase, salt);
  assert.equal(key.extractable, false);
  assert.equal(key.algorithm.name, "AES-GCM");
  assert.equal(key.algorithm.length, 256);
  const note = await desktop.encrypt([sample], key, uid, 1, salt);
  const second = await desktop.encrypt([sample], key, uid, 2, salt);
  assert.notEqual(note.iv, second.iv);
  assert.equal(atob(note.iv).length, 12);
  assert.notEqual(second.payload, note.payload);
  assert.deepEqual(Object.keys(note).sort(), [
    "iv",
    "payload",
    "revision",
    "salt",
  ]);
  const wire = JSON.stringify(note);
  for (const value of [
    phrase,
    sample.title,
    sample.body,
    sample.files[0].name,
    sample.files[0].data,
  ])
    assert(!wire.includes(value));
  const opened = await mobile.decrypt(
    JSON.parse(wire),
    await mobile.derive(phrase, note.salt),
    uid,
  );
  assert.deepEqual(JSON.parse(JSON.stringify(opened)), [sample]);
});
test("Vault rejects incorrect credentials, modified data and movement between accounts or revisions", async () => {
  const c = device(),
    salt = c.salt(),
    key = await c.derive(pass(), salt);
  const doc = await c.encrypt([sample], key, uid, 4, salt);
  await assert.rejects(c.decrypt(doc, await c.derive(pass(), salt), uid));
  await assert.rejects(c.decrypt(doc, key, "other"));
  for (const patch of [
    { salt: c.salt() },
    { revision: 5 },
    { iv: randomBytes(12).toString("base64") },
    { payload: doc.payload.slice(0, -4) + "AAAA" },
  ])
    await assert.rejects(c.decrypt({ ...doc, ...patch }, key, uid));
});
test("Each exported copy has an independent key and contains no clear note or filename", async () => {
  const a = device(),
    b = device();
  const x = await a.pack(sample),
    y = await a.pack(sample);
  assert.notEqual(x.code, y.code);
  assert.notEqual(x.packet, y.packet);
  for (const value of [sample.title, sample.body, sample.files[0].name, x.code])
    assert(!x.packet.includes(value));
  await assert.rejects(b.unpack(x.packet, y.code));
  const note = await b.unpack(x.packet, x.code);
  assert.deepEqual(JSON.parse(JSON.stringify(note)), sample);
  await assert.rejects(
    b.unpack(
      JSON.stringify({ ...JSON.parse(x.packet), format: "unknown" }),
      x.code,
    ),
  );
});
test("Vault enforces byte, type and file boundaries before accepting a new note", () => {
  const c = device();
  assert.throws(() => c.check([{ ...sample, body: "é".repeat(c.limit / 2) }]));
  assert.throws(() =>
    c.check([{ ...sample, files: [{ name: "sample", data: ":bad" }] }]),
  );
  assert.throws(() => c.check([{ ...sample, body: {} }]));
  assert.throws(() => c.check([{ ...sample, hidden: "unexpected" }]));
  assert.throws(() => c.check(Array(501).fill(sample)));
  assert.throws(() =>
    c.check([{ ...sample, files: Array(33).fill(sample.files[0]) }]),
  );
});
