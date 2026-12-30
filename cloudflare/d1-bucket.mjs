import { decodeBase64 } from "../worker/base64.mjs";
// SQLite schema for a direct deployment. Preserve positional INSERT order.
export const appSchema = [
  "CREATE TABLE IF NOT EXISTS grants (hash TEXT PRIMARY KEY NOT NULL, wid TEXT NOT NULL, kind TEXT NOT NULL, role TEXT NOT NULL, pid TEXT, expires INTEGER NOT NULL, label TEXT, email TEXT, issuedBy TEXT)",
  "CREATE TABLE IF NOT EXISTS members (wid TEXT NOT NULL, uid TEXT NOT NULL, role TEXT NOT NULL, PRIMARY KEY (wid,uid))",
  "CREATE TABLE IF NOT EXISTS people (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, gemini TEXT, language TEXT DEFAULT 'en' NOT NULL)",
  "CREATE TABLE IF NOT EXISTS spaces (id TEXT PRIMARY KEY NOT NULL, name TEXT NOT NULL, icon TEXT NOT NULL, version INTEGER NOT NULL, ref TEXT NOT NULL, acl TEXT DEFAULT '{}' NOT NULL, accessVersion INTEGER DEFAULT 0 NOT NULL)",
  "CREATE TABLE IF NOT EXISTS uploads (id TEXT PRIMARY KEY NOT NULL, wid TEXT NOT NULL, pid TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL)",
  "CREATE TABLE IF NOT EXISTS accessLog (id TEXT PRIMARY KEY NOT NULL, wid TEXT NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL, created INTEGER NOT NULL)",
  "CREATE INDEX IF NOT EXISTS access_log_workspace ON accessLog (wid,created)",
  "CREATE TABLE IF NOT EXISTS discussions (id TEXT PRIMARY KEY NOT NULL, wid TEXT NOT NULL, pid TEXT NOT NULL, rid TEXT DEFAULT '' NOT NULL, parent TEXT DEFAULT '' NOT NULL, uid TEXT NOT NULL, author TEXT NOT NULL, body TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL, resolved INTEGER DEFAULT 0 NOT NULL, mentions TEXT DEFAULT '[]' NOT NULL, deleted INTEGER DEFAULT 0 NOT NULL, anchor TEXT)",
  "CREATE INDEX IF NOT EXISTS discussion_page ON discussions (wid,pid,rid)",
  "CREATE TABLE IF NOT EXISTS atlas_objects (name TEXT PRIMARY KEY NOT NULL, generation TEXT UNIQUE NOT NULL, parts INTEGER NOT NULL, bytes INTEGER NOT NULL, gzip INTEGER NOT NULL)",
  "CREATE TABLE IF NOT EXISTS atlas_parts (generation TEXT NOT NULL, part INTEGER NOT NULL, payload TEXT NOT NULL, PRIMARY KEY (generation,part))",
];
const upgrades = {
  grants: { email: "TEXT", issuedBy: "TEXT" },
  people: { language: "TEXT DEFAULT 'en' NOT NULL" },
  spaces: {
    acl: "TEXT DEFAULT '{}' NOT NULL",
    accessVersion: "INTEGER DEFAULT 0 NOT NULL",
  },
  discussions: { anchor: "TEXT" },
};

async function missingColumns(db) {
  const names = Object.keys(upgrades);
  const info = await db.batch(
    names.map((table) => db.prepare("PRAGMA table_info(" + table + ")")),
  );
  return names.flatMap((table, i) => {
    const columns = new Set(info[i].results.map((c) => c.name));
    return Object.entries(upgrades[table])
      .filter(([name]) => !columns.has(name))
      .map(([name, type]) =>
        db.prepare("ALTER TABLE " + table + " ADD COLUMN " + name + " " + type),
      );
  });
}

const ready = new WeakSet();
export async function setupD1(db) {
  if (ready.has(db)) return;
  await db.batch(appSchema.map((sql) => db.prepare(sql)));
  const additions = await missingColumns(db);
  if (additions.length) {
    try {
      await db.batch(additions);
    } catch (error) {
      // A concurrent cold start may have committed the same migration.
      if ((await missingColumns(db)).length) throw error;
    }
  }
  ready.add(db);
}

// Binary D1 responses are arrays of numbers. Base64 TEXT keeps both the
// serialized response and the Worker heap bounded for a 25 MB upload.
const chunkBytes = 750000;
const batchParts = 3;
const maxBytes = 25000000;
function encode(bytes) {
  if (bytes.toBase64) return bytes.toBase64();
  let s = "";
  for (let i = 0; i < bytes.length; i += 8192)
    s += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(s);
}
async function* chunks(stream) {
  const reader = stream.getReader();
  let part = new Uint8Array(chunkBytes),
    used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      for (let i = 0; i < value.length;) {
        const size = Math.min(value.length - i, part.length - used);
        part.set(value.subarray(i, i + size), used);
        used += size;
        i += size;
        if (used === chunkBytes) {
          yield part;
          part = new Uint8Array(chunkBytes);
          used = 0;
        }
      }
    }
    if (used) yield part.subarray(0, used);
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

