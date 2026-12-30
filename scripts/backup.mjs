// Offline backups for the Node SQLite installation only. No shell, SQL dump,
// archive extraction or network round trip. All filenames are fixed by Atlas.
import { DatabaseSync, backup } from "node:sqlite";
import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  createReadStream,
  constants,
  copyFileSync,
  chmodSync,
  lstatSync,
  readFileSync,
  readdirSync,
  realpathSync,
  mkdirSync,
  writeFileSync,
  unlinkSync,
  rmdirSync,
  openSync,
  fsyncSync,
  closeSync,
} from "node:fs";
import { resolve, dirname, join, relative, isAbsolute, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { gunzipSync } from "node:zlib";

const format = "atlas-node-backup-v1";
const dbName = "atlas.sqlite",
  packed = "atlas.snapshot",
  metadata = "manifest.json",
  keyName = "atlas.key";
const sha = (value) => createHash("sha256").update(value).digest("hex");
const isObject = (x) =>
  x !== null && typeof x === "object" && !Array.isArray(x);
const text = (x) => typeof x === "string" && x.length > 0;
class BackupError extends Error {}
function requireState(ok, message) {
  if (!ok) throw new BackupError(message);
}
function checked(file, directory = false) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  requireState(
    stat &&
      (directory ? stat.isDirectory() : stat.isFile() && stat.nlink === 1),
    "Expected an existing private path. Links and shared files are not allowed.",
  );
  if (process.getuid)
    requireState(
      stat.uid === process.getuid() && !(stat.mode & 0o077),
      "Use the service account, private directories (0700) and private files (0600).",
    );
  return stat;
}
function privateDir(dir) {
  checked(dir, true);
  requireState(
    realpathSync(dir) === dir,
    "Use a real directory path without symbolic links.",
  );
}
function readKey(path) {
  requireState(
    realpathSync(dirname(path)) === dirname(path) && checked(path).size <= 128,
    "Invalid key path.",
  );
  const key = readFileSync(path, "utf8").trim();
  requireState(
    /^[A-Za-z0-9+/]{43}=$/.test(key) &&
      Buffer.from(key, "base64").toString("base64") === key,
    "Invalid installation key.",
  );
  return key;
}
function syncFile(path) {
  const fd = openSync(path, "r");
  try {
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
}
function write(path, content) {
  writeFileSync(path, content, { mode: 0o600, flag: "wx", flush: true });
}
async function fresh(path, src, operation) {
  const rel = relative(src, path);
  requireState(
    isAbsolute(rel) || rel === ".." || rel.startsWith(".." + sep),
    "Choose an output outside the source directory.",
  );
  const parent = dirname(path);
  requireState(
    realpathSync(parent) === parent,
    "Choose a real parent directory without symbolic links.",
  );
  requireState(
    !lstatSync(path, { throwIfNoEntry: false }),
    "Destination already exists. Choose a new directory.",
  );
  const parentStat = lstatSync(parent);
  if (process.getuid)
    requireState(
      !(parentStat.mode & 0o022) || parentStat.mode & 0o1000,
      "Choose a private parent directory.",
    );
  mkdirSync(path, { mode: 0o700 });
  const created = lstatSync(path);
  try {
    privateDir(path);
    return await operation();
  } catch (e) {
    // Only the fresh destination is ours. Leave unexpected entries alone.
    const current = lstatSync(path, { throwIfNoEntry: false });
    if (
      !current?.isDirectory() ||
      created.dev !== current.dev ||
      created.ino !== current.ino
    )
      throw e;
    for (const f of [packed, metadata, dbName, keyName]) {
      for (const end of ["", "-shm", "-wal", "-journal"]) {
        try {
          unlinkSync(join(path, f + end));
        } catch {}
      }
    }
    try {
      rmdirSync(path);
    } catch {}
    throw e;
  }
}
function connect(path, readOnly) {
  const db = new DatabaseSync(path, { readOnly, allowExtension: false });
  try {
    db.exec("PRAGMA trusted_schema = OFF; PRAGMA busy_timeout = 5000;");
    requireState(
      !db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view') OR upper(sql) LIKE 'CREATE VIRTUAL TABLE%' LIMIT 1",
        )
        .get(),
      "Only the built-in Atlas schema is supported.",
    );
    return db;
  } catch (e) {
    db.close();
    throw e;
  }
}
function installation(db, key) {
  const row = db
    .prepare(
      "SELECT schema_version,key_fingerprint FROM atlas_installation WHERE id=1",
    )
    .get();
  requireState(
    row?.schema_version === 1 &&
      row.key_fingerprint === sha("atlas-community-key-v1:" + key),
    "Incompatible installation or wrong installation key.",
  );
  const owner = db
    .prepare("SELECT verifier,activation FROM atlas_owner WHERE id=1")
    .get();
  requireState(
    owner?.activation === null && /^[a-f0-9]{64}$/.test(owner.verifier),
    "Activate the owner account before creating a backup.",
  );
}
const exists = (db, name) =>
  !!db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(name);
