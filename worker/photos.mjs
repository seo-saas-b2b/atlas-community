// Only accept queries and verified Unsplash identifiers, never a caller-selected host.
const base = "https://api.unsplash.com";
const photoId = /^[A-Za-z0-9_-]{5,64}$/;
function safe(url, hosts) {
  try {
    const u = new URL(url);
    if (
      u.protocol === "https:" &&
      hosts.includes(u.host) &&
      !u.username &&
      !u.password
    )
      return u.href;
  } catch {}
  return "";
}
const image = (url) => safe(url, ["images.unsplash.com", "plus.unsplash.com"]);
const client = (url) => safe(url, ["unsplash.com", "www.unsplash.com"]);
const dbReady = new WeakSet();
async function ensure(db) {
  if (dbReady.has(db)) return;
  await db
    .prepare(
      "CREATE TABLE IF NOT EXISTS atlas_photo_keys (uid TEXT PRIMARY KEY, credential TEXT NOT NULL)",
    )
    .run();
  dbReady.add(db);
}
export async function photos({ env, uid, b, crypt, error, transport = fetch }) {
  const db = env.DB;
  await ensure(db);
  const external = env.UNSPLASH_ACCESS_KEY;
  if (Object.hasOwn(b, "key")) {
    if (
      typeof b.key !== "string" ||
      (b.key && !/^[a-zA-Z0-9_-]{20,128}$/.test(b.key))
    )
      error("Clé Unsplash invalide", 400);
    if (b.key) {
      const encrypted = await crypt(env, b.key, true);
      await db
        .prepare(
          "INSERT INTO atlas_photo_keys (uid,credential) VALUES (?,?) ON CONFLICT(uid) DO UPDATE SET credential=excluded.credential",
        )
        .bind(uid, encrypted)
        .run();
    } else
      await db
        .prepare("DELETE FROM atlas_photo_keys WHERE uid=?")
        .bind(uid)
        .run();
    return { configured: Boolean(b.key || external), personal: !!b.key };
  }
  const record = await db
    .prepare("SELECT credential FROM atlas_photo_keys WHERE uid=?")
    .bind(uid)
    .first();
  if (b.status === true)
    return { configured: !!record || !!external, personal: !!record };
  if (!record && !external) return { configured: false };
  const accessKey = record
    ? new TextDecoder().decode(await crypt(env, record.credential))
    : external;
  const tracking = Object.hasOwn(b, "download");
  let url,
    page = 1;
  if (tracking) {
    if (typeof b.download !== "string" || !photoId.test(b.download))
      error("Paramètres invalides", 400);
    url = new URL("/photos/" + b.download + "/download", base);
    if (b.downloadLocation) {
      const source = safe(b.downloadLocation, ["api.unsplash.com"]);
      if (!source || new URL(source).pathname !== url.pathname)
        error("Paramètres invalides", 400);
      const ixid = new URL(source).searchParams.get("ixid");
      if (ixid && ixid.length < 600) url.searchParams.set("ixid", ixid);
    }
  } else {
    page = b.page ?? 1;
    if (
      typeof b.query !== "string" ||
      !b.query.trim() ||
      b.query.length > 140 ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 100
    )
      error("Paramètres invalides", 400);
    url = new URL("/search/photos", base);
    url.search = new URLSearchParams({
      query: b.query.trim(),
      page: String(page),
      per_page: "12",
      content_filter: "high",
    }).toString();
  }
  let response;
  try {
    response = await transport(url.href, {
      redirect: "error",
      headers: {
        Authorization: "Client-ID " + accessKey,
        "Accept-Version": "v1",
      },
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    error("Unsplash indisponible", 502);
  }
  if (!response.ok) {
    if (response.status === 401) error("Clé Unsplash invalide", 422);
    error(
      "Unsplash indisponible",
      response.status === 429 || response.status === 403 ? 429 : 502,
    );
  }
  if (tracking) {
    await response.body?.cancel();
    return { configured: true, ok: true };
  }
  const out = await response.json().catch(() => null);
  if (!Array.isArray(out?.results)) error("Unsplash indisponible", 502);
  const items = [];
  for (const item of out.results.slice(0, 12)) {
    if (!photoId.test(item?.id || "")) continue;
    const src = image(item.urls?.regular),
      thumb = image(item.urls?.small),
      profile = client(item.user?.links?.html),
      link = client(item.links?.html);
    if (!src || !thumb || !profile || !link || !item.user?.name) continue;
    items.push({
      id: item.id,
      src,
      thumb,
      profile,
      link,
      alt: String(item.alt_description || item.description || "").slice(0, 160),
      photographer: String(item.user.name).slice(0, 120),
      downloadLocation: safe(item.links?.download_location, [
        "api.unsplash.com",
      ]),
    });
  }
  return {
    configured: true,
    items,
    more: page < Math.min(100, Number(out.total_pages) || 0),
  };
}