// The small, UTF-8 encoded starter snapshot goes into the same D1 batch
// as its owner and workspace. No intermediate, writable setup state.
export function initialSnapshot(db, key, data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  if (bytes.length > chunkBytes)
    throw new RangeError("Initial snapshot too large");
  const generation = crypto.randomUUID();
  return [
    db
      .prepare("INSERT INTO atlas_parts(generation,part,payload) VALUES(?,0,?)")
      .bind(generation, encode(bytes)),
    db
      .prepare(
        "INSERT INTO atlas_objects(name,generation,parts,bytes,gzip) VALUES(?,?,1,?,0)",
      )
      .bind(key, generation, bytes.length),
  ];
}

export function d1Bucket(db) {
  const sql = (query, ...values) => db.prepare(query).bind(...values);
  const removeParts = (key) =>
    sql(
      "DELETE FROM atlas_parts WHERE generation=(SELECT generation FROM atlas_objects WHERE name=?)",
      key,
    );
  async function write(key, input, gzip) {
    const generation = crypto.randomUUID();
    let count = 0,
      bytes = 0;
    const batch = [];
    try {
      for await (const part of input) {
        bytes += part.byteLength;
        if (bytes > maxBytes) throw new RangeError("Atlas object too large");
        batch.push(
          sql(
            "INSERT INTO atlas_parts (generation,part,payload) VALUES(?,?,?)",
            generation,
            count++,
            encode(part),
          ),
        );
        if (batch.length === batchParts) await db.batch(batch.splice(0));
      }
      // Only publish after every piece has been written. The final batch
      // changes visibility and retires the previous generation atomically.
      await db.batch([
        ...batch,
        removeParts(key),
        sql(
          "INSERT INTO atlas_objects (name,generation,parts,bytes,gzip) VALUES(?,?,?,?,?) ON CONFLICT(name) DO UPDATE SET generation=excluded.generation,parts=excluded.parts,bytes=excluded.bytes,gzip=excluded.gzip",
          key,
          generation,
          count,
          bytes,
          Number(gzip),
        ),
      ]);
    } catch (error) {
      // A dropped response can follow a successful commit. Never remove a
      // generation still referenced by a live object.
      await sql(
        "DELETE FROM atlas_parts WHERE generation=? AND NOT EXISTS (SELECT 1 FROM atlas_objects WHERE generation=?)",
        generation,
        generation,
      )
        .run()
        .catch(() => {});
      throw error;
    }
  }
  return {
    async put(key, value) {
      const gzip = typeof value === "string" && value.length >= 4096;
      let stream = new Response(value).body;
      if (!stream) throw new TypeError("Missing Atlas object body");
      if (gzip) stream = stream.pipeThrough(new CompressionStream("gzip"));
      return write(key, chunks(stream), gzip);
    },
    // A caller can store compressed bytes without compressing them again.
    async putRaw(key, bytes, gzip = false) {
      if (!(bytes instanceof Uint8Array)) throw new TypeError("Expected bytes");
      if (bytes.length > maxBytes)
        throw new RangeError("Atlas object too large");
      if (![true, false, 0, 1].includes(gzip))
        throw new TypeError("Invalid gzip flag");
      if (gzip && (bytes[0] !== 31 || bytes[1] !== 139 || bytes[2] !== 8))
        throw new TypeError("Expected gzip archive");
      function* pieces() {
        for (let i = 0; i < bytes.length; i += chunkBytes)
          yield bytes.subarray(i, i + chunkBytes);
      }
      return write(key, pieces(), gzip);
    },
    async get(key) {
      // Snapshot reads normally fit in one request. A left join keeps empty
      // objects distinct from missing ones while reading one generation.
      const { results: first } = await sql(
        "SELECT o.generation,o.parts,o.bytes,o.gzip,p.part,p.payload FROM atlas_objects o LEFT JOIN atlas_parts p ON o.generation=p.generation WHERE o.name=? ORDER BY p.part LIMIT ?",
        key,
        batchParts,
      ).all();
      if (!first.length) return null;
      const meta = first[0];
      const parts = [];
      let bytes = 0;
      function append(results) {
        if (!results.length || results[0].part === null)
          throw Error("Incomplete Atlas object");
        for (const row of results) {
          if (row.part !== parts.length) throw Error("Invalid Atlas part");
          const piece = decodeBase64(row.payload);
          bytes += piece.length;
          parts.push(piece);
        }
      }
      if (meta.parts || meta.part !== null) append(first);
      while (parts.length < meta.parts) {
        const { results } = await sql(
          "SELECT part,payload FROM atlas_parts WHERE generation=? AND part>=? ORDER BY part LIMIT ?",
          meta.generation,
          parts.length,
          batchParts,
        ).all();
        append(results);
      }
      if (parts.length !== meta.parts || bytes !== meta.bytes)
        throw Error("Invalid Atlas object length");
      let body = new ReadableStream({
        pull(controller) {
          if (parts.length) controller.enqueue(parts.shift());
          else controller.close();
        },
      });
      if (meta.gzip) body = body.pipeThrough(new DecompressionStream("gzip"));
      return new Response(body);
    },
    async delete(key) {
      await db.batch([
        removeParts(key),
        sql("DELETE FROM atlas_objects WHERE name=?", key),
      ]);
    },
  };
}
