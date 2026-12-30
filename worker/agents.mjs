import "./ui/clean.js";
import { boundedText } from "./request-body.mjs";
import { catalog, applyView } from "./agent_views.mjs";
import "./ui/row-content.js";
import {
  fail,
  schema,
  writeField,
  validateRow,
  customValues,
  cellValue,
  readDatabase,
  newRow,
} from "./agent_fields.mjs";
import {
  tools,
  protocols,
  release,
  openAPI,
  validateArgs,
} from "./agent_contract.mjs";
const text = (v, max = 20000) => String(v ?? "").slice(0, max);
const clean = (v) => text(v).replace(/<[^>]*>/g, "");
// A page grant is not a storage credential. Exclude upload IDs, URLs,
// embedded file bodies, remote query strings and uploader information.
function attachmentSummaries(files) {
  const result = [];
  for (const file of files) {
    if (typeof file?.name !== "string" || file.deleted) continue;
    const name = file.name
      .split(/[?#]/, 1)[0]
      .split(/[\\/]/)
      .at(-1)
      .slice(0, 240);
    if (!name) continue;
    const item = { name };
    if (typeof file.type === "string") {
      const type = file.type.split(";", 1)[0].trim();
      if (/^[\w.+-]{1,64}\/[\w.+-]{1,128}$/.test(type)) item.type = type;
    }
    if (Number.isSafeInteger(file.size) && file.size >= 0) item.size = file.size;
    result.push(item);
  }
  return result;
}
const publicIcon = (value) =>
  typeof value === "string" && !/\/|^(?:data|blob):/i.test(value)
    ? value.slice(0, 32)
    : "";
const json = (v, status = 200) =>
  new Response(JSON.stringify(v), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
async function execute(ctx, name, args = {}) {
  const write = validateArgs(name, args);
  if (write && ctx.role !== "editor") fail("Modification non autorisée.", 403);
  const state = await ctx.load(write);
  if (write && args.ifVersion !== undefined && args.ifVersion !== state.version)
    fail("Conflit de versions. Relisez la page avant de réessayer.", 409);
  const pages = state.data.pages.filter((p) => !p.deleted);
  // Read operations, including direct card lookup and mention resolution,
  // all see the same visible rows. Preserve the full tree on editor saves.
  if (!write) {
    for (const [index, page] of pages.entries()) {
      if (!Array.isArray(page.db?.rows)) continue;
      pages[index] = { ...page, db: readDatabase(page.db) };
    }
  }
  pages.notionNames = state.data.notionNames || {};
  const cardText = (r) =>
    globalThis.rowContentText(globalThis.rowContentHTML(r, pages));
  const rowFields = (db, r) => ({
    id: r.id,
    title: cellValue(r.title, pages),
    status: cellValue(r.status, pages),
    priority: cellValue(r.priority, pages),
    assignee: cellValue(r.assignee, pages, true),
    due: cellValue(r.due, pages),
    ...customValues(db, r, pages),
  });
  // Search only projected values. Private discussions, hidden source text,
  // stale aliases and attachment metadata must not influence search results.
  const rowMatches = (p, r, q) => {
    const values = Object.values(rowFields(p.db, r));
    return (
      values.some((value) =>
        globalThis.cleanAtlasText(value, pages).toLowerCase().includes(q),
      ) || cardText(r).toLowerCase().includes(q)
    );
  };
  const bodyText = (p) => {
    if (p.sourceText != null && !p.atlasBlocks)
      return globalThis.rowContentText(
        globalThis.rowContentHTML({ ...p, notes: p.sourceText }, pages),
      );
    const raw = String(p.html || "");
    const html =
      p.source && !p.atlasBlocks ? globalThis.cleanAtlasHTML(raw, pages) : raw;
    return globalThis
      .cleanAtlasText(
        html
          .replace(/<input\b[^>]*type="checkbox"[^>]*>/gi, (tag) =>
            /\bchecked\b/i.test(tag) ? "[x] " : "[ ] ",
          )
          .replace(
            /<br\s*\/?>|<\/(?:p|tr|li|h[1-6]|pre|blockquote|div)>/gi,
            "\n",
          )
          .replace(/<\/(?:td|th)>/gi, "\t")
          .replace(/<\/?code>/gi, "\x60")
          .replace(/<[^>]*>/g, "")
          .replace(/\t+\n/g, "\n")
          .replace(/\n{3,}/g, "\n\n"),
        pages,
      )
      .trim();
  };
  const summary = (p) => ({
    id: p.id,
    title: text(p.title, 300),
    icon: publicIcon(p.icon),
    type: text(p.type, 40),
  });
  const page = () =>
    pages.find((p) => p.id === args.id) || fail("Page introuvable.", 404);
  const offset =
    Number.isSafeInteger(args.offset) && args.offset > 0 ? args.offset : 0;
  if (name === "list_pages")
    return pages.slice(offset, offset + (args.limit ?? 100)).map(summary);
  if (name === "search") {
    const q = text(args.query, 200).toLowerCase();
    return pages
      .filter(
        (p) =>
          text(p.title).toLowerCase().includes(q) ||
          bodyText(p).toLowerCase().includes(q) ||
          p.db?.rows?.some((r) => rowMatches(p, r, q)),
      )
      .slice(0, 50)
      .map(summary);
  }
  if (name === "get_schema") {
    const p = page();
    return { ...schema(p, state.version), ...catalog(p.db) };
  }
  if (name === "fetch" || name === "get_page") {
    if (!pages.some((item) => item.id === args.id)) {
      for (const parent of pages) {
        const row = parent.db?.rows?.find((x) => x.id === args.id);
        if (!row) continue;
        const body = cardText(row);
        return {
          id: row.id,
          parent: parent.id,
          version: state.version,
          properties: customValues(parent.db, row, pages),
          background:
            typeof row.background === "string" ? row.background : "default",
          title: text(row.title, 300),
          type: "row",
          status: cellValue(row.status, pages),
          assignee: globalThis.cleanAtlasText(
            cellValue(row.assignee, pages, true),
            pages,
          ),
          priority: cellValue(row.priority, pages),
          due: cellValue(row.due, pages),
          text: body.slice(offset, offset + 20000),
          nextOffset: offset + 20000 < body.length ? offset + 20000 : null,
        };
      }
    }
    const p = page(),
      body = bodyText(p);
    return {
      ...summary(p),
      version: state.version,
      text: body.slice(offset, offset + 20000),
      nextOffset: offset + 20000 < body.length ? offset + 20000 : null,
      ...(p.db
        ? {
            database: true,
            ...schema(p, state.version),
            ...catalog(p.db),
          }
        : {}),
    };
  }
  if (name === "list_rows") {
    const p = page();
    if (!Array.isArray(p.db?.rows))
      fail("Cette page ne contient pas de base de données.");
    const rows = p.db.rows;
    const result =
      args.viewId === undefined
        ? rows
        : applyView(p, schema(p, state.version), rows, args.viewId, pages);
    return result.slice(offset, offset + (args.limit ?? 100)).map((r) => {
      // Explicitly map writable cells. A large import can exceed 50 columns,
      // and the agent must receive numbers, booleans and arrays unchanged.
      const fields = {
        ...rowFields(p.db, r),
        ...(typeof r.emoji === "string" ? { emoji: publicIcon(r.emoji) } : {}),
        ...(typeof r.background === "string" ? { background: r.background } : {}),
      };
      if (args.compact) return fields;
      const body = cardText(r);
      return {
        ...fields,
        ...(Array.isArray(r.attachments)
          ? { attachments: attachmentSummaries(r.attachments) }
          : {}),
        notes: body.slice(0, 2000),
        ...(body.length > 2000 ? { nextOffset: 2000 } : {}),
      };
    });
  }
  if (!write) fail("Outil inconnu.", 404);
  if (args.text?.length > 20000) fail("Texte limité à 20 000 caractères.");
  if (name === "create_page") {
    if (!text(args.title).trim()) fail("Titre requis.");
    const p = {
      id: crypto.randomUUID(),
      title: clean(args.title).slice(0, 300),
      icon: "",
      type: "page",
      html: escapeHTML(clean(args.text)),
    };
    state.data.pages.push(p);
    return {
      page: summary(p),
      version: await ctx.save(state.version, state.data),
    };
  }
  const p = page();
  if (name === "create_property" || name === "update_property") {
    if (!Array.isArray(p.db?.rows))
      fail("Cette page ne contient pas de base de données.");
    if (p.db.structureLocked === true) fail("Structure verrouillée", 403);
    const field = writeField(p.db, args, name === "create_property");
    return {
      id: p.id,
      field,
      version: await ctx.save(state.version, state.data),
    };
  }
  if (name === "update_page") {
    if (args.text === undefined && args.title === undefined)
      fail("Indiquez le titre ou le texte à modifier.");
    if (args.title !== undefined) p.title = clean(args.title).slice(0, 300);
    if (args.text !== undefined) {
      p.html = escapeHTML(clean(args.text));
      p.atlasBlocks = true;
      delete p.sourceText;
    }
  } else {
    if (!p.db || !Array.isArray(p.db.rows))
      fail("Cette page ne contient pas de base de données.");
    const row = validateRow(p.db, args.row);
    if (name === "add_row") {
      const item = newRow(p.db, row);
      p.db.rows.push(item);
      return {
        id: p.id,
        rowId: item.id,
        version: await ctx.save(state.version, state.data),
      };
    } else {
      const index = p.db.rows.findIndex(
        (r) => r.id === args.rowId && !r.deleted && !r.atlasArchived,
      );
      if (index < 0) fail("Ligne introuvable.", 404);
      p.db.rows[index] = { ...p.db.rows[index], ...row, id: args.rowId };
      if ("notes" in row) {
        delete p.db.rows[index].notesHTML;
        p.db.rows[index].recordSupplement = true;
      }
    }
  }
  return { id: p.id, version: await ctx.save(state.version, state.data) };
}
const escapeHTML = (s) =>
  s
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;")
    .replaceAll("\n", "<br>");
export async function agents(request, ctx) {
  try {
    const url = new URL(request.url);
    if (url.pathname === "/openapi.json") return json(openAPI(url.origin));
    const rpc = url.pathname === "/mcp" || url.pathname === "/v1/mcp";
    if (request.method !== "POST")
      return json({ error: "Method not allowed." }, 405);
    const raw = await boundedText(request, ctx.migration ? 850000 : 100000);
    let body;
    try {
      body = JSON.parse(raw);
    } catch {
      if (rpc)
        return json(
          {
            jsonrpc: "2.0",
            id: null,
            error: { code: -32700, message: "Invalid JSON." },
          },
          400,
        );
      fail("Invalid JSON.");
    }
    if (rpc) {
      if (!body || body.jsonrpc !== "2.0" || typeof body.method !== "string")
        return json(
          {
            jsonrpc: "2.0",
            id: body?.id ?? null,
            error: { code: -32600, message: "Invalid request." },
          },
          400,
        );
      if (body.method.startsWith("notifications/"))
        return new Response(null, { status: 202 });
      let result;
      if (body.method === "server/discover")
        result = {
          supportedVersions: protocols,
          capabilities: { tools: {} },
        };
      else if (body.method === "initialize")
        result = {
          protocolVersion: protocols.includes(body.params?.protocolVersion)
            ? body.params.protocolVersion
            : protocols[0],
          capabilities: { tools: {} },
          serverInfo: { name: "atlas", version: release },
        };
      else if (body.method === "ping") result = {};
      else if (body.method === "tools/list")
        result = {
          tools:
            ctx.migration?.tools ??
            (ctx.role === "editor"
              ? tools
              : tools.filter((tool) => tool.annotations.readOnlyHint === true)),
        };
      else if (body.method === "tools/call") {
        try {
          const value = ctx.migration
            ? await ctx.migration.call(
                body.params?.name,
                body.params?.arguments ?? {},
              )
            : await execute(ctx, body.params?.name, body.params?.arguments);
          result = { content: [{ type: "text", text: JSON.stringify(value) }] };
        } catch (e) {
          result = {
            isError: true,
            content: [
              { type: "text", text: e.status ? e.message : "Internal error." },
            ],
          };
        }
      } else
        return json({
          jsonrpc: "2.0",
          id: body.id ?? null,
          error: { code: -32601, message: "Unknown method." },
        });
      return json({ jsonrpc: "2.0", id: body.id ?? null, result });
    }
    if (url.pathname.startsWith("/v1/"))
      return json(await execute(ctx, url.pathname.slice(4), body));
    return json({ error: "Resource not found." }, 404);
  } catch (e) {
    return json(
      { error: e.status ? e.message : "Internal error." },
      e.status || 500,
    );
  }
}
