import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import { discussion } from "./discussion.mjs";

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  const migrations = new URL("../scripts/fixtures/", import.meta.url);
  for (const name of readdirSync(migrations)
    .filter((name) => name.endsWith(".sql"))
    .sort())
    db.exec(readFileSync(new URL(name, migrations), "utf8"));
  db.exec(
    "INSERT INTO spaces (id,name,icon,version,ref) VALUES ('w','Atlas','page',1,'ref'),('x','Other','page',1,'ref')",
  );
  const call = (action, params = {}, actor = {}) => {
    const {
      role = "commenter",
      uid = "a",
      pid = "page",
      wid = "w",
      rowId,
    } = actor;
    return discussion({
      a: "discussion" + action,
      b: { id: wid, pageId: pid, rowId, ...params },
      s: { id: wid, version: 1, accessVersion: 0 },
      uid,
      name: "Member " + uid,
      role,
      mentionable: [
        { id: "a", name: "Member a" },
        { id: "b", name: "Member b", email: "confidential@test.invalid" },
      ],
      page: {
        id: pid,
        db: {
          rows: [
            { id: "one" },
            { id: "two" },
            { id: "removed", deleted: true },
          ],
        },
      },
      id: () => crypto.randomUUID(),
      error: (message, status = 400) => {
        throw Object.assign(Error(message), { status });
      },
      one: (q, ...args) => db.prepare(q).get(...args),
      all: (q, ...args) => db.prepare(q).all(...args),
      run: (q, ...args) => ({ meta: db.prepare(q).run(...args) }),
    });
  };
  return { call, db };
}

test("Authenticated authors, valid mentions, viewer read only and permissions", async (t) => {
  const { call } = setup(t);
  const added = await call("Add", {
    body: "  @Member b\nPlease check  ",
    author: "Impostor",
    uid: "b",
    mentions: ["b", "b"],
  });
  const first = added.comments[0];
  assert.equal(first.author, "Member a");
  assert.equal(first.uid, "a");
  assert.equal(first.body, "@Member b\nPlease check");
  assert.deepEqual(first.mentions, ["b"]);
  assert.deepEqual(added.mentionable[1], { id: "b", name: "Member b" });
  const view = await call("List", {}, { role: "viewer" });
  assert.equal(view.canComment, false);
  assert.deepEqual(view.mentionable, []);
  assert.equal(view.comments.length, 1);
  for (const action of ["Add", "Edit", "Delete", "Resolve", "Reopen"])
    await assert.rejects(
      call(action, { body: "No", commentId: first.id }, { role: "viewer" }),
      { status: 403 },
    );
  await assert.rejects(call("List", {}, { role: "guest" }), { status: 403 });
  await assert.rejects(call("List", {}, { role: "none" }), { status: 403 });
  await assert.rejects(
    call("Add", { body: "@Private", mentions: ["private"] }),
    { status: 400 },
  );
  await assert.rejects(call("Add", { body: "Nothing", mentions: ["b"] }), {
    status: 400,
  });
  for (const body of [null, 8, "", "\n ", "x".repeat(8001), "x\0y"])
    await assert.rejects(call("Add", { body }), { status: 400 });
  const update = await call("Edit", { body: "Changed", commentId: first.id });
  assert.equal(update.comments[0].body, "Changed");
  assert.deepEqual(update.comments[0].mentions, []);
});

test("Threads and direct lookups stay within a workspace, page and row", async (t) => {
  const { call } = setup(t);
  const actor = { rowId: "one", role: "content" };
  const { commentId } = await call("Add", { body: "First" }, actor);
  const body = "Reply";
  for (const other of [
    {},
    { rowId: "two" },
    { rowId: "one", pid: "sibling" },
    { rowId: "one", wid: "x" },
  ]) {
    assert.equal((await call("List", {}, other)).comments.length, 0);
    for (const action of ["Add", "Edit", "Delete", "Resolve", "Reopen"])
      await assert.rejects(
        call(action, { body, parentId: commentId, commentId }, other),
        { status: 404 },
      );
  }
  await assert.rejects(call("List", { rowId: "unknown" }), { status: 404 });
  await assert.rejects(call("List", { rowId: "removed" }), { status: 404 });
  await assert.rejects(call("Add", { id: "x", body }), { status: 404 });
  await assert.rejects(call("Add", { pageId: "x", body }), { status: 404 });
  const reply = await call("Add", { body, parentId: commentId }, actor);
  assert.equal(reply.comments[1].parent, commentId);
  await assert.rejects(
    call("Add", { body, parentId: reply.commentId }, actor),
    { status: 404 },
  );
  await assert.rejects(call("Resolve", { commentId: reply.commentId }, actor), {
    status: 400,
  });
  assert.ok((await call("Resolve", { commentId }, actor)).comments[0].resolved);
  await assert.rejects(call("Add", { body, parentId: commentId }, actor), {
    status: 409,
  });
  assert.equal(
    (await call("Reopen", { commentId }, actor)).comments[0].resolved,
    0,
  );
  assert.equal(
    (await call("Add", { body, parentId: commentId }, actor)).comments.length,
    3,
  );
});

