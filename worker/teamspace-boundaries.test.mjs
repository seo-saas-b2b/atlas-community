// Real ACL, agent and object-store routes over a fresh in-memory SQLite/D1
// database per test. No network, invitations, production files or credentials.
import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { atlas } from "./atlas.mjs";
import { setupD1, d1Bucket } from "../cloudflare/d1-bucket.mjs";

function localBinding(sqlite) {
  function prepare(sql, args = []) {
    const statement = () => sqlite.prepare(sql);
    return {
      bind: (...values) => prepare(sql, values),
      first: async () => statement().get(...args) ?? null,
      run: async () => ({ meta: statement().run(...args) }),
      all: async () => ({ results: statement().all(...args) }),
      execute: () => {
        const results = statement().all(...args);
        return {
          results,
          meta: sqlite.prepare("SELECT changes() AS changes").get(),
        };
      },
    };
  }
  return {
    prepare,
    async batch(statements) {
      sqlite.exec("BEGIN");
      try {
        const out = statements.map((s) => s.execute());
        sqlite.exec("COMMIT");
        return out;
      } catch (e) {
        sqlite.exec("ROLLBACK");
        throw e;
      }
    },
  };
}

const manager = { userId: "lead", role: "manager" };
const contributor = { userId: "author", role: "member" };
const revision = ({ version, accessVersion }) => ({ version, accessVersion });
const owner = "owner";
const label = "Synthetic confidential team";
async function fixture(t, visibility = "private") {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec("PRAGMA foreign_keys=ON");
  sqlite.exec(
    "CREATE TABLE atlas_sessions(hash TEXT PRIMARY KEY,expires INTEGER); INSERT INTO atlas_sessions VALUES('session-fixture',4102444800000)",
  );
  t.after(() => sqlite.close());
  await setupD1(localBinding(sqlite));

  async function send(actor, path, body, status = 200, token) {
    const upload = typeof body === "string";
    const headers = {
      "content-type": upload ? "text/plain" : "application/json",

      ...(upload
        ? {
            "x-atlas-upload": "1",
            "content-length": String(Buffer.byteLength(body)),
          }
        : {}),
      ...(token ? { authorization: "Bearer " + token } : {}),
    };
    const request = new Request("https://atlas.test" + path, {
      method: body === undefined ? "GET" : "POST",
      headers,
      body: upload ? body : JSON.stringify(body),
    });
    // Fresh bindings per request ensure nothing depends on an in-memory cache.
    const DB = localBinding(sqlite);
    const res = await atlas(request, {
      DB,
      BUCKET: d1Bucket(DB),
      ownerSession: actor ? "session-fixture" : null,
      principal: actor
        ? { uid: actor, name: actor, email: actor + "@test.invalid" }
        : undefined,
    });
    const result = res.headers.get("content-type").includes("application/json")
      ? await res.json()
      : await res.text();
    assert.equal(
      res.status,
      status,
      [actor, path, JSON.stringify(result).slice(0, 120)].join(" "),
    );
    return result;
  }

  const { id } = await send(owner, "/api/create", {
    name: "Synthetic",
    data: { pages: [{ id: "lobby", title: "General" }] },
  });
  const roles = {
    owner: "owner",
    lead: "editor",
    author: "viewer",
    other: "editor",
    guest: "guest",
  };
  for (const [actor, role] of Object.entries(roles)) {
    await send(actor, "/api/me", {});
    sqlite
      .prepare("INSERT OR IGNORE INTO members VALUES(?,?,?)")
      .run(id, actor, role);
  }
  const api = (actor, action, body = {}, status) =>
    send(actor, "/api/" + action, { ...body, id }, status);
  const load = (actor) => api(actor, "load");
  const team = {
    name: label,
    visibility,
    icon: "team",
    members: [manager, contributor],
  };
  const { teamId } = await api(owner, "teamSave", team);
  const workspace = await load("lead");
  const { pageId } = await api("lead", "newRestricted", {
    ...revision(workspace),
    teamId,
    database: true,
  });
  const state = await load("lead");
  const page = state.data.pages.find((p) => p.id === pageId);
  page.title = "Confidential database";
  page.db.rows.push({
    id: "card",
    title: "Confidential card",
    notes: "Project Zephyr",
  });
  state.data.pages.push({
    id: "child",
    title: "Confidential detail",
    parent: pageId,
    html: "<p>Synthetic child</p>",
  });
  await api("lead", "save", { ...revision(state), data: state.data });
  const updateTeam = (members) =>
    api(owner, "teamSave", { ...team, teamId, members });
  const upload = (actor, status) =>
    send(
      actor,
      "/api/upload?id=" + id + "&pid=child&name=test.txt",
      "Private synthetic bytes",
      status,
    );
  return { api, send, load, teamId, pageId, updateTeam, upload };
}

