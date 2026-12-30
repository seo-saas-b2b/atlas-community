import worker from "../dist/worker.mjs";
import { createClient } from "@libsql/client/http";
import { libsqlDatabase, forward } from "./libsql.mjs";

let db;
export default {
  async fetch(request) {
    try {
      const env = process.env;
      const url = env.TURSO_DATABASE_URL;
      if (
        !/^libsql:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io\/?$/.test(
          url || "",
        ) ||
        !env.TURSO_AUTH_TOKEN
      )
        throw Error("Missing database credentials");
      if (!db)
        db = libsqlDatabase(
          createClient({ url, authToken: env.TURSO_AUTH_TOKEN }),
        );
      return await forward(worker, request, env, db);
    } catch {
      return Response.json(
        { error: "Check installation settings." },
        { status: 503, headers: { "cache-control": "private, no-store" } },
      );
    }
  },
};
