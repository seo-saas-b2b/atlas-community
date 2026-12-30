// Discussions are separate from page revisions. All targets, including replies,
// are scoped to one workspace, one page and one optional database row.
const actions = new Set([
  "discussionList",
  "discussionAdd",
  "discussionEdit",
  "discussionDelete",
  "discussionResolve",
  "discussionReopen",
]);
const writers = new Set([
  "commenter",
  "content",
  "editor",
  "full",
  "admin",
  "owner",
]);

export async function discussion({
  a,
  b,
  s,
  uid,
  name,
  page,
  role,
  mentionable = [],
  id,
  error,
  one,
  all,
  run,
}) {
  if (!actions.has(a)) error("Action inconnue", 404);
  const canComment = writers.has(role);
  const canModerate = role === "admin" || role === "owner";
  if (
    !uid ||
    (!canComment && role !== "viewer") ||
    (!canComment && a !== "discussionList")
  )
    error("Accès refusé", 403);
  if (!page?.id || page.deleted || page.id !== b.pageId || s.id !== b.id)
    error("Page introuvable", 404);
  const rid = b.rowId ?? "";
  if (
    typeof rid !== "string" ||
    (rid && !page.db?.rows?.some((row) => row.id === rid && !row.deleted))
  )
    error("Fiche introuvable", 404);

  const members = new Map(
    (canComment ? mentionable : [])
      .filter((m) => m.id && m.name)
      .map(({ id, name }) => [id, { id, name }]),
  );
  const target = [s.id, page.id, rid];
  const scope = "wid = ? AND pid = ? AND rid = ?";
  const now = Date.now();
  const current =
    "EXISTS (SELECT 1 FROM spaces WHERE id = ? AND version = ? AND accessVersion = ?)";
  const revision = [s.id, s.version, s.accessVersion];
  // Guard the write in the same SQL statement if membership, permissions or
  // page data changed while the edge request was loading the workspace.
  const write = async (sql, ...args) => {
    const result = await run(sql + " AND " + current, ...args, ...revision);
    if (!result.meta.changes)
      error("La discussion a changé. Actualisez-la.", 409);
  };
  const lookup = async (key) => {
    if (!key || typeof key !== "string") error("Commentaire invalide");
    const post = await one(
      "SELECT uid, parent, resolved, deleted FROM discussions WHERE " +
        scope +
        " AND id = ?",
      ...target,
      key,
    );
    if (!post) error("Commentaire introuvable", 404);
    return post;
  };
  let commentId = b.commentId;
  let body, mentions;
  if (a === "discussionAdd" || a === "discussionEdit") {
    if (
      typeof b.body !== "string" ||
      !(body = b.body.trim()) ||
      body.length > 8000 ||
      body.includes("\0")
    )
      error("Commentaire invalide");
    const people = b.mentions ?? [];
    if (
      !Array.isArray(people) ||
      people.length > 50 ||
      people.some(
        (key) =>
          !members.has(key) || !body.includes("@" + members.get(key).name),
      )
    )
      error("Mention invalide");
    mentions = JSON.stringify([...new Set(people)]);
  }

  if (a === "discussionAdd") {
    let anchor = null;
    if (b.anchor != null) {
      const { kind, key, quote } = b.anchor;
      if (
        b.parentId ||
        !["cell", "text", "table"].includes(kind) ||
        typeof quote !== "string" ||
        quote.length > 240 ||
        quote.includes("\0") ||
        (kind === "text"
          ? !quote.trim()
          : typeof key !== "string" ||
            !key ||
            key.length > 280 ||
            key.includes("\0"))
      )
        error("Commentaire invalide");
      if (
        kind === "cell" &&
        (!rid ||
          !(
            ["title", "priority", "status", "assignee", "due"].includes(key) ||
            page.db?.properties?.some((f) => f.id === key)
          ))
      )
        error("Propriété introuvable", 404);
      anchor = JSON.stringify({
        kind,
        quote,
        ...(kind === "text" ? {} : { key }),
      });
    }
    commentId = id();
    const parent = b.parentId ?? "";
    if (typeof parent !== "string") error("Commentaire invalide");
    if (parent) {
      const root = await lookup(parent);
      if (root.deleted || root.parent) error("Commentaire introuvable", 404);
      if (root.resolved) error("Cette discussion est résolue.", 409);
    }
    await write(
      `INSERT INTO discussions
        (id, wid, pid, rid, parent, uid, author, body, mentions, created, updated, anchor)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?
        WHERE (? = '' OR EXISTS (SELECT 1 FROM discussions WHERE ${scope}
          AND id = ? AND parent = '' AND deleted = 0 AND resolved = 0))`,
      commentId,
      ...target,
      parent,
      uid,
      name || "Membre",
      body,
      mentions,
      now,
      now,
      anchor,
      parent,
      ...target,
      parent,
    );
  } else if (a !== "discussionList") {
    const post = await lookup(commentId);
    const where = " WHERE " + scope + " AND id = ?";
    if (a === "discussionEdit" || a === "discussionDelete") {
      const remove = a === "discussionDelete";
      if (post.deleted) error("Commentaire introuvable", 404);
      if (uid !== post.uid && !(remove && canModerate))
        error("Accès refusé", 403);
      await write(
        remove
          ? "UPDATE discussions SET body = '', mentions = '[]', anchor = NULL, deleted = ?" +
              where +
              " AND deleted = 0"
          : "UPDATE discussions SET body = ?, mentions = ?, updated = ?" +
              where +
              " AND deleted = 0",
        ...(remove ? [now] : [body, mentions, now]),
        ...target,
        commentId,
      );
    } else {
      if (post.parent) error("Commentaire invalide");
      const resolve = a === "discussionResolve";
      await write(
        "UPDATE discussions SET resolved = ?" +
          where +
          " AND parent = '' AND resolved = ?",
        resolve ? now : 0,
        ...target,
        commentId,
        post.resolved,
      );
    }
  }

  // A workspace sentinel distinguishes a valid, empty discussion from a
  // request whose access snapshot changed. Never return stale member names.
  const snapshot = await all(
    `SELECT c.id, c.parent, c.uid, c.author, c.body, c.mentions, c.anchor, c.created, c.updated, c.resolved, c.deleted
      FROM spaces s LEFT JOIN discussions c
        ON c.wid = s.id AND c.pid = ? AND c.rid = ? AND (c.deleted = 0 OR c.parent = '')
      WHERE s.id = ? AND s.version = ? AND s.accessVersion = ?
      ORDER BY c.created, c.rowid`,
    page.id,
    rid,
    ...revision,
  );
  if (!snapshot.length) {
    // Successful inserts must not look like failures if a page save raced
    // this read. Ask the client to reload instead of retrying the mutation.
    if (a !== "discussionList") return { commentId, reload: true };
    error("La discussion a changé. Actualisez-la.", 409);
  }
  const posts = snapshot.filter((post) => post.id !== null);
  // Tombstones preserve the other participants' replies, without returning
  // a deleted message, attribution or mentions. Hide empty threads entirely.
  const parents = new Set(posts.map((p) => p.parent).filter(Boolean));
  const comments = posts
    .filter((post) => !post.deleted || parents.has(post.id))
    .map(({ anchor, ...post }) => ({
      ...post,
      ...(!post.deleted && anchor ? { anchor: JSON.parse(anchor) } : {}),
      ...(post.deleted ? { uid: "", author: "", body: "" } : {}),
      mentions: post.deleted ? [] : JSON.parse(post.mentions),
    }));
  return {
    comments,
    mentionable: [...members.values()],
    canComment,
    canModerate,
    ...(a === "discussionList" ? {} : { commentId }),
  };
}
