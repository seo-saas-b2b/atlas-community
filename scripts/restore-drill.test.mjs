import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { compile } from "../cloudflare/build.mjs";
import { d1Bucket } from "../cloudflare/d1-bucket.mjs";
import { run } from "./backup.mjs";
import { openSQLite } from "./sqlite.mjs";

test("A disposable SQLite restore recovers content and rights while invalidating old credentials", async (t) => {
  const origin = "https://restore-drill.example.invalid";
  const base = mkdtempSync(
    join(realpathSync(tmpdir()), "atlas-restore-drill-"),
  );
  const sourcePath = join(base, "source");
  const backupPath = join(base, "backup");
  const restorePath = join(base, "restored");
  const keyPath = join(sourcePath, "atlas.key");
  const sourceFile = join(sourcePath, "atlas.sqlite");
  const bundle = join(base, "worker.mjs");
  let source, restored;
  t.after(() => {
    restored?.close();
    source?.close();
    rmSync(base, { recursive: true, force: true });
  });
  await compile(origin, bundle);
  const { default: worker } = await import(pathToFileURL(bundle).href);

  const installationKey = randomBytes(32).toString("base64");
  const activationCode = randomBytes(32).toString("hex");
  const ownerPassword = randomBytes(32).toString("hex");
  const memberPassword = randomBytes(32).toString("hex");
  const email = "collaborator@restore-drill.example.invalid";
  mkdirSync(sourcePath, { mode: 0o700 });
  writeFileSync(keyPath, installationKey, { mode: 0o600 });
  writeFileSync(sourceFile, "", { mode: 0o600 });
  source = openSQLite(sourceFile);

  function call(db, path, { cookie, token, body } = {}) {
    return worker.fetch(
      new Request(origin + path, {
        method: body === undefined ? "GET" : "POST",
        headers: {
          Origin: origin,
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
          ...(cookie ? { Cookie: cookie } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: JSON.stringify(body),
      }),
      {
        DB: db,
        ATLAS_ORIGIN: origin,
        ATLAS_KEY: installationKey,
        ATLAS_ACTIVATION_CODE: activationCode,
        ATLAS_LOCAL_ONLY: "1",
      },
    );
  }
  const workspace = { id: "workspace" };
  const load = (db, cookie) =>
    call(db, "/api/load", { cookie, body: workspace });
  const readStatus = async (response, status = 200) => {
    assert.equal(response.status, status, await response.clone().text());
    return response;
  };
  const session = async (response) => {
    await readStatus(response);
    const cookie = response.headers.get("set-cookie")?.split(";")[0];
    assert.ok(cookie);
    return cookie;
  };

  const oldOwner = await session(
    await call(source, "/_atlas/activate", {
      body: { code: activationCode, password: ownerPassword },
    }),
  );
  const invitation = await readStatus(
    await call(source, "/_atlas/member-invite", {
      cookie: oldOwner,
      body: { ...workspace, email, role: "editor" },
    }),
  );
  const { code } = await invitation.json();
  const oldMember = await session(
    await call(source, "/_atlas/member-claim", {
      body: {
        code,
        email,
        name: "Synthetic collaborator",
        password: memberPassword,
      },
    }),
  );
  const memberId = await source
    .prepare("SELECT id FROM people WHERE email=?")
    .bind(email)
    .first("id");
  assert.ok(memberId);
  const pages = [
    { id: "home", title: "Synthetic home", html: "<p>Sample home body</p>" },
    {
      id: "review",
      title: "Synthetic review",
      html: "<p>Sample review body</p>",
    },
    {
      id: "private",
      title: "Synthetic private",
      html: "<p>Sample private body</p>",
    },
  ];
  const acl = {
    pages: {
      review: {
        mode: "restricted",
        grants: [{ id: memberId, type: "user", role: "viewer" }],
      },
      private: { mode: "restricted", grants: [] },
    },
  };
  const sourceBucket = d1Bucket(source);
  const ref = await source
    .prepare("SELECT ref FROM spaces WHERE id='workspace'")
    .first("ref");
  await sourceBucket.put(ref, JSON.stringify({ pages }));
  await source
    .prepare(
      "UPDATE spaces SET acl=?,version=7,accessVersion=3 WHERE id='workspace'",
    )
    .bind(JSON.stringify(acl))
    .run();
  const attachment = Uint8Array.of(0, 255, 20, 40, 80, 100, 0, 127, 128);
  await sourceBucket.put("media/sample-attachment", attachment);
  await source
    .prepare(
      "INSERT INTO uploads(id,wid,pid,name,type) VALUES('sample-attachment','workspace','review','sample.bin','application/octet-stream')",
    )
    .run();

  await readStatus(await load(source, oldOwner));
  await readStatus(await load(source, oldMember));
  const issued = await readStatus(
    await call(source, "/api/agent", {
      cookie: oldOwner,
      body: {
        ...workspace,
        role: "viewer",
        pageId: "home",
        label: "Synthetic connector",
      },
    }),
  );
  const { token } = await issued.json();
  const agentRead = (db) => call(db, "/v1/list_pages", { token, body: {} });
  await readStatus(await agentRead(source));
  assert.ok(
    Number.isSafeInteger(
      await source
        .prepare("SELECT lastUsed FROM grants WHERE kind='agent'")
        .first("lastUsed"),
    ),
  );

  const created = await run(
    ["create", "--data", sourcePath, "--out", backupPath],
    {},
  );
  const verified = await run(
    ["verify", "--from", backupPath, "--key", keyPath],
    {},
  );
  assert.deepEqual(verified, created);
  const restore = (out) =>
    run(["restore", "--from", backupPath, "--key", keyPath, "--out", out], {});
  const started = performance.now();
  assert.deepEqual(await restore(restorePath), verified);
  t.diagnostic(
    `Disposable SQLite restore completed in ${(performance.now() - started).toFixed(1)} ms.`,
  );
  assert.equal(verified.counts.pages, pages.length);
  assert.equal(verified.counts.attachments, 1);
  await assert.rejects(restore(sourcePath), /already exists/);
  await assert.rejects(restore(restorePath), /already exists/);

  restored = openSQLite(join(restorePath, "atlas.sqlite"));
  await readStatus(await load(restored, oldOwner), 401);
  await readStatus(await load(restored, oldMember), 401);
  await readStatus(await agentRead(restored), 401);
  assert.equal(
    await restored.prepare("SELECT lastUsed FROM grants LIMIT 1").first(),
    null,
  );
  await readStatus(await load(source, oldOwner));
  await readStatus(await load(source, oldMember));
  await readStatus(await agentRead(source));

  const newOwner = await session(
    await call(restored, "/_atlas/login", {
      body: { password: ownerPassword },
    }),
  );
  const newMember = await session(
    await call(restored, "/_atlas/member-login", {
      body: { email, password: memberPassword },
    }),
  );
  const ownerState = await (
    await readStatus(await load(restored, newOwner))
  ).json();
  assert.deepEqual(ownerState.data.pages, pages);
  assert.equal(ownerState.role, "owner");
  assert.equal(ownerState.version, 7);
  assert.equal(ownerState.accessVersion, 3);
  assert.equal(
    ownerState.members.find(({ id }) => id === memberId)?.role,
    "editor",
  );
  const memberState = await (
    await readStatus(await load(restored, newMember))
  ).json();
  assert.deepEqual(memberState.data.pages, pages.slice(0, 2));
  assert.deepEqual(memberState.roles, { home: "editor", review: "viewer" });
  const media = await call(restored, "/media/sample-attachment", {
    cookie: newMember,
  });
  assert.equal(media.status, 200);
  assert.deepEqual(new Uint8Array(await media.arrayBuffer()), attachment);
  await readStatus(
    await call(restored, "/media/sample-attachment", { cookie: oldMember }),
    401,
  );
});
