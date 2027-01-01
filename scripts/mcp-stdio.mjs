// Standalone Node.js adapter for clients that launch an MCP subprocess.
// Only ATLAS_URL and ATLAS_TOKEN configure the upstream. Never take a URL,
// credential, custom headers or a shell command from an incoming message.
import { once } from "node:events";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const maxResponse = 4 * 1024 * 1024;
const protocolKey = "io.modelcontextprotocol/protocolVersion";
const isObject = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const error = (id, code, message) => ({
  jsonrpc: "2.0",
  id,
  error: { code, message },
});
const decode = new TextDecoder("utf-8", { fatal: true });

async function readReply(response, id) {
  // Bound decoded bytes too. A proxy may compress or omit Content-Length.
  const chunks = [];
  let size = 0;
  if (Number(response.headers.get("content-length")) > maxResponse) {
    response.body?.cancel().catch(() => {});
    throw Error("Reply too large.");
  }
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > maxResponse) throw Error("Reply too large.");
    chunks.push(chunk);
  }
  const msg = JSON.parse(decode.decode(Buffer.concat(chunks, size)));
  if (msg?.jsonrpc !== "2.0" || msg.id !== id || Object.hasOwn(msg, "method"))
    throw Error("Inconsistent response.");
  if (
    isObject(msg.error) &&
    !Object.hasOwn(msg, "result") &&
    Number.isInteger(msg.error.code) &&
    typeof msg.error.message === "string"
  )
    return { jsonrpc: "2.0", id, error: msg.error };
  if (
    response.status === 200 &&
    isObject(msg.result) &&
    !Object.hasOwn(msg, "error")
  )
    return { jsonrpc: "2.0", id, result: msg.result };
  throw Error("Invalid response.");
}

export function atlasTransport(origin, token, transport = fetch) {
  const url = URL.parse(origin);
  if (
    !url ||
    url.origin !== origin ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error(
      "Set ATLAS_URL to the exact HTTPS origin or a loopback HTTP origin.",
    );
  if (typeof token !== "string" || !/^[a-z0-9._~-]{24,256}$/i.test(token))
    throw Error("Set ATLAS_TOKEN to the raw token without Bearer.");
  let legacyVersion;
  const maxInput = token.startsWith("amt_") ? 850000 : 100000;
  async function send(request, cancelled) {
    const { id, method, params } = request;
    const version = params?._meta?.[protocolKey];
    const headers = {
      authorization: "Bearer " + token,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    };
    if (version !== undefined) {
      if (typeof version !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(version))
        return error(id, -32602, "Invalid protocol version.");
      headers["MCP-Protocol-Version"] = version;
      headers["Mcp-Method"] = method;
      if (method === "tools/call") {
        if (
          typeof params.name !== "string" ||
          !/^[A-Za-z0-9_.-]{1,128}$/.test(params.name)
        )
          return error(id, -32602, "Expected an Atlas tool name.");
        headers["Mcp-Name"] = params.name;
      }
    } else if (method !== "initialize" && legacyVersion)
      headers["MCP-Protocol-Version"] = legacyVersion;
    const timeout = AbortSignal.timeout(15000);
    const signal = cancelled ? AbortSignal.any([cancelled, timeout]) : timeout;
    try {
      const body = JSON.stringify(request);
      if (Buffer.byteLength(body) > maxInput)
        return error(id, -32600, "Request too large.");
      const response = await transport(origin + "/v1/mcp", {
        method: "POST",
        headers,
        body,
        signal,
        redirect: "error",
        credentials: "omit",
      });
      if (![200, 400, 404].includes(response.status)) {
        response.body?.cancel().catch(() => {});
        return error(id, -32603, "Atlas returned HTTP " + response.status);
      }
      const reply = await readReply(response, id);
      if (JSON.stringify(reply).includes(token))
        throw Error("Invalid response.");
      if (
        method === "initialize" &&
        /^2025-\d\d-\d\d$/.test(reply.result?.protocolVersion)
      )
        legacyVersion = reply.result.protocolVersion;
      return reply;
    } catch {
      return error(
        id,
        -32603,
        timeout.aborted
          ? "Atlas timed out. Check the current state before retrying a write."
          : "Atlas connection or response failed. Check the current state before retrying a write.",
      );
    }
  }
  return { maxInput, send };
}

// Read binary frames directly to enforce a per-line limit even on partial
// writes, a split Unicode character, or a peer that never sends a newline.
async function* lines(input, limit) {
  const buffer = Buffer.alloc(limit);
  let length = 0;
  for await (const chunk of input) {
    for (let start = 0; start < chunk.length; ) {
      const lf = chunk.indexOf(10, start);
      const end = lf === -1 ? chunk.length : lf;
      if (length + end - start <= limit)
        buffer.set(chunk.subarray(start, end), length);
      length = Math.min(limit + 1, length + end - start);
      if (lf === -1) break;
      if (length) yield length > limit ? null : buffer.subarray(0, length);
      length = 0;
      start = end + 1;
    }
  }
  // An incomplete final frame cannot trigger a write.
}

export async function runStdio(input, output, client) {
  const active = new Map();
  async function emit(message) {
    if (!output.write(JSON.stringify(message) + "\n"))
      await once(output, "drain");
  }
  for await (const line of lines(input, client.maxInput)) {
    if (line === null) {
      await emit(error(undefined, -32600, "Request too large."));
      continue;
    }
    let req;
    try {
      req = JSON.parse(decode.decode(line));
    } catch {
      await emit(error(undefined, -32700, "Invalid JSON."));
      continue;
    }
    if (
      req?.jsonrpc === "2.0" &&
      typeof req.method === "string" &&
      req.method.startsWith("notifications/") &&
      !Object.hasOwn(req, "id")
    ) {
      if (req.method === "notifications/cancelled")
        active.get(req.params?.requestId)?.controller.abort();
      continue;
    }
    const id = req?.id;
    if (
      req?.jsonrpc !== "2.0" ||
      typeof req.method !== "string" ||
      !(typeof id === "string" || Number.isSafeInteger(id)) ||
      Object.hasOwn(req, "result") ||
      Object.hasOwn(req, "error")
    ) {
      await emit(error(undefined, -32600, "Invalid MCP request."));
      continue;
    }
    if (
      ![
        "initialize",
        "server/discover",
        "ping",
        "tools/list",
        "tools/call",
      ].includes(req.method)
    ) {
      await emit(error(id, -32601, "Unknown method."));
      continue;
    }
    if (active.has(id) || active.size >= 8) {
      await emit(
        error(
          id,
          -32600,
          "Use distinct request IDs and no more than eight simultaneous requests.",
        ),
      );
      continue;
    }
    const controller = new AbortController();
    const done = client
      .send(req, controller.signal)
      .then((reply) => {
        if (!controller.signal.aborted) return emit(reply);
      })
      .finally(() => active.delete(id));
    active.set(id, { controller, done });
  }
  const timer = setTimeout(() => {
    for (const entry of active.values()) entry.controller.abort();
  }, 2000).unref();
  await Promise.all([...active.values()].map((entry) => entry.done));
  clearTimeout(timer);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  process.stdout.on("error", () => process.exit(1));
  try {
    if (process.argv.length !== 2) throw Error("Unexpected arguments.");
    const client = atlasTransport(
      process.env.ATLAS_URL,
      process.env.ATLAS_TOKEN,
    );
    await runStdio(process.stdin, process.stdout, client);
  } catch {
    console.error(
      "Atlas MCP stopped. Check ATLAS_URL, ATLAS_TOKEN and the client streams.",
    );
    process.exitCode = 1;
  }
}
