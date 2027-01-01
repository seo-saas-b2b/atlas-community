import { decodeBase64 } from "../worker/base64.mjs";

export function brandAsset(request, path, files) {
  if (!["GET", "HEAD"].includes(request.method) || !Object.hasOwn(files, path))
    return null;
  const [type, data] = files[path];
  // Bundled assets are padded, standard base64. A HEAD needs no bytes.
  const length =
    (data.length / 4) * 3 -
    (data.endsWith("==") ? 2 : data.endsWith("=") ? 1 : 0);
  return new Response(request.method === "HEAD" ? null : decodeBase64(data), {
    headers: {
      "Content-Type": type,
      "Content-Length": String(length),
      "Cache-Control": "public,max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
    },
  });
}
