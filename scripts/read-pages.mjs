// Read-only example using native fetch. No dependency or credential file required.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

export async function readPages(origin, token, transport = fetch) {
  const url = new URL(origin);
  if (
    url.origin !== origin ||
    (url.protocol !== "https:" && origin !== "http://127.0.0.1:8787")
  )
    throw Error(
      "Set ATLAS_URL to the exact HTTPS origin or the local demo origin.",
    );
  if (!token || /\s/.test(token))
    throw Error("Set ATLAS_TOKEN to the raw token without Bearer.");
  async function rpc(id, method, params) {
    const response = await transport(origin + "/v1/mcp", {
      method: "POST",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: {
        authorization: "Bearer " + token,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
    });
    if (!response.ok) throw Error("Atlas returned HTTP " + response.status);
    const message = await response.json();
    if (message.error || !message.result || message.result.isError)
      throw Error("Atlas rejected " + method);
    return message.result;
  }
  const tools = await rpc(1, "tools/list", {});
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
    const rows = await readPages(
      process.env.ATLAS_URL,
      process.env.ATLAS_TOKEN,
    );
    console.table(rows.map(({ id, title }) => ({ id, title })));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 1;
  }
}
