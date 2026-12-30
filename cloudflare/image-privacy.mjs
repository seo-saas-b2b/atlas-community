// Only called after Atlas authenticates a browser session. This preference
// grants no access to the workspace and must not survive a change of login.
import { cookieHash, digest, secureOrigin } from "./auth.mjs";

const name = (url) =>
  url.protocol === "https:"
    ? "__Host-atlas-images"
    : "atlas-images-local-" + (url.port || "80");

async function binding(request) {
  const session = await cookieHash(request);
  return session && digest("atlas-image-consent-v1:" + session);
}

export async function imagesAllowed(request) {
  const url = new URL(request.url);
  if (!secureOrigin(url)) return false;
  const prefix = name(url) + "=";
  const values = (request.headers.get("cookie") || "")
    .split(";")
    .map((item) => item.trim())
    .filter((item) => item.startsWith(prefix));
  if (values.length !== 1) return false;
  const bound = await binding(request);
  return !!bound && values[0] === prefix + bound;
}

export async function imagePrivacy(request) {
  const url = new URL(request.url);
  const site = request.headers.get("sec-fetch-site");
  const choice = request.headers.get("x-atlas-remote-images");
  if (
    request.method !== "POST" ||
    !secureOrigin(url) ||
    request.headers.get("origin") !== url.origin ||
    (site && site !== "same-origin") ||
    !["allow", "block"].includes(choice)
  )
    return new Response(null, { status: 403 });
  const bound = await binding(request);
  if (!bound) return new Response(null, { status: 401 });
  const allow = choice === "allow";
  return new Response(null, {
    status: 204,
    headers: {
      "Cache-Control": "private, no-store",
      "Set-Cookie":
        name(url) +
        "=" +
        (allow ? bound : "") +
        "; Path=/; HttpOnly; SameSite=Strict" +
        (url.protocol === "https:" ? "; Secure" : "") +
        (allow ? "" : "; Max-Age=0"),
    },
  });
}
