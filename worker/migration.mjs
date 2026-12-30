// Imports use an isolated staging area. A workspace becomes visible in one D1 batch.
// No destination workspace ID, membership, previous snapshot or ACL is accepted from a client.
import {
  notionTools,
  validateNotionArgs,
  mapNotionItems,
} from "./notion-mcp.mjs";
import { agents } from "./agents.mjs";

const utf = new TextEncoder(),
  key = () => crypto.randomUUID();
const maxBytes = 11500000;
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
const check = (ok, message, status) => {
  if (!ok) fail(message, status);
};
const bytes = (s) => utf.encode(s).length;
const hash = async (s) =>
  Array.from(
    new Uint8Array(
      await crypto.subtle.digest(
        "SHA-256",
        typeof s === "string" ? utf.encode(s) : s,
      ),
    ),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
const sizeOf = (items) =>
  items.reduce((sum, item) => sum + bytes(item.content), 0);
const formatId = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,119}$/;
const trimName = (s) => (typeof s === "string" ? s.trim().slice(0, 80) : "");
const table = `CREATE TABLE IF NOT EXISTS atlas_import_jobs (
  wid TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
  source TEXT UNIQUE NOT NULL, total INTEGER NOT NULL, secret TEXT, expires INTEGER DEFAULT 0,
  rev INTEGER DEFAULT 0, tag TEXT, manifest TEXT, created INTEGER NOT NULL)`;
const records = `CREATE TABLE IF NOT EXISTS atlas_import_items (
  wid TEXT NOT NULL, sid TEXT NOT NULL, digest TEXT NOT NULL, bytes INTEGER NOT NULL,
  content TEXT NOT NULL, PRIMARY KEY(wid,sid))`;
const prepared = new WeakSet();
function layout(pages, uid) {
  const acl = { teams: [], pages: Object.create(null) },
    names = new Map();
  for (const p of pages) {
    const label = trimName(p.teamspace);
    delete p.teamspace;
    delete p.importPath;
    if (!label) continue;
    const lower = label.toLowerCase();
    if (!names.has(lower)) {
      const team = {
        id: "import-team-" + (names.size + 1),
        name: label,
        visibility: "private",
        icon: "team",
        members: [{ userId: uid, role: "manager" }],
      };
      acl.teams.push(team);
      names.set(lower, team);
    }
    acl.pages[p.id] = {
      mode: "restricted",
      grants: [
        {
          id: names.get(lower).id,
          type: "team",
          role: "editor",
          managerRole: "full",
        },
      ],
    };
  }
  return acl;
}