function clearAccess(db) {
  // Only the offline copy is open for writing. Do not copy valid bearer
  // grants or approvals back into service after a restore.
  db.exec(
    "PRAGMA journal_mode=DELETE; PRAGMA secure_delete=ON; BEGIN IMMEDIATE;",
  );
  try {
    db.exec(
      "DELETE FROM atlas_sessions; DELETE FROM atlas_attempts; DELETE FROM grants;",
    );
    for (const table of ["atlas_member_sessions", "atlas_member_invites"])
      if (exists(db, table)) db.exec("DELETE FROM " + table);
    for (const table of ["atlas_totp", "atlas_member_totp"])
      if (exists(db, table))
        db.exec(
          `DELETE FROM ${table} WHERE session_hash IS NOT NULL; UPDATE ${table} SET claim=NULL;`,
        );
    if (exists(db, "atlas_recovery")) db.exec("DELETE FROM atlas_recovery;");
    if (exists(db, "atlas_import_jobs"))
      db.exec(
        "UPDATE atlas_import_jobs SET secret=NULL,expires=0,tag=NULL,rev=rev+1 WHERE kind='mcp'",
      );
    db.exec("COMMIT;");
  } catch (e) {
    db.exec("ROLLBACK;");
    throw e;
  }
}
function validPermissions(acl, members, pages, totals) {
  const ok = (value) =>
    requireState(value, "Invalid workspace permissions or team membership.");
  const teams = new Set();
  ok(
    isObject(acl) &&
      Array.isArray(acl.teams ?? []) &&
      isObject(acl.pages ?? {}),
  );
  for (const team of acl.teams ?? []) {
    ok(
      text(team.id) &&
        text(team.name) &&
        !teams.has(team.id) &&
        ["open", "closed", "private"].includes(team.visibility) &&
        Array.isArray(team.members),
    );
    teams.add(team.id);
    const seen = new Set();
    for (const m of team.members) {
      ok(
        members.has(m.userId) &&
          !seen.has(m.userId) &&
          ["member", "manager"].includes(m.role),
      );
      seen.add(m.userId);
    }
  }
  totals.teamspaces += teams.size;
  for (const [id, p] of Object.entries(acl.pages ?? {})) {
    ok(
      text(id) &&
        ["inherit", "restricted", "workspace"].includes(p.mode) &&
        Array.isArray(p.grants),
    );
    if (!pages.has(id)) totals.detachedPolicies++;
    const seen = new Set();
    for (const g of p.grants) {
      ok(
        g.type === "user"
          ? members.has(g.id)
          : g.type === "team" && teams.has(g.id),
      );
      ok(["viewer", "commenter", "content", "editor", "full"].includes(g.role));
      ok(
        !Object.hasOwn(g, "managerRole") ||
          (g.type === "team" &&
            g.role === "editor" &&
            g.managerRole === "full"),
      );
      const target = g.type + ":" + g.id;
      ok(!seen.has(target));
      seen.add(target);
    }
  }
}
function checkObjects(db) {
  const values = new Map();
  const parts = db.prepare(
    "SELECT part,payload FROM atlas_parts WHERE generation=? ORDER BY part",
  );
  const valid = (ok) =>
    requireState(ok, "Incomplete or damaged stored object.");
  // Decode one object at a time. Never use a DB field as a filename.
  for (const row of db.prepare("SELECT * FROM atlas_objects").iterate()) {
    valid(
      text(row.name) &&
        text(row.generation) &&
        row.bytes >= 0 &&
        row.bytes <= 25_000_000 &&
        [0, 1].includes(row.gzip),
    );
    let bytes = 0,
      n = 0;
    const blocks = [];
    for (const part of parts.iterate(row.generation)) {
      valid(part.part === n++ && part.payload.length <= 1_000_000);
      const data = Buffer.from(part.payload, "base64");
      bytes += data.length;
      valid(bytes <= row.bytes && data.toString("base64") === part.payload);
      blocks.push(data);
    }
    valid(bytes === row.bytes && n === row.parts);
    let value = Buffer.concat(blocks, bytes);
    if (row.gzip) value = gunzipSync(value, { maxOutputLength: 25_000_000 });
    if (row.name.startsWith("media/")) {
      values.set(row.name, { digest: sha(value), size: value.length });
    } else if (
      row.name.startsWith("snap/") ||
      row.name.startsWith("revisions/")
    ) {
      const payload = JSON.parse(
        new TextDecoder("utf-8", { fatal: true }).decode(value),
      );
      valid(isObject(payload));
      if (row.name.startsWith("revisions/")) {
        values.set(row.name, { keys: new Set(Object.keys(payload)) });
        continue;
      }
      valid(Array.isArray(payload.pages));
      const pages = new Map();
      for (const page of payload.pages) {
        valid(
          text(page.id) &&
            !pages.has(page.id) &&
            typeof page.title === "string" &&
            (!page.db || Array.isArray(page.db.rows)),
        );
        pages.set(page.id, page.parent);
      }
      for (const id of pages.keys()) {
        let parent = pages.get(id),
          depth = 0;
        while (parent) {
          valid(++depth <= 80 && pages.has(parent));
          parent = pages.get(parent);
        }
      }
      const history = payload.__atlasRevisions ?? [];
      valid(Array.isArray(history) && history.length <= 30);
      values.set(row.name, { pages, history });
    }
  }
  return values;
}
function inspect(db, key) {
  installation(db, key);
  const integrity = db.prepare("PRAGMA integrity_check").all();
  requireState(
    integrity.length === 1 &&
      integrity[0].integrity_check === "ok" &&
      !db.prepare("PRAGMA foreign_key_check").get(),
    "SQLite integrity check failed.",
  );
  const clean = (ok) =>
    requireState(ok, "Backup contains live access credentials.");
  clean(
    !db
      .prepare(
        "SELECT 1 FROM grants UNION ALL SELECT 1 FROM atlas_sessions LIMIT 1",
      )
      .get(),
  );
  if (exists(db, "atlas_recovery"))
    clean(!db.prepare("SELECT 1 FROM atlas_recovery LIMIT 1").get());
  for (const table of ["atlas_member_sessions", "atlas_member_invites"])
    if (exists(db, table))
      clean(!db.prepare("SELECT 1 FROM " + table + " LIMIT 1").get());
  for (const table of ["atlas_totp", "atlas_member_totp"])
    if (exists(db, table))
      clean(
        !db
          .prepare(
            `SELECT 1 FROM ${table} WHERE session_hash IS NOT NULL OR claim IS NOT NULL`,
          )
          .get(),
      );
  if (exists(db, "atlas_member_accounts"))
    requireState(
      !db
        .prepare(
          "SELECT 1 FROM atlas_member_accounts a LEFT JOIN people p ON p.id=a.uid WHERE p.id IS NULL OR lower(p.email)<>a.email OR NOT EXISTS (SELECT 1 FROM members m WHERE m.uid=a.uid) OR EXISTS (SELECT 1 FROM members m WHERE m.uid=a.uid AND m.role NOT IN ('viewer','commenter','editor')) LIMIT 1",
        )
        .get(),
      "Invalid collaborator membership.",
    );
  const totals = {
    workspaces: 0,
    pages: 0,
    teamspaces: 0,
    attachments: 0,
    revisions: 0,
    staged: 0,
    detachedPolicies: 0,
    detachedFiles: 0,
  };
  const objects = checkObjects(db),
    spaces = new Map();
  const accounts = new Set(
    exists(db, "atlas_member_accounts")
      ? db
          .prepare("SELECT uid FROM atlas_member_accounts")
          .all()
          .map((row) => row.uid)
      : [],
  );
  if (exists(db, "atlas_member_totp")) {
    for (const entry of db
      .prepare("SELECT uid FROM atlas_member_totp")
      .iterate())
      requireState(accounts.has(entry.uid), "Orphaned authenticator.");
  }
  const memberships = db.prepare("SELECT uid,role FROM members WHERE wid=?");
  requireState(
    !db
      .prepare(
        "SELECT 1 FROM members m LEFT JOIN spaces s ON s.id=m.wid LEFT JOIN people p ON p.id=m.uid WHERE p.id IS NULL OR s.id IS NULL LIMIT 1",
      )
      .get(),
    "Missing member or workspace.",
  );
  for (const s of db
    .prepare("SELECT id,version,accessVersion,acl,ref FROM spaces")
    .iterate()) {
    const data = objects.get(s.ref);
    requireState(
      text(s.id) && s.version >= 1 && s.accessVersion >= 0 && data?.pages,
      "Workspace snapshot missing or invalid.",
    );
    const users = new Set();
    for (const m of memberships.iterate(s.id)) {
      requireState(
        (m.uid === "owner" && m.role === "owner") ||
          (m.uid.startsWith("collab-") &&
            accounts.has(m.uid) &&
            ["viewer", "commenter", "editor"].includes(m.role)),
        "Invalid workspace account or role.",
      );
      users.add(m.uid);
    }
    requireState(users.has("owner"), "Workspace owner missing.");
    validPermissions(JSON.parse(s.acl), users, data.pages, totals);
    for (const h of data.history) {
      const rev = objects.get(h.key);
      requireState(
        rev?.keys &&
          h.key.startsWith("revisions/" + s.id + "/") &&
          Array.isArray(h.items) &&
          h.items.every(([id]) => rev.keys.has(id)),
        "Missing revision or history item.",
      );
      totals.revisions++;
    }
    spaces.set(s.id, data.pages);
    totals.pages += data.pages.size;
  }
  totals.workspaces = spaces.size;
  requireState(spaces.size > 0, "No workspace found.");
  for (const f of db
    .prepare("SELECT id,wid,pid,name,type FROM uploads")
    .iterate()) {
    requireState(
      text(f.id) &&
        text(f.pid) &&
        text(f.name) &&
        text(f.type) &&
        spaces.has(f.wid) &&
        objects.get("media/" + f.id)?.size > 0,
      "Missing attachment or invalid metadata.",
    );
    if (!spaces.get(f.wid).has(f.pid)) totals.detachedFiles++;
    totals.attachments++;
  }
  if (exists(db, "atlas_import_jobs")) {
    clean(
      !db
        .prepare(
          "SELECT 1 FROM atlas_import_jobs WHERE kind='mcp' AND (secret IS NOT NULL OR expires!=0 OR tag IS NOT NULL) LIMIT 1",
        )
        .get(),
    );
    for (const row of db
      .prepare(
        "SELECT i.sid,i.content,i.digest,i.bytes,j.wid AS job FROM atlas_import_items i LEFT JOIN atlas_import_jobs j ON j.wid=i.wid",
      )
      .iterate()) {
      requireState(
        text(row.job) &&
          Buffer.byteLength(row.content) === row.bytes &&
          sha(row.content) === row.digest,
        "Invalid staged import record.",
      );
      if (row.sid.startsWith("file:")) {
        const file = JSON.parse(row.content);
        requireState(
          text(file.expected) &&
            objects.get("media/" + file.id)?.digest === file.expected,
          "Missing or damaged staged attachment.",
        );
      }
      totals.staged++;
    }
  }
  return totals;
}
async function fileDigest(file) {
  const digest = createHash("sha256");
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest("hex");
}
function sign(record, key) {
  const hmacKey = createHmac("sha256", Buffer.from(key, "base64"))
    .update(format)
    .digest();
  return createHmac("sha256", hmacKey).update(JSON.stringify(record)).digest();
}
async function verify(dir, key) {
  privateDir(dir);
  const source = join(dir, packed),
    manifest = join(dir, metadata);
  requireState(
    readdirSync(dir).length === 2 && checked(manifest).size <= 4096,
    "Expected only an Atlas backup and its manifest.",
  );
  const { record, signature } = JSON.parse(readFileSync(manifest, "utf8"));
  requireState(
    isObject(record) &&
      record.format === format &&
      typeof signature === "string" &&
      /^[0-9a-f]{64}$/.test(signature) &&
      timingSafeEqual(sign(record, key), Buffer.from(signature, "hex")),
    "Invalid manifest or wrong installation key.",
  );
  requireState(
    checked(source).size === record.bytes &&
      (await fileDigest(source)) === record.sha256,
    "Backup checksum mismatch.",
  );
  const db = connect(source, true);
  try {
    const totals = inspect(db, key);
    requireState(
      JSON.stringify(totals) === JSON.stringify(record.counts),
      "Backup inventory mismatch.",
    );
    return record;
  } finally {
    db.close();
  }
}
async function create(dir, out) {
  privateDir(dir);
  const file = join(dir, dbName),
    key = readKey(join(dir, keyName));
  checked(file);
  for (const suffix of ["-wal", "-journal", "-shm"])
    if (lstatSync(file + suffix, { throwIfNoEntry: false }))
      checked(file + suffix);
  return fresh(out, dir, async () => {
    const target = join(out, packed);
    write(target, "");
    const db = connect(file, true);
    try {
      installation(db, key);
      await backup(db, target);
    } finally {
      db.close();
    }
    const copy = connect(target, false);
    let counts;
    try {
      installation(copy, key);
      clearAccess(copy);
      counts = inspect(copy, key);
    } finally {
      copy.close();
    }
    syncFile(target);
    const record = {
      format,
      created: new Date().toISOString(),
      bytes: checked(target).size,
      sha256: await fileDigest(target),
      counts,
    };
    write(
      join(out, metadata),
      JSON.stringify(
        { record, signature: sign(record, key).toString("hex") },
        null,
        2,
      ) + "\n",
    );
    return record;
  });
}
async function restore(dir, out, key) {
  const record = await verify(dir, key);
  return fresh(out, dir, async () => {
    const target = join(out, dbName);
    copyFileSync(join(dir, packed), target, constants.COPYFILE_EXCL);
    chmodSync(target, 0o600);
    requireState(
      (await fileDigest(target)) === record.sha256,
      "Restored database checksum mismatch.",
    );
    syncFile(target);
    // The installation becomes usable only after the verified copy is complete.
    write(join(out, keyName), key + "\n");
    return record;
  });
}
const help = `Atlas Node backups
  node scripts/backup.mjs create --out NEW_DIR [--data DATA_DIR]
  node scripts/backup.mjs verify --from BACKUP_DIR [--key KEY_FILE]
  node scripts/backup.mjs restore --from BACKUP_DIR --out NEW_DIR [--key KEY_FILE]

Default data folder is ATLAS_DATA_DIR or .atlas/server. Keep atlas.key separate.
Backups contain sensitive data in clear text. Use encrypted storage.`;
export async function run(args, env = process.env) {
  const [command, ...rest] = args;
  const { values } = parseArgs({
    args: rest,
    options: {
      from: { type: "string" },
      out: { type: "string" },
      data: { type: "string" },
      key: { type: "string" },
    },
  });
  const required = {
    create: ["out"],
    verify: ["from"],
    restore: ["from", "out"],
  };
  requireState(
    Object.hasOwn(required, command) &&
      required[command].every((k) => values[k]?.trim()) &&
      Object.entries(values).every(
        ([k, v]) =>
          v.trim() &&
          (required[command].includes(k) ||
            k === (command === "create" ? "data" : "key")),
      ),
    help,
  );
  const data = resolve(values.data || env.ATLAS_DATA_DIR || ".atlas/server");
  if (command === "create") return create(data, resolve(values.out));
  const key = readKey(resolve(values.key || join(data, keyName)));
  const dir = resolve(values.from);
  return command === "verify"
    ? verify(dir, key)
    : restore(dir, resolve(values.out), key);
}
if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  process.umask(0o077);
  if (process.argv.slice(2).includes("--help")) console.log(help);
  else
    try {
      const result = await run(process.argv.slice(2));
      console.log("Atlas", process.argv[2], "complete", result.created);
      console.log(JSON.stringify(result.counts));
      console.log("SHA-256", result.sha256);
      if (result.counts.detachedPolicies || result.counts.detachedFiles)
        console.warn(
          "Review detached files or access rules from removed pages.",
        );
      if (process.argv[2] === "create")
        console.log(
          "Keep atlas.key separately. Use encrypted storage for this backup.",
        );
      if (process.argv[2] === "restore")
        console.log(
          "Restored without active sessions, recovery codes or API grants. Sign in with the password at backup time.",
        );
    } catch (e) {
      console.error(
        e instanceof BackupError
          ? e.message
          : "Backup operation failed. Check source, schema, integrity, storage permissions and free space.",
      );
      process.exitCode = 1;
    }
}
