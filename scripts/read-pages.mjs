// Use --check to verify the transport and tool scope without opening any pages.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { atlasTransport } from "./mcp-stdio.mjs";

const protocol = "2026-07-28";
const prefix = "io.modelcontextprotocol/";

function client(origin, token, transport) {
  const { send } = atlasTransport(origin, token, transport);
  return async function rpc(id, method, params = {}) {
    const message = await send({
      jsonrpc: "2.0",
      id,
      method,
      params: {
        ...params,
        _meta: {
          [prefix + "protocolVersion"]: protocol,
          [prefix + "clientCapabilities"]: {},
          [prefix + "clientInfo"]: { name: "atlas-read-pages", version: "1" },
        },
      },
    });
    if (/^Atlas returned HTTP [0-9]{3}$/.test(message.error?.message))
      throw Error(message.error.message);
    if (
      message?.jsonrpc !== "2.0" ||
      message.id !== id ||
      message.error ||
      !message.result ||
      message.result.isError ||
      (message.result.resultType !== undefined &&
        message.result.resultType !== "complete")
    )
      throw Error("Atlas rejected " + method);
    return message.result;
  };
}

export async function checkConnection(origin, token, transport = fetch) {
  const rpc = client(origin, token, transport);
  const discovery = await rpc(1, "server/discover");
  const info = discovery._meta?.[prefix + "serverInfo"];
  if (
    info?.name !== "atlas" ||
    !/^\d+\.\d+\.\d+$/.test(info.version) ||
    !discovery.capabilities?.tools ||
    !discovery.supportedVersions?.includes(protocol)
  )
    throw Error("Atlas did not advertise the expected MCP version and tools.");
  const [ping, listing] = await Promise.all([
    rpc(2, "ping"),
    rpc(3, "tools/list"),
  ]);
  if (
    ![discovery, ping, listing].every(
      (r) =>
        r.resultType === "complete" &&
        r._meta?.[prefix + "serverInfo"]?.version === info.version,
    ) ||
    !Array.isArray(listing.tools) ||
    !listing.tools.length ||
    !listing.tools.every(
      (t) => typeof t?.annotations?.readOnlyHint === "boolean",
    )
  )
    throw Error("Atlas returned inconsistent MCP metadata.");
  const readTools = listing.tools.filter(
    (t) => t.annotations.readOnlyHint,
  ).length;
  return {
    version: info.version,
    protocol,
    readTools,
    writeTools: listing.tools.length - readTools,
  };
}

export async function readPages(origin, token, transport = fetch) {
  const rpc = client(origin, token, transport);
  const tools = await rpc(1, "tools/list");
  if (
    !tools.tools.some(
      (t) => t.name === "list_pages" && t.annotations.readOnlyHint,
    )
  )
    throw Error("Read operation unavailable");
  const result = await rpc(2, "tools/call", {
    name: "list_pages",
    arguments: { limit: 10, offset: 0 },
  });
  return JSON.parse(result.content[0].text);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  try {
    const { ATLAS_URL, ATLAS_TOKEN } = process.env;
    if (process.argv.length === 3 && process.argv[2] === "--check")
      console.log(await checkConnection(ATLAS_URL, ATLAS_TOKEN));
    else if (process.argv.length === 2) {
      const rows = await readPages(ATLAS_URL, ATLAS_TOKEN);
      console.table(rows.map(({ id, title }) => ({ id, title })));
    } else throw Error("Usage: node scripts/read-pages.mjs [--check]");
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