export async function migration({
  req,
  db,
  bucket,
  uid = null,
  b = null,
  action = null,
  auth = null,
  ownerSession = null,
  valid,
}) {
  const sql = (s, ...args) => db.prepare(s).bind(...args);
  const one = (s, ...args) => sql(s, ...args).first();
  const many = async (s, ...args) => (await sql(s, ...args).all()).results;
  if (!prepared.has(db)) {
    await db.batch([db.prepare(table), db.prepare(records)]);
    prepared.add(db);
  }
  const get = (wid) =>
    one("SELECT * FROM atlas_import_jobs WHERE wid=? AND owner=?", wid, uid);
  const entries = (job, column = "sid,digest") =>
    many(
      "SELECT " +
        column +
        " FROM atlas_import_items WHERE wid=? ORDER BY rowid",
      job.wid,
    );
  const count = async (job) =>
    one(
      "SELECT COUNT(*) AS n,coalesce(sum(bytes),0) AS size FROM atlas_import_items WHERE wid=?",
      job.wid,
    );
  async function info(job, verify = false) {
    const meta = job.manifest ? JSON.parse(job.manifest) : null;
    const done = meta?.staged ?? (await count(job)).n;
    const result = {
      workspaceId: job.wid,
      name: job.name,
      mode: job.kind,
      staged: done,
      done: job.kind === "mcp" && !meta ? 0 : done,
      total: job.total || done,
      complete: !!meta,
      verified: !!meta,
      expires: job.expires,
      revoked: !job.secret || job.expires <= Date.now(),
      issues: [],
      ...meta,
    };
    if (meta && verify) {
      const current = await one(
        "SELECT ref,acl FROM spaces WHERE id=?",
        job.wid,
      );
      const data = current && (await bucket.get(current.ref));
      const uploaded = await one(
        "SELECT count(*) AS n FROM uploads WHERE wid=?",
        job.wid,
      );
      result.verified =
        !!data &&
        (await hash(await data.text())) === meta.signature &&
        (await hash(current.acl)) === meta.aclSignature &&
        uploaded.n === meta.counts.media;
      if (!result.verified)
        result.issues.push({
          path: "Workspace",
          message:
            "Content or access has changed since import. Atlas kept the current version.",
        });
    }
    return result;
  }
  const current = (job) =>
    !job.manifest &&
    (!auth || (job.secret === auth && job.expires > Date.now()));
  async function store(job, batch) {
    check(current(job), "Import is closed.", 409);
    const ids = new Map();
    for (const row of batch) {
      check(
        !ids.has(row.sid) || ids.get(row.sid).content === row.content,
        "An item occurs twice with different content.",
        409,
      );
      check(
        bytes(row.content) <= 950000,
        "One item exceeds 950 KB. Split it before importing.",
        413,
      );
      ids.set(row.sid, row);
    }
    check(ids.size > 0 && ids.size <= 20, "Use 1 to 20 items per batch.");
    const previous = await many(
      "SELECT sid,digest FROM atlas_import_items WHERE wid=? AND sid IN (" +
        Array.from(ids, () => "?").join(",") +
        ")",
      job.wid,
      ...ids.keys(),
    );
    const known = new Map(previous.map((x) => [x.sid, x.digest]));
    const next = [];
    for (const item of ids.values()) {
      item.digest = await hash(item.content);
      if (known.has(item.sid)) {
        check(
          known.get(item.sid) === item.digest,
          "This source ID already has different staged content. Start a new import.",
          409,
        );
      } else next.push(item);
    }
    const progress = await count(job);
    const n = progress.n + next.length;
    check(
      n <= (job.total || 8000) &&
        n <= 8000 &&
        progress.size + sizeOf(next) <= maxBytes,
      "Staging limit reached. Split the export by teamspace.",
      413,
    );
    if (next.length) {
      const tag = key();
      const [locked] = await db.batch([
        sql(
          "UPDATE atlas_import_jobs SET tag=?,rev=rev+1 WHERE wid=? AND rev=? AND manifest IS NULL AND (kind='archive' OR (secret=? AND expires>?))",
          tag,
          job.wid,
          job.rev,
          auth || "",
          Date.now(),
        ),
        ...next.map((r) =>
          sql(
            "INSERT INTO atlas_import_items(wid,sid,digest,bytes,content) SELECT wid,?,?,?,? FROM atlas_import_jobs WHERE wid=? AND tag=?",
            r.sid,
            r.digest,
            bytes(r.content),
            r.content,
            job.wid,
            tag,
          ),
        ),
      ]);
      check(
        locked.meta.changes === 1,
        "Import changed. Check its status and retry.",
        409,
      );
    }
    return {
      staged: n,
      done: n,
      added: next.length,
      skipped: batch.length - next.length,
      sourceIds: [...ids.keys()],
    };
  }
  async function assemble(job) {
    check(current(job), "Import is closed.", 409);
    const stats = await count(job);
    check(
      stats.n > 0 && (!job.total || stats.n === job.total),
      "Staging is incomplete. Resume before verification.",
      409,
    );
    const values = await entries(job, "sid,content,digest");
    check(values.length === stats.n, "Staging changed during review.", 409);
    const media = [],
      items = [];
    for (const v of values) {
      const item = JSON.parse(v.content);
      if (v.sid.startsWith("file:")) media.push(item);
      else items.push(item);
    }
    const { pages, warnings } =
      job.kind === "mcp"
        ? await mapNotionItems(items)
        : { pages: items, warnings: [] };
    check(pages.length, "There are no pages to import.");
    const ids = new Set(pages.map((p) => p.id));
    let recordCount = 0;
    for (const p of pages) {
      recordCount += p.db?.rows?.length || 0;
      check(
        formatId.test(p.id) &&
          !["constructor", "prototype", "__proto__"].includes(p.id),
        "Invalid page ID.",
      );
      if (p.parent && !ids.has(p.parent))
        fail("Missing parent " + p.parent + ". Stage it before previewing.");
    }
    const filesByPage = new Map();
    for (const f of media) {
      check(ids.has(f.pid), "Attachment parent is missing.");
      let list = filesByPage.get(f.pid);
      if (!list) filesByPage.set(f.pid, (list = []));
      list.push(f);
    }
    for (let i = 0; i < pages.length; i++) {
      const list = filesByPage.get(pages[i].id);
      if (!list) continue;
      let serialized = JSON.stringify(pages[i]);
      for (const file of list) {
        check(
          serialized.includes(file.placeholder),
          "Attachment has no matching reference.",
        );
        serialized = serialized.replaceAll(
          file.placeholder,
          "/media/" + file.id,
        );
      }
      pages[i] = JSON.parse(serialized);
    }
    const acl = layout(pages, job.owner);
    let text;
    try {
      text = valid({ pages });
    } catch {
      fail(
        "Invalid page hierarchy or workspace over 12 MB. Split it into smaller imports.",
      );
    }
    const counts = {
      pages: pages.length,
      databases: pages.filter((p) => p.db).length,
      rows: recordCount,
      media: media.length,
      teamspaces: acl.teams.length,
    };
    const signature = await hash(text),
      policy = JSON.stringify(acl),
      aclSignature = await hash(policy);
    const receipt = await hash(
      [job.wid, job.rev, signature, aclSignature].join(":"),
    );
    const result = {
      receipt,
      counts,
      staged: values.length,
      pageId: pages.find((p) => !p.parent)?.id,
      issues: warnings
        .slice(0, 100)
        .map((message) => ({ path: "Notion", message })),
      warningCount: warnings.length,
    };
    return { result, text, policy, signature, aclSignature, media, pages };
  }
  async function commit(job, receipt) {
    if (job.manifest) return info(job, true);
    const { result, text, policy, signature, aclSignature, media } =
      await assemble(job);
    check(
      receipt === result.receipt,
      "Preview is stale. Review the current batch again.",
      409,
    );
    check(
      job.kind !== "mcp" || job.tag === "approved:" + receipt,
      "The owner must review and approve this exact preview in Atlas first.",
      403,
    );
    const ref = "snap/" + key();
    await bucket.put(ref, text);
    try {
      check(
        (await hash(await (await bucket.get(ref)).text())) === signature,
        "The stored snapshot failed verification.",
        503,
      );
      const manifest = JSON.stringify({ ...result, signature, aclSignature });
      const tag = key();
      const [guard] = await db.batch([
        sql(
          "UPDATE atlas_import_jobs SET manifest=?,tag=?,rev=rev+1 WHERE wid=? AND rev=? AND manifest IS NULL AND (kind='archive' OR (secret=? AND expires>?))",
          manifest,
          tag,
          job.wid,
          job.rev,
          auth || "",
          Date.now(),
        ),
        sql(
          "INSERT INTO spaces(id,name,icon,version,ref,acl) SELECT wid,name,'layers',1,?,? FROM atlas_import_jobs WHERE wid=? AND tag=?",
          ref,
          policy,
          job.wid,
          tag,
        ),
        sql(
          "INSERT INTO members(wid,uid,role) SELECT wid,owner,'owner' FROM atlas_import_jobs WHERE wid=? AND tag=?",
          job.wid,
          tag,
        ),
        sql(
          "INSERT INTO uploads (id,wid,pid,name,type) SELECT json_extract(i.content,'$.id'),i.wid,json_extract(i.content,'$.pid'),json_extract(i.content,'$.name'),json_extract(i.content,'$.type') FROM atlas_import_items i JOIN atlas_import_jobs a ON i.wid=a.wid WHERE a.wid=? AND a.tag=? AND i.sid LIKE 'file:%'",
          job.wid,
          tag,
        ),
        sql(
          "DELETE FROM atlas_import_items WHERE wid=? AND EXISTS(SELECT 1 FROM atlas_import_jobs WHERE wid=? AND tag=?)",
          job.wid,
          job.wid,
          tag,
        ),
      ]);
      check(
        guard.meta.changes === 1,
        "The preview has changed. Request a new preview.",
        409,
      );
    } catch (e) {
      const used = await one("SELECT 1 AS used FROM spaces WHERE ref=?", ref);
      if (!used) await bucket.delete(ref);
      throw e;
    }
    return info(
      {
        ...job,
        manifest: JSON.stringify({ ...result, signature, aclSignature }),
      },
      true,
    );
  }
  if (auth) {
    const job = await one(
      "SELECT * FROM atlas_import_jobs WHERE secret=? AND expires>? AND kind='mcp'",
      auth,
      Date.now(),
    );
    check(job, "Invalid or expired migration token.", 401);
    return agents(req, {
      migration: {
        tools: notionTools,
        async call(name, args) {
          const input = validateNotionArgs(name, args);
          if (name === "notion_status") {
            const details = await info(job, true);
            if (!job.manifest)
              details.sourceIds = (await entries(job, "sid")).map((v) => v.sid);
            return details;
          }
          if (name === "notion_stage")
            return store(
              job,
              input.items.map((item) => ({
                sid: item.id,
                content: JSON.stringify(item),
              })),
            );
          if (name === "notion_preview") {
            const preview = (await assemble(job)).result;
            return {
              ...preview,
              ownerApproved: job.tag === "approved:" + preview.receipt,
            };
          }
          if (name === "notion_commit") return commit(job, input.receipt);
          fail("Unknown migration operation.");
        },
      },
    });
  }
  // The Worker supplies the sole authenticated installation owner (including older IDs).
  check(
    typeof uid === "string" && uid.length > 0,
    "Only the owner can import.",
    403,
  );
  async function issue(job) {
    check(
      job.kind === "mcp" && !job.manifest,
      "Only an unfinished MCP import can receive a new token.",
      409,
    );
    const token = "amt_" + key() + key(),
      expires = Date.now() + 86400000;
    const r = await sql(
      "UPDATE atlas_import_jobs SET secret=?,expires=?,rev=rev+1,tag=NULL WHERE wid=? AND owner=? AND manifest IS NULL AND EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)",
      await hash(token),
      expires,
      job.wid,
      uid,
      ownerSession,
      Date.now(),
    ).run();
    check(r.meta.changes === 1, "Could not issue the import token.", 409);
    return { workspaceId: job.wid, token, expires };
  }
  if (action === "importStart") {
    const name = trimName(b.name);
    check(name, "Choose an import name.");
    const isMcp = b.mode === "mcp";
    check(
      isMcp ||
        (b.mode === "archive" &&
          /^[a-f0-9]{64}$/.test(b.source) &&
          Number.isSafeInteger(b.total) &&
          b.total > 0 &&
          b.total <= 8000),
      "Invalid archive manifest.",
    );
    const wid = key(),
      source = isMcp ? wid : b.source;
    await sql(
      "INSERT OR IGNORE INTO atlas_import_jobs(wid,owner,kind,name,source,total,created) SELECT ?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)",
      wid,
      uid,
      b.mode,
      name,
      source,
      isMcp ? 0 : b.total,
      Date.now(),
      ownerSession,
      Date.now(),
    ).run();
    const job = await one(
      "SELECT * FROM atlas_import_jobs WHERE source=? AND owner=?",
      source,
      uid,
    );
    check(job, "Please sign in again.", 401);
    if (isMcp) return issue(job);
    check(
      job.name === name && job.total === b.total,
      "Archive no longer matches this import.",
      409,
    );
    return {
      ...(await info(job, !!job.manifest)),
      ids: (await entries(job, "sid")).map((x) => x.sid),
    };
  }
  if (action === "importUnfinished")
    return many(
      "SELECT wid AS workspaceId, name,kind AS mode,created, (SELECT count(*) FROM atlas_import_items i WHERE i.wid=a.wid) AS staged FROM atlas_import_jobs a WHERE owner=? AND manifest IS NULL ORDER BY created DESC",
      uid,
    );
  if (action === "importList") {
    const list = await many(
      "SELECT a.*, (SELECT count(*) FROM atlas_import_items i WHERE i.wid=a.wid) AS n FROM atlas_import_jobs a WHERE owner=? AND kind='mcp' ORDER BY created DESC LIMIT 50",
      uid,
    );
    return list.map((j) => ({
      workspaceId: j.wid,
      name: j.name,
      expires: j.expires,
      revoked: !j.secret || j.expires <= Date.now(),
      complete: !!j.manifest,
      staged: j.manifest ? JSON.parse(j.manifest).staged : j.n,
    }));
  }
  const job = await get(b.workspaceId);
  check(job, "Import not found.", 404);
  if (action === "importStatus") return info(job, true);
  if (action === "importDiscard") {
    check(
      !job.manifest,
      "A completed workspace cannot be discarded here.",
      409,
    );
    const tag = key();
    const staged =
      "SELECT 'media/'||json_extract(i.content,'$.id') FROM atlas_import_items i JOIN atlas_import_jobs a ON i.wid=a.wid WHERE a.wid=? AND a.tag=? AND i.sid LIKE 'file:%'";
    const [guard] = await db.batch([
      sql(
        "UPDATE atlas_import_jobs SET tag=?,rev=rev+1,secret=NULL WHERE wid=? AND owner=? AND rev=? AND manifest IS NULL",
        tag,
        job.wid,
        uid,
        job.rev,
      ),
      sql(
        "DELETE FROM atlas_parts WHERE generation IN (SELECT generation FROM atlas_objects WHERE name IN (" +
          staged +
          "))",
        job.wid,
        tag,
      ),
      sql(
        "DELETE FROM atlas_objects WHERE name IN (" + staged + ")",
        job.wid,
        tag,
      ),
      sql(
        "DELETE FROM atlas_import_items WHERE wid=? AND EXISTS(SELECT 1 FROM atlas_import_jobs WHERE wid=? AND tag=?)",
        job.wid,
        job.wid,
        tag,
      ),
      sql("DELETE FROM atlas_import_jobs WHERE wid=? AND tag=?", job.wid, tag),
    ]);
    check(
      guard.meta.changes === 1,
      "Import changed. Check its status first.",
      409,
    );
    return { ok: true };
  }
  if (action === "importReview" || action === "importApprove") {
    check(
      job.kind === "mcp" && job.secret && job.expires > Date.now(),
      "Replace the expired token first.",
      409,
    );
    const { result, pages } = await assemble(job);
    if (action === "importReview") {
      const names = pages.map((p) => ({
        title: p.title,
        records: p.db?.rows?.length,
      }));
      return {
        ...result,
        ownerApproved: job.tag === "approved:" + result.receipt,
        names,
      };
    }
    check(
      result.receipt === b.receipt,
      "The staged data changed. Review it again.",
      409,
    );
    const approved = await sql(
      "UPDATE atlas_import_jobs SET tag=? WHERE wid=? AND owner=? AND rev=? AND manifest IS NULL AND expires>? AND EXISTS (SELECT 1 FROM atlas_sessions WHERE hash=? AND expires>?)",
      "approved:" + result.receipt,
      job.wid,
      uid,
      job.rev,
      Date.now(),
      ownerSession,
      Date.now(),
    ).run();
    check(
      approved.meta.changes === 1,
      "The staged data changed. Review it again.",
      409,
    );
    return { ok: true };
  }
  if (action === "importRevoke") {
    await sql(
      "UPDATE atlas_import_jobs SET secret=NULL,expires=0,rev=rev+1 WHERE wid=? AND owner=?",
      job.wid,
      uid,
    ).run();
    return { ok: true };
  }
  if (action === "importRotate") return issue(job);
  check(job.kind === "archive", "Use the dedicated MCP connection.", 403);
  if (action === "importPreview") return (await assemble(job)).result;
  if (action === "importCommit") return commit(job, b.receipt);
  if (action === "importStage") {
    check(Array.isArray(b.items) && b.items.length <= 20, "Invalid batch.");
    return store(
      job,
      b.items.map((page) => {
        check(
          typeof page?.id === "string" &&
            formatId.test(page.id) &&
            typeof page.title === "string",
          "Invalid page.",
        );
        return { sid: page.id, content: JSON.stringify(page) };
      }),
    );
  }
  if (action === "importFile") {
    const { placeholder, pid, name } = b;
    check(
      typeof pid === "string" &&
        formatId.test(pid) &&
        /^\/media\/import-[a-zA-Z0-9_-]{1,130}$/.test(placeholder) &&
        typeof name === "string" &&
        name.length <= 256,
      "Invalid file metadata.",
    );
    check(
      req.headers.get("X-Atlas-Upload") === "1" &&
        Number(req.headers.get("content-length")) >= 0 &&
        Number(req.headers.get("content-length")) <= 25000000,
      "Invalid upload.",
      413,
    );
    const sid = "file:" + placeholder;
    if (
      await one(
        "SELECT 1 AS found FROM atlas_import_items WHERE wid=? AND sid=?",
        job.wid,
        sid,
      )
    )
      return { skipped: 1 };
    const id = key(),
      asset = "media/" + id;
    const reader = req.body?.getReader();
    check(reader, "Empty upload.");
    const declared = Number(req.headers.get("content-length"));
    const buf = new Uint8Array(declared || 25000000);
    let offset = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (offset + value.length > buf.length) {
          reader.cancel().catch(() => {});
          fail("Attachment exceeds its declared size.", 413);
        }
        buf.set(value, offset);
        offset += value.length;
      }
    } finally {
      reader.releaseLock();
    }
    const blob = buf.subarray(0, offset);
    check(!declared || offset === declared, "Incomplete attachment.");
    check(
      blob.byteLength > 0 && blob.byteLength <= 25000000,
      "File exceeds the upload limit.",
      413,
    );
    const expected = await hash(blob);
    check(b.digest === expected, "Attachment checksum mismatch.");
    await bucket.put(asset, blob);
    try {
      const reply = await bucket.get(asset);
      check(
        reply && (await hash(await reply.arrayBuffer())) === expected,
        "File failed verification.",
        503,
      );
      const type =
        req.headers.get("content-type") || "application/octet-stream";
      return await store(job, [
        {
          sid,
          content: JSON.stringify({
            id,
            placeholder,
            pid,
            name,
            type,
            expected,
          }),
        },
      ]);
    } catch (e) {
      if (
        !(await one(
          "SELECT 1 FROM atlas_import_items WHERE wid=? AND sid=? AND json_extract(content,'$.id')=? UNION SELECT 1 FROM uploads WHERE id=?",
          job.wid,
          sid,
          id,
          id,
        ))
      )
        await bucket.delete(asset);
      throw e;
    }
  }
  fail("Unknown migration operation.", 404);
}
