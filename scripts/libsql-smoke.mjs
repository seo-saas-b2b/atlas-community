import assert from "node:assert/strict";
import { createClient } from "@libsql/client";
import { syntheticVault } from "./legacy-smoke.mjs";
import { libsqlDatabase, forward } from "./libsql.mjs";
import { randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const origin = "https://example.test";
export async function testVercel(worker) {
  const dir = mkdtempSync(join(tmpdir(), "atlas-vercel-"));
  const open = () => createClient({ url: "file:" + join(dir, "test.db") });
  let c = open(),
    db = libsqlDatabase(c);
  const env = {
    ATLAS_ORIGIN: origin,
    ATLAS_KEY: randomBytes(32).toString("base64"),
    ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
  };
  let cookie;
  async function call(path, body, expected = 200) {
    const req = new Request(
      origin + "/api/entry?atlas_route=" + encodeURIComponent(path),
      {
        method: body ? "POST" : "GET",
        body: body ? JSON.stringify(body) : undefined,
        headers: {
          origin,
          "content-type": "application/json",
          ...(cookie ? { cookie } : {}),
        },
      },
    );
    const r = await forward(worker, req, env, db);
    assert.equal(r.status, expected, path);
    return r;
  }
  try {
    assert.match(
      await (await call("")).text(),
      /name="atlas-setup" content="yes"/,
    );
    await call("api/load", { id: "workspace" }, 401);
    const login = await call("_atlas/activate", {
      password: randomBytes(32).toString("hex"),
      code: env.ATLAS_ACTIVATION_CODE,
    });
    cookie = login.headers.get("set-cookie").split(";")[0];
    env.ATLAS_LOCAL_ONLY = "1";
    assert.match(
      await (await call("")).text(),
      /name="atlas-remote-images" content="locked"/,
    );
    await call(
      "api/settings",
      { key: "fictional-test-key-for-this-case" },
      403,
    );
    await call("api/settings", { key: "" });
    await call("api/imagePrivacy", {}, 403);
    await call(
      "api/calm",
      { id: "workspace", reviewed: true, prompt: "ask", text: "test" },
      403,
    );
    await call("api/photos", { id: "workspace", query: "example" }, 403);
    const profile = await (await call("api/me", {})).json();
    assert.equal(profile.localOnly, true);
    assert.equal(profile.gemini, false);
    const account = profile.user.id;
    const fixture = await syntheticVault(account);
    await call("api/vault", { account: "other-user" }, 403);
    await call("api/vault", fixture.write);
    await call("api/vault", fixture.write, 409);
    const changed = await syntheticVault(account, 2);
    await call("api/vault", changed.write);
    await call("api/vault", fixture.write, 409);
    delete env.ATLAS_LOCAL_ONLY;
    const state = await (await call("api/load", { id: "workspace" })).json();
    state.data.pages[0].title = "Persisted";
    await call("api/save", {
      id: "workspace",
      data: state.data,
      version: state.version,
      accessVersion: state.accessVersion,
    });
    c.close();
    c = open();
    db = libsqlDatabase(c);
    await changed.verify(await call("api/vault", { account }));
    assert.equal(
      (await (await call("api/load", { id: "workspace" })).json()).data.pages[0]
        .title,
      "Persisted",
    );
    console.log(
      "OK · Vercel adapter, transactional libSQL, owner activation, persistent vault and workspace",
    );
  } finally {
    c.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
