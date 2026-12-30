// Merge JSON page snapshots only after the caller has verified the workspace
// and permission revision. The worker must still authorise the retried save.
(() => {
  "use strict";
  const own = (value, key) => Object.hasOwn(value, key);
  const object = (x) => !!x && typeof x === "object" && !Array.isArray(x);
  const copy = (x) =>
    typeof structuredClone === "function"
      ? structuredClone(x)
      : JSON.parse(JSON.stringify(x));
  const absent = Symbol("absent");
  const read = (o, k) => (own(o, k) ? o[k] : absent);
  function same(x, y) {
    if (x === y) return true;
    if (!x || !y || typeof x !== "object" || typeof y !== "object")
      return false;
    if (Array.isArray(x))
      return (
        Array.isArray(y) &&
        x.length === y.length &&
        x.every((v, i) => same(v, y[i]))
      );
    if (Array.isArray(y)) return false;
    const keys = Object.keys(x);
    return (
      keys.length === Object.keys(y).length &&
      keys.every((k) => own(y, k) && same(x[k], y[k]))
    );
  }
  function changed(b, x, keys) {
    return keys.some((k) => !same(read(b, k), read(x, k)));
  }
  // An equality shortcut applies equally to scalars, entire records and
  // indivisible arrays such as multi-select values and option catalogues.
  function combine(b, l, r, resolve) {
    if (same(b, l)) return r;
    if (same(b, r) || same(l, r)) return l;
    return resolve();
  }

  // Atlas serializes contiguous top-level blocks without persistent IDs.
  // Never run imported markup through a live DOM. Tokenize the balanced subset
  // emitted by the editor and keep exact source slices, including attributes.
  const blocks = new Set(
    "p div h1 h2 h3 ul ol hr blockquote pre table figure".split(" "),
  );
  const tags = new Set([
    ...blocks,
    ..."br li code mark strong b em i u s strike a span input img figcaption thead tbody tfoot caption tr th td".split(
      " ",
    ),
  ]);
  const single = new Set(["hr", "br", "input", "img"]);
  function splitBlocks(html) {
    if (typeof html !== "string" || !html || html.length > 2000000) return null;
    const token = /<(\/?)([a-z][a-z0-9]*)\b(?:[^<>"']|"[^"]*"|'[^']*')*>/y;
    const stack = [],
      out = [];
    let cursor = 0,
      start = 0;
    while (cursor < html.length) {
      const offset = html.indexOf("<", cursor);
      if (offset < 0 || (!stack.length && cursor !== offset)) return null;
      token.lastIndex = offset;
      const match = token.exec(html);
      if (!match || !tags.has(match[2])) return null;
      const [raw, close, name] = match;
      if (close) {
        if (stack.pop() !== name || raw !== "</" + name + ">") return null;
      } else {
        if (!stack.length && !blocks.has(name)) return null;
        if (!single.has(name)) {
          if (raw.endsWith("/>") || stack.length > 80) return null;
          stack.push(name);
        }
      }
      cursor = token.lastIndex;
      if (!stack.length) {
        out.push(html.slice(start, cursor));
        start = cursor;
      }
    }
    return stack.length ? null : out;
  }
  function mergeHTML(b, l, r) {
    const original = splitBlocks(b),
      mine = splitBlocks(l),
      theirs = splitBlocks(r);
    if (
      !original ||
      mine?.length !== original.length ||
      theirs?.length !== original.length
    )
      return null;
    const known = new Set(original);
    const out = [];
    for (let i = 0; i < original.length; i++) {
      const before = original[i];
      const next = combine(before, mine[i], theirs[i], () => null);
      // A block appearing in another position may have moved. Index-based
      // alignment cannot distinguish a move from a replacement there.
      if (next === null || (next !== before && known.has(next))) return null;
      out.push(next);
    }
    return out.join("");
  }

  const policies = [
    "acl",
    "roles",
    "role",
    "accessVersion",
    "grants",
    "permissions",
    "members",
    "teams",
  ];
  const locationKeys = ["parent", "sourceRow", "deleted", "type"];
  const schemaKeys = [
    "properties",
    "fieldOptions",
    "fieldAliases",
    "sourceFieldsVersion",
  ];
  const bodyKeys = ["html", "sourceText", "atlasBlocks", "notionMedia"];
  const noteKeys = ["notesHTML", "notes", "recordSupplement", "notionMedia"];
  function merge(base, local, remote) {
    const conflicts = [];
    const report = (context, field) => {
      if (conflicts.length < 25) conflicts.push({ ...context, field });
    };
    const stop = (context, field) => {
      report(context, field);
      throw conflicts;
    };
    const global = { pageId: "" };
    const rowIndex = new WeakMap();
    function index(items, where, isRow) {
      if (!Array.isArray(items)) stop(where, isRow ? "rows" : "pages");
      if (isRow && rowIndex.has(items)) return rowIndex.get(items);
      const map = new Map();
      for (const entry of items) {
        const id = entry?.id;
        if (
          !object(entry) ||
          typeof id !== "string" ||
          !id ||
          id === "prototype" ||
          own(Object.prototype, id)
        )
          stop(where, "id");
        const ctx = isRow ? { ...where, rowId: id } : { pageId: id };
        if (map.has(id)) stop(ctx, "id");
        if (!isRow && entry.db != null) {
          if (!object(entry.db)) stop(ctx, "db");
          index(entry.db.rows, ctx, true);
        }
        map.set(id, entry);
      }
      if (isRow) rowIndex.set(items, map);
      return map;
    }

    // Even an otherwise unchanged database can lose a card referenced by
    // another page's sourceRow. Check removals before any equality shortcut.
    function validateRows(prior, left, right, ctx) {
      if (!prior.db) return;
      if (!left.db || !right.db) stop(ctx, "db");
      const mine = rowIndex.get(left.db.rows);
      const theirs = rowIndex.get(right.db.rows);
      for (const row of prior.db.rows) {
        const a = mine.get(row.id),
          b = theirs.get(row.id);
        if (
          !a ||
          !b ||
          !same(a.deleted, row.deleted) ||
          !same(b.deleted, row.deleted)
        )
          stop({ ...ctx, rowId: row.id }, "deleted");
      }
    }

    // Only one side may move existing items. Concurrent independent additions
    // are woven into their original gaps, retaining both authors' ordering.
    function order(baseMap, left, right, where, isRow) {
      const b = [...baseMap.keys()],
        l = [...left.keys()],
        r = [...right.keys()];
      const key = isRow ? "rows.order" : "pages.order";
      for (const id of b) {
        if (!left.has(id) || !right.has(id))
          stop(isRow ? { ...where, rowId: id } : { pageId: id }, "deleted");
      }
      return combine(b, l, r, () => {
        if (
          !same(
            b,
            l.filter((id) => baseMap.has(id)),
          ) ||
          !same(
            b,
            r.filter((id) => baseMap.has(id)),
          )
        )
          stop(where, key);
        if (l.some((id) => !baseMap.has(id) && right.has(id))) stop(where, key);
        const ids = [];
        let x = 0,
          y = 0;
        for (const id of b) {
          while (r[y] !== id) ids.push(r[y++]);
          while (l[x] !== id) ids.push(l[x++]);
          ids.push(id);
          x++;
          y++;
        }
        return ids.concat(r.slice(y), l.slice(x));
      });
    }
    function fields(b, l, r, ctx, handlers = {}, skip = []) {
      const keys = new Set([
        ...Object.keys(r),
        ...Object.keys(l),
        ...Object.keys(b),
      ]);
      const entries = [];
      for (const key of keys) {
        if (skip.includes(key)) continue;
        const prior = read(b, key),
          mine = read(l, key),
          theirs = read(r, key);
        const value = combine(prior, mine, theirs, () => {
          if (own(handlers, key)) return handlers[key](prior, mine, theirs);
          report(ctx, key);
          return theirs;
        });
        if (value !== absent) entries.push([key, value]);
      }
      return Object.fromEntries(entries);
    }
    function mergeBody(b, l, r, ctx, row) {
      const keys = row ? noteKeys : bodyKeys,
        key = keys[0];
      if (!changed(b, l, keys) || !changed(b, r, keys) || !changed(l, r, keys))
        return null;
      if (
        !same(l.notionMedia, r.notionMedia) ||
        !same(l.recordSupplement, r.recordSupplement) ||
        !same(l.sourceText, r.sourceText) ||
        !same(l.atlasBlocks, r.atlasBlocks) ||
        l[key] === b[key] ||
        r[key] === b[key]
      )
        stop(ctx, key);
      const html = mergeHTML(b[key], l[key], r[key]);
      if (html === null) stop(ctx, key);
      const result = { [key]: html };
      if (row && [b, l, r].some((x) => own(x, "notes"))) {
        const plain = window.rowContentText;
        if (
          typeof plain !== "function" ||
          plain(l[key]) !== l.notes ||
          plain(r[key]) !== r.notes
        )
          stop(ctx, key);
        result.notes = plain(html);
      }
      return result;
    }
    function mergeRow(b, l, r, ctx, aliases) {
      if (b.deleted || l.deleted || r.deleted) stop(ctx, "deleted");
      for (const [key, alias] of Object.entries(aliases || {})) {
        const pair = [key, alias];
        if (changed(b, l, pair) && changed(b, r, pair) && !same(l[key], r[key]))
          stop(ctx, key);
      }
      const rich = mergeBody(b, l, r, ctx, true);
      return { ...fields(b, l, r, ctx, {}, Object.keys(rich || {})), ...rich };
    }
    function mergeDatabase(b, l, r, ctx) {
      if (!object(b) || !object(l) || !object(r)) stop(ctx, "db");
      if (changed(b, l, schemaKeys) || changed(b, r, schemaKeys))
        stop(ctx, "schema");
      // A saved view's active config and its stored snapshot must stay
      // consistent. Two independent row edits can still share any single
      // view change, but competing changes to view metadata are atomic.
      const options = new Set([
        ...Object.keys(b),
        ...Object.keys(l),
        ...Object.keys(r),
      ]);
      options.delete("rows");
      const keys = [...options];
      if (changed(b, l, keys) && changed(b, r, keys) && changed(l, r, keys))
        stop(ctx, "view");
      return fields(b, l, r, ctx, {
        rows: (prior, mine, theirs) =>
          collection(prior, mine, theirs, ctx, true, b.fieldAliases),
      });
    }
    function mergePage(b, l, r, ctx) {
      const rich = mergeBody(b, l, r, ctx, false);
      return {
        ...fields(
          b,
          l,
          r,
          ctx,
          {
            db: (prior, mine, theirs) =>
              mergeDatabase(prior, mine, theirs, ctx),
          },
          Object.keys(rich || {}),
        ),
        ...rich,
      };
    }
    function collection(b, l, r, where, isRow = false, aliases) {
      const before = index(b, where, isRow),
        mine = index(l, where, isRow),
        theirs = index(r, where, isRow);
      const ids = order(before, mine, theirs, where, isRow);
      return ids.map((id) => {
        const prior = before.get(id),
          left = mine.get(id),
          right = theirs.get(id);
        const ctx = isRow ? { ...where, rowId: id } : { pageId: id };
        if (!isRow) {
          for (const page of [left, right]) {
            if (page && changed(prior || {}, page, policies))
              stop(ctx, "permissions");
            if (prior && changed(prior, page, locationKeys))
              stop(ctx, "location");
          }
          if (prior) validateRows(prior, left, right, ctx);
        }
        return combine(prior, left, right, () => {
          if (!prior) stop(ctx, "id");
          return isRow
            ? mergeRow(prior, left, right, ctx, aliases)
            : mergePage(prior, left, right, ctx);
        });
      });
    }
    let pages;
    try {
      pages = collection(base, local, remote, global);
    } catch (error) {
      if (error !== conflicts) throw error;
    }
    return {
      pages: copy(
        conflicts.length ? (Array.isArray(remote) ? remote : []) : pages,
      ),
      conflicts,
    };
  }
  window.AtlasReconcile = Object.freeze({ merge });
})();
