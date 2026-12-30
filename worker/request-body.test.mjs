import assert from "node:assert/strict";
import test from "node:test";
import { boundedText } from "./request-body.mjs";
import { atlas } from "./atlas.mjs";
import { agents } from "./agents.mjs";

function streamed(path, chunks, cancel = () => {}) {
  const body = new ReadableStream(
    {
      pull(controller) {
        if (chunks.length) controller.enqueue(chunks.shift());
        else controller.close();
      },
      cancel,
    },
    { highWaterMark: 0 },
  );
  return new Request("https://atlas.test" + path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    duplex: "half",
  });
}

test("A streamed UTF-8 request can split a character at exactly the accepted byte limit", async () => {
  const text = '{"text":"café"}';
  const bytes = Buffer.from(text);
  const request = streamed(
    "/api/me",
    [...bytes].map((value) => Uint8Array.of(value)),
  );
  assert.equal(request.headers.get("content-length"), null);
  assert.equal(await boundedText(request, bytes.length), text);
  assert.equal(request.body.locked, false);
});

test("Generic JSON, migration and agent routes cap bytes without a Content-Length", async () => {
  const routes = [
    {
      path: "/api/me",
      limit: 13000000,
      run: (req) => atlas(req, {}),
    },
    {
      path: "/v1/mcp",
      limit: 850000,
      run: (req) => agents(req, { migration: {} }),
    },
    {
      path: "/v1/list_pages",
      limit: 100000,
      run: (req) => agents(req, {}),
    },
  ];
  for (const { path, limit, run } of routes) {
    let cancelled = false;
    const chunks = [
      new Uint8Array(limit),
      Uint8Array.of(32),
      Uint8Array.of(32),
    ];
    const request = streamed(path, chunks, () => {
      cancelled = true;
    });
    const result = await run(request);
    assert.equal(result.status, 413, path);
    assert(cancelled);
    assert.equal(chunks.length, 1);
    assert.equal(request.body.locked, false);
  }
});

test("Known oversized bodies are rejected early and malformed JSON produces a client error", async () => {
  const req = streamed("/api/me", [Buffer.from("{}")]);
  req.headers.set("content-length", "13000001");
  assert.equal((await atlas(req, {})).status, 413);
  assert.equal(req.bodyUsed, false);
  const malformed = streamed("/api/me", [Buffer.from("{")]);
  assert.equal((await atlas(malformed, {})).status, 400);
});
