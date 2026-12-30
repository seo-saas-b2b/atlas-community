export function brandAsset(request, path, files) {
  if (!["GET", "HEAD"].includes(request.method) || !Object.hasOwn(files, path))
    return null;
  const [type, data] = files[path];
  const bytes = Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
  return new Response(request.method === "HEAD" ? null : bytes, {
    headers: {
      "Content-Type": type,
      "Content-Length": String(bytes.length),
      "Cache-Control": "public,max-age=3600",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Referrer-Policy": "no-referrer",
    },
  });
}
