// A bounded, sequential, in-process synthetic workload. Run from the project root.
import assert from "node:assert/strict";
import { setupD1 } from "../cloudflare/d1-bucket.mjs";
import { atlas } from "../worker/atlas.mjs";
import { openSQLite } from "./sqlite.mjs";

const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !/^--seconds=\d+$/.test(args[0])))
  throw Error("Usage: node scripts/endurance.mjs [--seconds=1..300]");
const seconds = args.length ? Number(args[0].slice(10)) : 10;
if (!Number.isInteger(seconds) || seconds < 1 || seconds > 300)
  throw Error("Duration must be between 1 and 300 seconds");

const db = openSQLite(":memory:");
try {
  await setupD1(db);
  await db.batch([
    db.prepare(
      "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY, expires INTEGER)",
    ),
    db.prepare(
      "INSERT INTO atlas_sessions VALUES('synthetic-session', 4102444800000)",
    ),
  ]);
  const objects = new Map();
  const bucket = {
    put: async (key, value) => objects.set(key, value),
    get: async (key) =>
      objects.has(key) ? new Response(objects.get(key)) : null,
    delete: async (key) => objects.delete(key),
  };
  const owner = { uid: "synthetic-owner", email: "owner@example.test" };
  async function send(path, body, token, status = 200) {
    const response = await atlas(
      new Request("https://atlas.test" + path, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      }),
      {
        DB: db,
        BUCKET: bucket,
        principal: token ? undefined : owner,
        browserSession: token ? null : "synthetic-session",
        ownerSession: token ? null : "synthetic-session",
      },
    );
    const result = await response.json();
    assert.equal(response.status, status, `${path}: ${JSON.stringify(result)}`);
    return result;
  }
  const rows = Array.from({ length: 200 }, (_, i) => ({
    id: `row-${i}`,
    title: `Task ${i}`,
    notes: `Hidden note ${i}`,
    priority: "Normal",
  }));
  const pages = [
    { id: "folder", title: "Fictional projects" },
    {
      id: "tasks",
      parent: "folder",
      title: "Tasks",
      db: { rows, properties: [] },
    },
    ...Array.from({ length: 100 }, (_, i) => ({
      id: `page-${i}`,
      title: `Note ${i}`,
      html: `<p>Fictional note ${i}</p>`,
    })),
  ];
  const { id } = await send("/api/create", { data: { pages } });
  const { token } = await send("/api/agent", {
    id,
    scope: "database-columns",
    role: "editor",
    pageId: "tasks",
    readFields: ["title"],
    writeFields: ["title"],
  });
  assert.ok(token);
  const samples = {
    list_pages: [],
    list_rows: [],
    get_page: [],
    update_row: [],
    denied_get: [],
  };
  const expected = rows.map((row) => ({ ...row }));
  let updates = 0;
  async function measure(name, path, body, status = 200) {
    const start = performance.now();
    const output = await send("/v1/" + path, body, token, status);
    samples[name].push(performance.now() - start);
    return output;
  }
  const start = performance.now();
  let cycles = 0;
  do {
    const index = cycles % rows.length;
    const listedPages = await measure("list_pages", "list_pages", {});
    assert.deepEqual(
      listedPages.map((p) => p.id),
      ["tasks"],
    );
    const listedRows = await measure("list_rows", "list_rows", {
      id: "tasks",
      limit: 10,
      offset: index,
    });
    for (const row of listedRows)
      assert.deepEqual(Object.keys(row).sort(), ["id", "title"]);
    assert.equal(listedRows[0].id, expected[index].id);
    assert.equal(listedRows[0].title, expected[index].title);
    const page = await measure("get_page", "get_page", {
      id: expected[index].id,
    });
    assert.ok(!("priority" in page || "notes" in page || "text" in page));
    assert.equal(page.id, expected[index].id);
    assert.equal(page.title, expected[index].title);
    await measure("denied_get", "get_page", { id: "page-0" }, 404);
    const title = `Updated task ${cycles}`;
    await measure("update_row", "update_row", {
      id: "tasks",
      rowId: expected[index].id,
      row: { title },
    });
    expected[index].title = title;
    updates++;
    cycles++;
  } while (performance.now() - start < seconds * 1000);
  const durationMs = performance.now() - start;
  const { ref } = await db
    .prepare("SELECT ref FROM spaces WHERE id=?")
    .bind(id)
    .first();
  const snapshot = JSON.parse(objects.get(ref));
  assert.deepEqual(
    snapshot.pages.find((p) => p.id === "tasks").db.rows,
    expected,
  );
  assert.deepEqual(
    snapshot.pages.filter((p) => p.id !== "tasks"),
    pages.filter((p) => p.id !== "tasks"),
  );
  const round = (n) => Math.round(n * 1000) / 1000;
  const stats = Object.fromEntries(
    Object.entries(samples).map(([name, values]) => {
      values.sort((a, b) => a - b);
      const quantile = (p) => values[Math.ceil(values.length * p) - 1];
      return [
        name,
        {
          count: values.length,
          medianMs: round(quantile(0.5)),
          p95Ms: round(quantile(0.95)),
          maxMs: round(values.at(-1)),
        },
      ];
    }),
  );
  console.log(
    JSON.stringify(
      {
        node: process.version,
        durationMs: round(durationMs),
        cycles,
        requests: cycles * 5,
        updates,
        pages: pages.length,
        rows: rows.length,
        latency: stats,
      },
      null,
      2,
    ),
  );
} finally {
  db.close();
}
