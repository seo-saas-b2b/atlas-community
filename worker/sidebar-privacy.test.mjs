import { test } from "node:test";
import assert from "node:assert/strict";
import { grantsView } from "./collaboration.mjs";

const ids = ["open", "mine", "shared", "other", "trash"];
const owner = { id: "me", role: "owner" },
  visitor = { id: "visitor", role: "guest" };
const restricted = (...users) => ({
  mode: "restricted",
  grants: users.map((id) => ({ type: "user", id, role: "viewer" })),
});
const acl = JSON.stringify({
  pages: {
    mine: restricted("me"),
    shared: restricted("me", "visitor"),
    other: restricted("visitor"),
    trash: restricted("me"),
  },
});
const pages = ids.map((id) => ({ id, title: "Test", deleted: id === "trash" }));
const load = (user) =>
  grantsView(
    {
      uid: user.id,
      s: { id: "example", role: user.role, acl },
      all: async (sql) =>
        sql.includes("FROM members") ? [owner, visitor] : [],
    },
    { pages: structuredClone(pages) },
  );
test("The library lists visible pages with active grants separately, never leaks unknown page IDs", async () => {
  const x = await load(owner);
  assert.deepEqual(x.privatePageIds, ["mine"]);
  assert.deepEqual(x.sharedPageIds, ["shared", "other"]);
  const y = await load(visitor);
  assert.deepEqual(y.privatePageIds, []);
  assert.deepEqual(y.sharedPageIds, ["shared", "other"]);
  assert.deepEqual(
    y.data.pages.map((p) => p.id),
    ["shared", "other"],
  );
  assert.ok(!JSON.stringify(y).includes('"mine"'));
});
