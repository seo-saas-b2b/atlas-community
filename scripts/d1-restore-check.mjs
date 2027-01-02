#!/usr/bin/env node
// Offline, aggregate-only checks for a trusted, already restored Atlas database.
import { validSealedEnvelope } from "../worker/sealed-pages.mjs";
import { DatabaseSync } from "node:sqlite";
import { existsSync, statSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";

const record = (x) => x !== null && typeof x === "object" && !Array.isArray(x);
const roles = new Set([
  "owner",
  "admin",
  "editor",
  "commenter",
  "viewer",
  "guest",
]);
const pageRoles = new Set(["viewer", "commenter", "content", "editor", "full"]);
const maxBytes = 25_000_000;

export function inspect(path) {
  // WAL data must first be checkpointed by the operator on a disposable copy.
  if (
    !statSync(path).isFile() ||
    existsSync(path + "-wal") ||
    existsSync(path + "-shm")
  )
    throw Error("input");
  const db = new DatabaseSync(path, { readOnly: true, allowExtension: false });
  try {
    db.exec(
      "PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY",
    );
    const tables = new Set(
      db
        .prepare("SELECT name FROM sqlite_schema WHERE type='table'")
        .all()
        .map((r) => r.name),
    );
    for (const t of [
      "spaces",
      "members",
      "people",
      "uploads",
      "atlas_objects",
      "atlas_parts",
    ])
      if (!tables.has(t)) throw Error("schema");
    const result = {
      sqlite_integrity_errors: 0,
      foreign_key_errors: 0,
      workspaces: 0,
      pages: 0,
      records: 0,
      encrypted_pages: 0,
      encrypted_records: 0,
      invalid_encrypted_records: 0,
      revision_objects: 0,
      missing_revisions: 0,
      members: 0,
      owners: 0,
      uploads: 0,
      stored_media: 0,
      objects: 0,
      missing_owners: 0,
      empty_restore: 0,
      invalid_objects: 0,
      orphan_parts: 0,
      invalid_snapshots: 0,
      missing_snapshots: 0,
      invalid_permissions: 0,
      invalid_memberships: 0,
      missing_media: 0,
      invalid_uploads: 0,
    };
    for (const r of db.prepare("PRAGMA integrity_check").iterate())
      if (r.integrity_check !== "ok") result.sqlite_integrity_errors++;
    for (const _ of db.prepare("PRAGMA foreign_key_check").iterate())
      result.foreign_key_errors++;
    const spaces = db.prepare("SELECT id,ref,acl FROM spaces").all();
    const activeRefs = new Set(spaces.map((s) => s.ref));
    const snapshots = new Map();
    const history = new Map();
    const sealed = new Map();
    const objects = new Map();
    const parts = db.prepare(
      "SELECT part,payload FROM atlas_parts WHERE generation=? ORDER BY part",
    );
    for (const o of db
      .prepare("SELECT name,generation,parts,bytes,gzip FROM atlas_objects")
      .iterate()) {
      result.objects++;
      let valid =
          Number.isSafeInteger(o.parts) &&
          o.parts >= 0 &&
          Number.isSafeInteger(o.bytes) &&
          o.bytes >= 0 &&
          o.bytes <= maxBytes &&
          (o.gzip === 0 || o.gzip === 1),
        size = 0,
        count = 0;
      const chunks = [];
      for (const p of parts.iterate(o.generation)) {
        if (
          p.part !== count++ ||
          typeof p.payload !== "string" ||
          p.payload.length > 1_000_000 ||
          !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(
            p.payload,
          )
        ) {
          valid = false;
          continue;
        }
        const b = Buffer.from(p.payload, "base64");
        size += b.length;
        if (size <= maxBytes) chunks.push(b);
        else valid = false;
      }
      if (count !== o.parts || size !== o.bytes) valid = false;
      let body = null;
      if (valid)
        try {
          body = Buffer.concat(chunks);
          if (o.gzip) body = gunzipSync(body, { maxOutputLength: maxBytes });
        } catch {
          valid = false;
        }
      if (!valid) result.invalid_objects++;
      objects.set(o.name, valid);
      if (valid && o.name.startsWith("media/")) result.stored_media++;
      if (activeRefs.has(o.name)) {
        let pages = null;
        if (valid)
          try {
            const data = JSON.parse(
              new TextDecoder("utf-8", { fatal: true }).decode(body),
            );
            if (
              !record(data) ||
              !Array.isArray(data.pages) ||
              data.pages.some(
                (p) =>
                  !record(p) ||
                  typeof p.id !== "string" ||
                  !p.id ||
                  (p.db != null && !Array.isArray(p.db.rows)),
              )
            )
              throw Error();
            pages = new Set(data.pages.map((p) => p.id));
            if (pages.size !== data.pages.length) throw Error();
            const revisions = data.__atlasRevisions ?? [];
            if (
              !Array.isArray(revisions) ||
              revisions.length > 30 ||
              revisions.some(
                (entry) =>
                  typeof entry?.key !== "string" || !Array.isArray(entry.items),
              )
            )
              throw Error();
            history.set(
              o.name,
              revisions.map((entry) => entry.key),
            );
            const encrypted = new Set(
              data.pages.filter((p) => p.atlasSealed === 1).map((p) => p.id),
            );
            sealed.set(o.name, encrypted);
            result.encrypted_pages += encrypted.size;
            result.pages += pages.size;
            for (const p of data.pages)
              result.records += p.db?.rows.length || 0;
          } catch {
            pages = null;
          }
        snapshots.set(o.name, pages);
      }
    }
    result.orphan_parts = db
      .prepare(
        "SELECT count(*) AS n FROM atlas_parts p WHERE NOT EXISTS (SELECT 1 FROM atlas_objects o WHERE o.generation=p.generation)",
      )
      .get().n;
    const workspaceIds = new Set(spaces.map((s) => s.id));
    const people = new Set(
      db
        .prepare("SELECT id FROM people")
        .all()
        .map((p) => p.id),
    );
    const members = db.prepare("SELECT wid,uid,role FROM members").all();
    result.members = members.length;
    const memberships = new Map();
    const ownerWorkspaces = new Set();
    for (const m of members) {
      if (!workspaceIds.has(m.wid) || !people.has(m.uid) || !roles.has(m.role))
        result.invalid_memberships++;
      if (m.role === "owner" && workspaceIds.has(m.wid) && people.has(m.uid)) {
        result.owners++;
        ownerWorkspaces.add(m.wid);
      }
      if (!memberships.has(m.wid)) memberships.set(m.wid, new Set());
      memberships.get(m.wid).add(m.uid);
    }
    result.workspaces = spaces.length;
    result.empty_restore = Number(spaces.length === 0);
    result.missing_owners = spaces.filter(
      (s) => !ownerWorkspaces.has(s.id),
    ).length;
    for (const s of spaces) {
      const pages = snapshots.get(s.ref);
      let acl;
      if (!objects.has(s.ref)) result.missing_snapshots++;
      else if (!pages) result.invalid_snapshots++;
      for (const key of history.get(s.ref) || []) {
        if (!key.startsWith("revisions/" + s.id + "/") || !objects.get(key))
          result.missing_revisions++;
        else result.revision_objects++;
      }
      try {
        acl = JSON.parse(s.acl);
        if (
          !record(acl) ||
          (acl.pages !== undefined && !record(acl.pages)) ||
          (acl.teams !== undefined && !Array.isArray(acl.teams))
        )
          throw Error();
        const teamIds = new Set();
        for (const t of acl.teams || []) {
          if (
            !record(t) ||
            typeof t.id !== "string" ||
            !t.id ||
            teamIds.has(t.id) ||
            !Array.isArray(t.members)
          )
            throw Error();
          teamIds.add(t.id);
          if (
            t.members.some(
              (m) =>
                !record(m) ||
                !memberships.get(s.id)?.has(m.userId) ||
                !["manager", "member"].includes(m.role),
            )
          )
            throw Error();
        }
        for (const [id, p] of Object.entries(acl.pages || {})) {
          if (
            !record(p) ||
            !["workspace", "restricted", "inherit"].includes(p.mode) ||
            (pages && !pages.has(id)) ||
            (p.grants !== undefined && !Array.isArray(p.grants))
          )
            throw Error();
          for (const g of p.grants || [])
            if (
              !record(g) ||
              !pageRoles.has(g.role) ||
              !["user", "team"].includes(g.type) ||
              (g.type === "user"
                ? !memberships.get(s.id)?.has(g.id)
                : !teamIds.has(g.id))
            )
              throw Error();
        }
      } catch {
        result.invalid_permissions++;
      }
    }
    // A placeholder may never have been saved. Only a baseline can show a
    // drop in saved records. Never ask the operator for a page key.
    if (tables.has("atlas_sealed_pages")) {
      const references = new Map(spaces.map((s) => [s.id, sealed.get(s.ref)]));
      const rows = db.prepare(
        "SELECT wid,pid,revision,nonce,ciphertext FROM atlas_sealed_pages",
      );
      for (const row of rows.iterate()) {
        result.encrypted_records++;
        if (
          !references.get(row.wid)?.has(row.pid) ||
          !Number.isSafeInteger(row.revision) ||
          row.revision < 1 ||
          !validSealedEnvelope(row)
        )
          result.invalid_encrypted_records++;
      }
    }
    for (const u of db.prepare("SELECT id,wid,pid FROM uploads").iterate()) {
      result.uploads++;
      if (
        !workspaceIds.has(u.wid) ||
        typeof u.id !== "string" ||
        !u.id ||
        typeof u.pid !== "string" ||
        !u.pid
      )
        result.invalid_uploads++;
      if (
        !objects.has("media/" + u.id) ||
        objects.get("media/" + u.id) === false
      )
        result.missing_media++;
    }
    return result;
  } finally {
    db.close();
  }
}

function main(args) {
  if (!(args.length === 1 || (args.length === 3 && args[1] === "--baseline")))
    throw Error("usage");
  const current = inspect(args[0]);
  const report = { format: 1, current };
  if (args.length === 3) {
    const baseline = inspect(args[2]);
    report.baseline = baseline;
    report.delta = Object.fromEntries(
      Object.keys(current).map((k) => [k, current[k] - baseline[k]]),
    );
    report.baseline_reductions = Object.fromEntries(
      [
        "workspaces",
        "owners",
        "members",
        "pages",
        "records",
        "encrypted_pages",
        "encrypted_records",
        "uploads",
        "stored_media",
      ].map((k) => [k, Math.max(0, baseline[k] - current[k])]),
    );
  }
  console.log(JSON.stringify(report, null, 2));
  const issues = Object.entries(current).some(
    ([k, v]) =>
      /^(sqlite_integrity_errors|foreign_key_errors|empty_restore|invalid_|missing_)/.test(
        k,
      ) && v > 0,
  );
  return issues ||
    (report.baseline_reductions &&
      Object.values(report.baseline_reductions).some((n) => n > 0))
    ? 1
    : 0;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch {
    console.error(
      "Verification could not be completed. Check input, schema and usage: node scripts/d1-restore-check.mjs DATABASE [--baseline DATABASE]",
    );
    process.exitCode = 2;
  }
}