test("Authors can delete their own comments. Only admins may moderate others", async (t) => {
  const { call, db } = setup(t);
  const { commentId } = await call("Add", {
    body: "Hello @Member b",
    mentions: ["b"],
  });
  const reply = await call(
    "Add",
    { parentId: commentId, body: "Reply" },
    { uid: "b" },
  );
  for (const role of [
    "commenter",
    "content",
    "editor",
    "full",
    "admin",
    "owner",
  ]) {
    await assert.rejects(
      call("Edit", { commentId, body: "Spoof" }, { uid: "b", role }),
      { status: 403 },
    );
    if (!["admin", "owner"].includes(role))
      await assert.rejects(call("Delete", { commentId }, { uid: "b", role }), {
        status: 403,
      });
  }
  const removed = await call(
    "Delete",
    { commentId },
    { uid: "b", role: "admin" },
  );
  assert.ok(removed.comments[0].deleted);
  assert.equal(removed.comments[0].body, "");
  assert.equal(removed.comments[0].author, "");
  assert.equal(removed.comments[1].body, "Reply");
  assert.deepEqual(removed.comments[0].mentions, []);
  assert.equal(
    db.prepare("SELECT body FROM discussions WHERE id = ?").get(commentId).body,
    "",
  );
  await assert.rejects(call("Add", { body: "No", parentId: commentId }), {
    status: 404,
  });
  assert.equal(
    (await call("Delete", { commentId: reply.commentId }, { uid: "b" }))
      .comments.length,
    0,
  );
});

test("A permission change between authorization and SQL prevents further writes", async (t) => {
  const { call, db } = setup(t);
  const { commentId } = await call("Add", { body: "private" });
  db.exec("UPDATE spaces SET accessVersion = accessVersion + 1 WHERE id = 'w'");
  for (const action of ["Add", "Edit", "Delete", "Resolve", "Reopen"])
    await assert.rejects(call(action, { body: "No", commentId }), {
      status: 409,
    });
  await assert.rejects(call("List"), { status: 409 });
  assert.equal(
    db.prepare("SELECT body FROM discussions WHERE id = ?").get(commentId).body,
    "private",
  );
});
test("Anchored discussions preserve the original target through edits, and clear excerpts on deletion", async (t) => {
  const { call } = setup(t);
  const anchor = { kind: "cell", key: "due", quote: "Deadline" };
  const { commentId } = await call("Add", {
    body: "Check this",
    rowId: "one",
    anchor,
  });
  const reply = await call("Add", {
    rowId: "one",
    body: "Reply",
    parentId: commentId,
  });
  assert.deepEqual(reply.comments[0].anchor, anchor);
  assert.equal(reply.comments[1].anchor, undefined);
  const edited = await call("Edit", {
    rowId: "one",
    commentId,
    body: "Changed",
    anchor: { kind: "cell", key: "status", quote: "Status" },
  });
  assert.deepEqual(edited.comments[0].anchor, anchor);
  const other = await call("List", { rowId: "two" });
  assert.deepEqual(other.comments, []);
  assert.equal(
    (await call("Delete", { commentId, rowId: "one" })).comments[0].anchor,
    undefined,
  );
  for (const bad of [
    { kind: "cell", key: "secret", quote: "hidden" },
    { kind: "table", quote: "no id" },
    { kind: "text", quote: "x".repeat(241) },
    { kind: "invalid", quote: "" },
  ])
    await assert.rejects(
      call("Add", { body: "Review", rowId: "one", anchor: bad }),
    );
  for (const ctx of [
    { kind: "text", quote: "Specific excerpt" },
    { kind: "table", key: "stable-key", quote: "Term" },
  ]) {
    const added = await call("Add", { body: "Note", anchor: ctx });
    assert.deepEqual(added.comments.at(-1).anchor, ctx);
  }
});
