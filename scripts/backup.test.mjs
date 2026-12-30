import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  readFileSync,
  writeFileSync,
  mkdtempSync,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  chmodSync,
  readdirSync,
  linkSync,
  symlinkSync,
  unlinkSync,
  realpathSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openSQLite } from "./sqlite.mjs";
import { bootstrap } from "../cloudflare/bootstrap.mjs";
import { d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { run } from "./backup.mjs";
const hash = (s) => createHash("sha256").update(s).digest("hex");
async function setup(t, activated = true) {
  const base = mkdtempSync(join(realpathSync(tmpdir()), "atlas-backup-")),
    data = join(base, "app"),
    out = join(base, "backup"),
    target = join(base, "restored");
  mkdirSync(data, { mode: 0o700 });
  const key = randomBytes(32).toString("base64"),
    file = join(data, "atlas.sqlite"),
    secret = join(data, "atlas.key");
  writeFileSync(secret, key + "\n", { mode: 0o600 });
  writeFileSync(file, "", { mode: 0o600 });
  const db = openSQLite(file);
  t.after(() => {
    db.close();
    rmSync(base, { recursive: true, force: true });
  });
  await bootstrap(db, {
    ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
    ATLAS_KEY: key,
  });
  const update = (sql, ...args) =>
    db
      .prepare(sql)
      .bind(...args)
      .run();
  if (activated)
    await update(
      "UPDATE atlas_owner SET verifier=?,activation=NULL",
      hash("example"),
    );
  const env = { ATLAS_DATA_DIR: data };
  return {
    base,
    data,
    out,
    target,
    key,
    secret,
    db,
    update,
    file,
    create: () => run(["create", "--out", out], env),
    verify: () => run(["verify", "--from", out], env),
    restore: () =>
      run(["restore", "--from", out, "--out", target, "--key", secret], {}),
  };
}
test("SQLite backup verifies history, team policy, attachments and staged imports without copying live credentials", async (t) => {
  const { db, key, update, create, verify, out, target, restore } =
    await setup(t);
  const object = d1Bucket(db),
    attachment = randomBytes(750001);
  const data = {
    pages: [
      {
        id: "home",
        title: "Studio",
        html: "<p>" + "Blue".repeat(2500) + "</p>",
      },
    ],
    __atlasRevisions: [
      { key: "revisions/workspace/x", items: [["id", "Example", ["title"]]] },
    ],
  };
  const acl = {
    teams: [
      {
        id: "group",
        name: "Team",
        members: [{ userId: "owner", role: "manager" }],
        visibility: "private",
      },
    ],
    pages: {
      home: {
        mode: "restricted",
        grants: [
          { id: "group", type: "team", role: "editor", managerRole: "full" },
        ],
      },
    },
  };
  await object.put("snap/app", JSON.stringify(data));
  await object.put(
    "revisions/workspace/x",
    JSON.stringify({ id: { title: "Previous title" } }),
  );
  await object.put("media/abc", attachment);
  await update(
    "UPDATE spaces SET ref='snap/app',acl=?,version=4,accessVersion=2",
    JSON.stringify(acl),
  );
  await update(
    "INSERT INTO uploads VALUES('abc','workspace','home','file.bin','application/octet-stream')",
  );
  await update(
    "INSERT INTO atlas_sessions(hash,expires) VALUES(?,9)",
    hash("session"),
  );
  await update("INSERT INTO atlas_recovery VALUES(1,?,99)", hash("recovery"));
  await update(
    "INSERT INTO grants(hash,wid,kind,role,expires) VALUES(?,'workspace','agent','viewer',9)",
    hash("agent"),
  );
  await update(
    "CREATE TABLE atlas_import_jobs(wid TEXT PRIMARY KEY,kind TEXT,secret TEXT,expires INT,tag TEXT,rev INT)",
  );
  await update(
    "CREATE TABLE atlas_import_items(wid TEXT,sid TEXT,digest TEXT,content TEXT,bytes INT)",
  );
  await update(
    "INSERT INTO atlas_import_jobs VALUES('work','mcp',?,99,'approved:abc',5)",
    hash("credential"),
  );
  await update(
    "INSERT INTO atlas_import_items VALUES('work','page',?,'{}',2)",
    hash("{}"),
  );
  const record = await create();
  assert.equal(record.counts.teamspaces, 1);
  assert.equal(record.counts.attachments, 1);
  assert.equal(record.counts.staged, 1);
  assert.equal(record.counts.pages, 1);
  assert.equal(record.counts.revisions, 1);
  assert.deepEqual(readdirSync(out).sort(), [
    "atlas.snapshot",
    "manifest.json",
  ]);
  assert.ok(!readFileSync(join(out, "manifest.json"), "utf8").includes(key));
  if (process.getuid) {
    assert.equal(statSync(out).mode & 0o077, 0);
    for (const f of readdirSync(out))
      assert.equal(statSync(join(out, f)).mode & 0o077, 0);
  }
  assert.deepEqual(await verify(), record);
  assert.deepEqual(await restore(), record);
  assert.deepEqual(readdirSync(target).sort(), ["atlas.key", "atlas.sqlite"]);
  assert.equal(readFileSync(join(target, "atlas.key"), "utf8").trim(), key);
  const restored = openSQLite(join(target, "atlas.sqlite"));
  try {
    await bootstrap(restored, { ATLAS_KEY: key });
    const snapshot = await restored
      .prepare("SELECT ref,acl,version,accessVersion FROM spaces")
      .first();
    assert.deepEqual(JSON.parse(snapshot.acl), acl);
    assert.equal(snapshot.accessVersion, 2);
    assert.equal(snapshot.version, 4);
    assert.deepEqual(
      await (await d1Bucket(restored).get(snapshot.ref)).json(),
      data,
    );
    assert.deepEqual(
      Buffer.from(
        await (await d1Bucket(restored).get("media/abc")).arrayBuffer(),
      ),
      attachment,
    );
    for (const table of ["grants", "atlas_sessions", "atlas_recovery"]) {
      assert.equal(
        await restored.prepare("SELECT count(*) AS n FROM " + table).first("n"),
        0,
      );
      assert.equal(
        await db.prepare("SELECT count(*) AS n FROM " + table).first("n"),
        1,
      );
    }
    assert.deepEqual(
      await restored
        .prepare("SELECT secret,expires,tag FROM atlas_import_jobs")
        .first(),
      { secret: null, expires: 0, tag: null },
    );
    assert.equal(
      (await db.prepare("SELECT tag FROM atlas_import_jobs").first()).tag,
      "approved:abc",
    );
  } finally {
    restored.close();
  }
  await assert.rejects(restore(), /already exists/);
  await assert.rejects(create(), /already exists/);
});
test("Original Node schema without migration or recovery tables remains supported, including the command line", async (t) => {
  const { update, out, secret, key, data, restore } = await setup(t);
  await update("DROP TABLE atlas_recovery");
  const cli = (...args) =>
    execFileSync(process.execPath, ["scripts/backup.mjs", ...args], {
      encoding: "utf8",
    });
  assert.match(cli("create", "--out", out, "--data", data), /create complete/);
  const summary = cli("verify", "--from", out, "--key", secret);
  assert.match(summary, /verify complete/);
  assert.ok(!summary.includes(key));
  assert.equal((await restore()).counts.workspaces, 1);
});
test("A wrong key, changed manifest or modified snapshot stops restoration before creating a directory", async (t) => {
  const { create, verify, restore, target, out, base } = await setup(t);
  await create();
  const other = join(base, "other");
  writeFileSync(other, randomBytes(32).toString("base64"), { mode: 0o600 });
  await assert.rejects(
    run(["restore", "--from", out, "--key", other, "--out", target]),
    /wrong installation key/,
  );
  const manifest = join(out, "manifest.json"),
    saved = readFileSync(manifest, "utf8");
  writeFileSync(manifest, saved.replace('"pages": 1', '"pages": 2'));
  await assert.rejects(verify(), /Invalid manifest/);
  writeFileSync(manifest, saved);
  const file = join(out, "atlas.snapshot"),
    bytes = readFileSync(file);
  bytes[bytes.length >> 1] ^= 1;
  writeFileSync(file, bytes);
  await assert.rejects(restore(), /checksum mismatch/);
  assert.ok(!existsSync(target));
});
test("Missing attachment, invalid ACL and an incomplete snapshot fail the backup without leaving partial output", async (t) => {
  const { update, create, out } = await setup(t);
  await update(
    "INSERT INTO uploads VALUES('absent','workspace','home','name','text/plain')",
  );
  await assert.rejects(create(), /Missing attachment/);
  await update("DELETE FROM uploads");
  await update(
    "UPDATE spaces SET acl=?",
    JSON.stringify({
      pages: {
        home: {
          mode: "restricted",
          grants: [{ type: "team", id: "missing", role: "editor" }],
        },
      },
    }),
  );
  await assert.rejects(create(), /permissions/);
  await update("UPDATE spaces SET acl='{}'");
  await update("DELETE FROM atlas_parts");
  await assert.rejects(create(), /damaged stored object/);
  assert.ok(!existsSync(out));
});
test("Unactivated, linked, nested and world-readable paths are refused", async (t) => {
  const { update, create, verify, out, data, secret, base } = await setup(
    t,
    false,
  );
  await assert.rejects(create(), /Activate/);
  await update(
    "UPDATE atlas_owner SET verifier=?,activation=NULL",
    hash("example"),
  );
  await assert.rejects(
    run(["create", "--out", join(data, "nested"), "--data", data]),
    /outside/,
  );
  if (process.getuid) {
    chmodSync(secret, 0o644);
    await assert.rejects(create(), /private/);
    chmodSync(secret, 0o600);
    const link = join(base, "key-copy");
    linkSync(secret, link);
    await assert.rejects(create(), /Links/);
    unlinkSync(link);
    symlinkSync(base, out);
    await assert.rejects(create(), /already exists/);
    unlinkSync(out);
  }
  await create();
  writeFileSync(join(out, "other"), "");
  await assert.rejects(verify(), /Expected only/);
});

test("An activated team keeps accounts, roles and enabled authenticators while pending access is removed", async (t) => {
  const { db, key, update, create, verify, target, restore } = await setup(t);
  const { setupMembers } = await import("../cloudflare/members.mjs");
  const { provisionTotp } = await import("../cloudflare/totp.mjs");
  await setupMembers(db);
  const uid = "collab-" + crypto.randomUUID(),
    addr = "reader@example.invalid";
  const { encrypted } = await provisionTotp(key, "Reader", uid);
  await update(
    "INSERT INTO people(id,name,email) VALUES(?,?,?)",
    uid,
    "Reader",
    addr,
  );
  await update(
    "INSERT INTO atlas_member_accounts VALUES(?,?,?,?)",
    uid,
    addr,
    hash("s"),
    hash("v"),
  );
  await update("INSERT INTO members VALUES(?,?,?)", "workspace", uid, "viewer");
  await update(
    "INSERT INTO atlas_member_sessions(hash,uid,expires) VALUES(?,?,?)",
    hash("session"),
    uid,
    Date.now() + 10000,
  );
  await update(
    "INSERT INTO atlas_member_invites(invite_id,hash,wid,email,role,owner,expires) VALUES(?,?,?,?,?,?,?)",
    crypto.randomUUID(),
    hash("claim"),
    "workspace",
    "pending@test.invalid",
    "editor",
    "owner",
    Date.now() + 5000,
  );
  await update(
    "INSERT INTO atlas_member_totp VALUES(?,?,NULL,0,42,?)",
    uid,
    encrypted,
    hash("proof"),
  );
  await update(
    "INSERT INTO atlas_totp VALUES(1,?,?,?,0,NULL)",
    encrypted,
    hash("owner-session"),
    Date.now() + 10000,
  );
  await create();
  await verify();
  await restore();
  const r = openSQLite(join(target, "atlas.sqlite"));
  try {
    for (const table of [
      "atlas_member_sessions",
      "atlas_member_invites",
      "atlas_totp",
    ]) {
      assert.equal(
        await r.prepare("SELECT COUNT(*) AS n FROM " + table).first("n"),
        0,
      );
      assert.equal(
        await db.prepare("SELECT COUNT(*) AS n FROM " + table).first("n"),
        1,
      );
    }
    assert.equal(
      await r
        .prepare("SELECT role FROM members WHERE uid=?")
        .bind(uid)
        .first("role"),
      "viewer",
    );
    const row = await r
      .prepare(
        "SELECT encrypted,claim,last_step FROM atlas_member_totp WHERE uid=?",
      )
      .bind(uid)
      .first();
    assert.ok(row.encrypted === encrypted);
    assert.equal(row.claim, null);
    assert.equal(row.last_step, 42);
  } finally {
    r.close();
  }
});
