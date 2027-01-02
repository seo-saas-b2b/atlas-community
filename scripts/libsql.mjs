// Small D1 interface over libSQL. One client batch is one write transaction.
// Do not emulate batch using a loop of independently committed statements.
export function libsqlDatabase(client) {
  function output(rs) {
    return {
      results: rs.rows.map((row) =>
        Object.fromEntries(rs.columns.map((k) => [k, row[k]])),
      ),
      success: true,
      meta: { changes: rs.rowsAffected },
    };
  }
  function prepare(sql, args = []) {
    const statement = { sql, args };
    const run = async () => output(await client.execute(statement));
    return {
      statement,
      bind: (...values) => prepare(sql, values),
      run,
      all: run,
      async first(column) {
        const row = (await run()).results[0];
        return column === undefined ? (row ?? null) : (row?.[column] ?? null);
      },
    };
  }
  return {
    prepare,
    async batch(commands) {
      if (!commands.length) return [];
      return (
        await client.batch(
          commands.map((c) => c.statement),
          "write",
        )
      ).map(output);
    },
  };
}

export function endpoint(request, env) {
  const u = new URL(request.url);
  if (
    u.protocol !== "https:" ||
    u.origin !== env.ATLAS_ORIGIN ||
    (request.headers.has("host") && request.headers.get("host") !== u.host)
  )
    return null;
  if (u.pathname === "/api/entry" && u.searchParams.has("atlas_route")) {
    const paths = u.searchParams.getAll("atlas_route");
    if (
      paths.length !== 1 ||
      !/^[a-zA-Z0-9._/-]*$/.test(paths[0]) ||
      paths[0].includes("..") ||
      paths[0].includes("//") ||
      paths[0].startsWith("/")
    )
      return null;
    u.pathname = "/" + paths[0];
  }
  u.searchParams.delete("atlas_route");
  const headers = new Headers(request.headers);
  // Never trust a Cloudflare-specific identity header on another runtime.
  headers.delete("cf-connecting-ip");
  return new Request(u, {
    method: request.method,
    headers,
    body: request.body,
    duplex: "half",
  });
}
export async function forward(worker, req, env, db) {
  const request = endpoint(req, env);
  if (!request)
    return new Response("Not found", {
      status: 404,
      headers: { "cache-control": "private, no-store" },
    });
  if (Number(request.headers.get("content-length")) > 4000000)
    return Response.json(
      { error: "Use a file under 4 MB on this instance." },
      { status: 413 },
    );
  return worker.fetch(request, {
    DB: db,
    ATLAS_ORIGIN: env.ATLAS_ORIGIN,
    ATLAS_SESSION_IDLE_MINUTES: env.ATLAS_SESSION_IDLE_MINUTES,
    ATLAS_LOCAL_ONLY: env.ATLAS_LOCAL_ONLY,
    ATLAS_MCP_OAUTH: env.ATLAS_MCP_OAUTH,
    ATLAS_KEY: env.ATLAS_KEY,
    ATLAS_ACTIVATION_CODE: env.ATLAS_ACTIVATION_CODE,
    ATLAS_OWNER_NAME: env.ATLAS_OWNER_NAME,
    ATLAS_OWNER_EMAIL: env.ATLAS_OWNER_EMAIL,
    UNSPLASH_ACCESS_KEY: env.UNSPLASH_ACCESS_KEY,
    ATLAS_RUNTIME: "Vercel + libSQL",
  });
}
