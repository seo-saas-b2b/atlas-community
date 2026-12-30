import test from "node:test";
import assert from "node:assert/strict";
import { photos } from "./photos.mjs";
const sent = [];
function fixture() {
  const env = {
    DB: {
      prepare() {
        return {
          run() {},
          bind() {
            return this;
          },
          first() {
            return null;
          },
        };
      },
    },
  };
  const item = {
    id: "test_id",
    urls: {
      regular: "https://images.unsplash.com/art?ixid=sample",
      small: "https://images.unsplash.com/art?ixid=sample&w=256",
    },
    links: {
      html: "https://unsplash.com/photos/test_id",
      download_location:
        "https://api.unsplash.com/photos/test_id/download?ixid=sample",
    },
    user: { name: "Alex", links: { html: "https://unsplash.com/@alex" } },
  };
  const api = (b) =>
    photos({
      env,
      uid: "demo",
      b,
      error(message, status) {
        throw Object.assign(Error(message), { status });
      },
      transport: async (url, settings) => {
        sent.push({ url, settings });
        return Response.json({
          results: [
            item,
            {
              ...item,
              urls: { ...item.urls, small: "https://example.invalid/track" },
            },
          ],
          total_pages: 2,
        });
      },
    });
  return { api, env };
}
test("Unauthenticated provider stays local. Search parameters never contain credentials, users or page context", async () => {
  const { api, env } = fixture();
  assert.deepEqual(await api({ query: "atelier" }), { configured: false });
  assert.equal(sent.length, 0);
  env.UNSPLASH_ACCESS_KEY = "fake-key";
  const result = await api({
    query: "forêt & eau",
    page: 1,
    title: "Do not send",
  });
  assert.equal(result.items.length, 1);
  assert.equal(result.more, true);
  assert.match(result.items[0].src, /ixid=sample/);
  const search = new URL(sent[0].url);
  assert.equal(search.origin, "https://api.unsplash.com");
  assert.equal(search.searchParams.get("query"), "forêt & eau");
  assert.doesNotMatch(search.href, /fake-key|Do.not.send|demo/);
  assert.equal(sent[0].settings.headers.Authorization, "Client-ID fake-key");
  assert.equal(sent[0].settings.redirect, "error");
  assert.equal(JSON.stringify(result).includes("fake-key"), false);
  await api({
    download: "test_id",
    downloadLocation: result.items[0].downloadLocation,
  });
  assert.equal(
    sent.at(-1).url,
    "https://api.unsplash.com/photos/test_id/download?ixid=sample",
  );
  for (const payload of [
    {
      download: "test_id",
      downloadLocation: "https://example.invalid/photos/test_id/download",
    },
    { download: "../other" },
    { query: "foo", page: 0 },
    { key: "short" },
  ])
    await assert.rejects(api(payload), { status: 400 });
  assert.equal(sent.length, 2);
});