test("A private team and descendants persist only for members. Anonymous, guest and outside identities cannot read files, comments or visit metadata", async (t) => {
  const { api, send, load, teamId, pageId, upload } = await fixture(t);
  const mine = await load("author");
  assert.deepEqual(mine.teamPages[teamId], [pageId]);
  assert.equal(mine.roles[pageId], "editor");
  assert.equal(mine.roles.child, "editor");
  const db = mine.data.pages.find((p) => p.id === pageId);
  db.db.rows[0].title = "Confidential update";
  await api("author", "save", { ...revision(mine), data: mine.data });
  const reloaded = await load("lead");
  assert.equal(
    reloaded.data.pages.find((p) => p.id === pageId).db.rows[0].title,
    "Confidential update",
  );
  const file = await upload("author");
  assert.equal(await send("lead", file.url), "Private synthetic bytes");
  await api("author", "seen", { pageId, rowId: "card" });
  assert.equal(
    (await api("lead", "readers", { pageId, rowId: "card" })).total,
    1,
  );
  for (const actor of ["other", "guest"]) {
    const external = await load(actor);
    assert.deepEqual(external.teams, []);
    assert.deepEqual(external.teamPages, {});
    const snapshot = JSON.stringify(external);
    for (const text of [label, teamId, pageId, "Confidential", "Zephyr"])
      assert(!snapshot.includes(text));
    await api(actor, "teamJoin", { teamId, join: true }, 403);
    await api(actor, "readers", { pageId, rowId: "card" }, 404);
    await api(actor, "discussionList", { pageId: "child" }, 404);
    await api(actor, "history", { pageId: "child" }, 403);
    await send(actor, file.url, undefined, 404);
    await upload(actor, 403);
  }
  await api(null, "load", {}, 401);
  await api(null, "public", { token: "fake" }, 403);
  await api(null, "seen", { pageId }, 401);
  await send(null, file.url, undefined, 404);
  await send(
    null,
    "/mcp",
    {
      jsonrpc: "2.0",
      method: "tools/call",
      id: 1,
      params: { name: "list_pages", arguments: {} },
    },
    401,
  );
});

for (const visibility of ["open", "closed", "private"]) {
  test(
    visibility +
      " team grants do not extend to workspace bearer keys or anonymous media requests",
    async (t) => {
      const { api, send, load, pageId, upload } = await fixture(t, visibility);
      const other = await load("other");
      assert.equal(
        other.roles[pageId],
        visibility === "open" ? "viewer" : undefined,
      );
      assert.equal(other.teams.length, visibility === "private" ? 0 : 1);
      const file = await upload("lead");
      await send(
        "other",
        file.url,
        undefined,
        visibility === "open" ? 200 : 404,
      );
      await api(owner, "agent", { pageId, role: "viewer" }, 403);
      for (const role of ["viewer", "editor"]) {
        const { token } = await api(owner, "agent", { role });
        const rest = (name, args, status) =>
          send(null, "/v1/" + name, args, status, token);
        assert.deepEqual(
          (await rest("list_pages", {})).map((x) => x.id),
          ["lobby"],
        );
        assert.deepEqual(await rest("search", { query: "Zephyr" }), []);
        for (const id of [pageId, "card", "child"])
          await rest("get_page", { id }, 404);
        await rest("list_rows", { id: pageId }, 404);
        await send(null, file.url, undefined, 404, token);
        for (const path of ["/mcp", "/v1/mcp"]) {
          const mcp = (name, args) =>
            send(
              null,
              path,
              {
                jsonrpc: "2.0",
                id: 2,
                method: "tools/call",
                params: { name, arguments: args },
              },
              200,
              token,
            );
          const listed = await mcp("list_pages", {});
          assert.deepEqual(
            JSON.parse(listed.result.content[0].text).map((p) => p.id),
            ["lobby"],
          );
          assert.equal(
            (await mcp("get_page", { id: "card" })).result.isError,
            true,
          );
        }
      }
    },
  );
}

test("New team roots follow managers on demotion, reassignment, removal, and deletion. An unrelated direct grant survives.", async (t) => {
  const { api, send, load, pageId, teamId, updateTeam, upload } =
    await fixture(t);
  const file = await upload("lead");
  const policy = {
    mode: "restricted",
    pageId,
    grants: [
      { type: "team", id: teamId, role: "editor" },
      { type: "user", id: "guest", role: "viewer" },
    ],
  };
  await api("lead", "pageAccess", policy);
  const prior = await load("lead");
  assert.equal(prior.roles[pageId], "full");
  assert.equal((await load("guest")).roles[pageId], "viewer");
  await api("lead", "seen", { pageId });
  await updateTeam([
    { userId: "lead", role: "member" },
    { userId: "author", role: "manager" },
  ]);
  assert.equal((await load("lead")).roles[pageId], "editor");
  assert.equal((await load("author")).roles[pageId], "full");
  await api("lead", "pageAccess", policy, 403);
  await updateTeam([{ userId: "author", role: "manager" }]);
  assert.equal((await load("lead")).roles[pageId], undefined);
  await api("lead", "save", { ...revision(prior), data: prior.data }, 409);
  await send("lead", file.url, undefined, 404);
  assert.equal((await api(owner, "readers", { pageId })).total, 0);
  await api(owner, "teamDelete", { teamId });
  assert.equal((await load("author")).roles[pageId], undefined);
  assert.equal((await load("guest")).roles[pageId], "viewer");
  assert.equal((await load(owner)).roles[pageId], "owner");
});

test("Existing personal grants survive team removal and clients cannot inject manager privileges", async (t) => {
  const { api, load, teamId, updateTeam } = await fixture(t);
  await api(owner, "pageAccess", {
    pageId: "lobby",
    mode: "restricted",
    grants: [
      { type: "user", id: "other", role: "full" },
      { type: "team", id: teamId, role: "editor", managerRole: "full" },
    ],
  });
  assert.equal((await load("lead")).roles.lobby, "editor");
  await updateTeam([]);
  assert.equal((await load("lead")).roles.lobby, undefined);
  assert.equal((await load("other")).roles.lobby, "full");
});
