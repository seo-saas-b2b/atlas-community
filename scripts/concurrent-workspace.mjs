// Small, disposable loopback HTTP concurrency and integrity exercise.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { compile } from "../cloudflare/build.mjs";
import { atlasServer, serverConfig } from "./serve.mjs";

const temp = await mkdtemp(join(tmpdir(), "atlas-concurrent-"));
let server;
try {
  const file = join(temp, "worker.mjs");
  const config = serverConfig({ ATLAS_DATA_DIR: join(temp, "data"), ATLAS_ORIGIN: "https://atlas.test" });
  await compile(config.origin, file);
  const { default: worker } = await import(pathToFileURL(file));
  const runtime = await atlasServer(config, worker);
  server = runtime.server;
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  async function send(path, body, cookie) {
    return new Promise((resolve, reject) => {
      const req = request({ host: "127.0.0.1", port, path, method: "POST", headers: {
        host: config.host, "content-type": "application/json", origin: config.origin,
        ...(config.proxy ? { "x-forwarded-proto": "https" } : {}),
        ...(cookie ? { cookie } : {}),
      } }, (res) => {
        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          try { resolve({ status: res.statusCode, headers: res.headers, body: JSON.parse(Buffer.concat(chunks).toString()) }); }
          catch (error) { reject(error); }
        });
        res.on("error", reject);
      });
      req.on("error", reject);
      req.end(JSON.stringify(body));
    });
  }
  const code = (await readFile(runtime.activation, "utf8")).trim();
  const activated = await send("/_atlas/activate", { code, password: randomBytes(32).toString("hex") });
  assert.equal(activated.status, 200);
  const cookie = activated.headers["set-cookie"][0].split(";")[0];
  const api = (action, body) => send("/api/" + action, body, cookie);
  const spaces = [];
  for (let i = 0; i < 2; i++) {
    const pages = [
      { id: `editable-${i}`, title: `Synthetic ${i}`, html: `<p>initial-${i}</p>` },
      { id: `stable-${i}`, title: `Unchanged ${i}`, html: `<p>stable-${i}</p>` },
    ];
    const result = await api("create", { data: { pages } });
    assert.equal(result.status, 200);
    spaces.push({ id: result.body.id, pages });
  }
  let successes = 0, conflicts = 0, reads = 0, readConflicts = 0;
  for (let round = 0; round < 4; round++) {
    await Promise.all(spaces.map(async (space, i) => {
      const before = await api("load", { id: space.id });
      assert.equal(before.status, 200);
      assert.deepEqual(before.body.data.pages, space.pages);
      const proposals = Array.from({ length: 3 }, (_, writer) => {
        const data = structuredClone(before.body.data);
        data.pages[0].html = `<p>workspace-${i}-round-${round}-writer-${writer}</p>`;
        return { id: space.id, version: before.body.version, accessVersion: before.body.accessVersion, data };
      });
      const results = await Promise.all([
        ...proposals.map((proposal) => api("save", proposal)),
        ...Array.from({ length: 3 }, () => api("load", { id: space.id })),
      ]);
      const writers = results.slice(0, 3);
      const winner = writers.findIndex((response) => response.status === 200);
      assert.notEqual(winner, -1);
      assert.equal(writers.filter((response) => response.status === 200).length, 1);
      assert.equal(writers.filter((response) => response.status === 409).length, 2);
      successes++; conflicts += 2;
      const after = await api("load", { id: space.id });
      assert.equal(after.status, 200);
      assert.equal(after.body.version, before.body.version + 1);
      assert.deepEqual(after.body.data.pages, proposals[winner].data.pages);
      for (const response of results.slice(3)) {
        if (response.status === 409) { readConflicts++; continue; }
        assert.equal(response.status, 200);
        const old = response.body.version === before.body.version && JSON.stringify(response.body.data.pages) === JSON.stringify(before.body.data.pages);
        const current = response.body.version === after.body.version && JSON.stringify(response.body.data.pages) === JSON.stringify(after.body.data.pages);
        assert.ok(old || current, "read must return a complete version or a conflict");
        reads++;
      }
      space.pages = proposals[winner].data.pages;
    }));
  }
  for (const space of spaces) {
    const result = await api("load", { id: space.id });
    assert.equal(result.status, 200);
    assert.deepEqual(result.body.data.pages, space.pages);
  }
  console.log(JSON.stringify({ workspaces: spaces.length, rounds: 4, successfulEdits: successes, rejectedStaleEdits: conflicts, consistentReads: reads, conflictingReads: readConflicts, finalState: "verified" }));
} finally {
  if (server?.listening) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await rm(temp, { recursive: true, force: true });
}
