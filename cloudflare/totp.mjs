// RFC 6238, using the interoperable 30-second, six-digit HMAC-SHA-1 profile.
// The seed never appears in URLs sent over the network or in plaintext in DB.
import { decodeBase64 } from "../worker/base64.mjs";

const utf8 = new TextEncoder();
const base32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
const bytes64 = (bytes) => btoa(String.fromCharCode(...bytes));

// 160-bit keys are an exact multiple of five bits. No Base32 padding.
function manualKey(seed) {
  let text = "",
    bits = 0,
    acc = 0;
  for (const byte of seed) {
    acc = (acc << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      text += base32[(acc >>> bits) & 31];
    }
  }
  return text;
}

// Derive a dedicated key. Stored provider credentials use the installation
// key directly and must never be accepted here as an authenticator secret.
async function sealingKey(installationKey, memberId) {
  if (
    typeof installationKey !== "string" ||
    !/^[A-Za-z0-9+/]{43}=$/.test(installationKey)
  )
    throw Error("Missing installation key");
  const key = await crypto.subtle.importKey(
    "raw",
    decodeBase64(installationKey),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: utf8.encode("atlas-community"),
      info: utf8.encode(
        memberId ? "atlas:member:totp:v1:" + memberId : "atlas:owner:totp:v1",
      ),
    },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function provisionTotp(installationKey, account, memberId = null) {
  const seed = crypto.getRandomValues(new Uint8Array(20));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv },
      await sealingKey(installationKey, memberId),
      seed,
    ),
  );
  const secret = manualKey(seed);
  return {
    encrypted: bytes64(new Uint8Array([...iv, ...encrypted])),
    secret,
    uri:
      "otpauth://totp/Atlas:" +
      encodeURIComponent(account) +
      "?secret=" +
      secret +
      "&issuer=Atlas&algorithm=SHA1&digits=6&period=30",
  };
}

async function token(key, step) {
  const counter = new ArrayBuffer(8);
  new DataView(counter).setBigUint64(0, BigInt(step), false);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, counter));
  const index = mac[mac.length - 1] & 15;
  const truncated =
    new DataView(mac.buffer).getUint32(index, false) & 0x7fffffff;
  return String(truncated % 1000000).padStart(6, "0");
}

// Return a counter, never a reusable boolean. The caller atomically checks
// that the counter is newer than the last successful authentication.
export async function matchedStep(seed, otp, now) {
  if (typeof otp !== "string" || !/^[0-9]{6}$/.test(otp)) return null;
  const step = Math.floor(now / 30000);
  const key = await crypto.subtle.importKey(
    "raw",
    seed,
    { name: "HMAC", hash: "SHA-1" },
    false,
    ["sign"],
  );
  let found = null;
  for (let i = Math.max(0, step - 1); i <= step + 1; i++) {
    const expected = await token(key, i);
    let mismatch = 0;
    for (let d = 0; d < 6; d++)
      mismatch |= otp.charCodeAt(d) ^ expected.charCodeAt(d);
    if (mismatch === 0) found = i;
  }
  return found;
}

export async function verifyTotp(
  installationKey,
  encrypted,
  otp,
  now,
  memberId = null,
) {
  const sealed = decodeBase64(encrypted);
  if (sealed.length !== 48) throw Error("Invalid authenticator data");
  const seed = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: sealed.slice(0, 12) },
    await sealingKey(installationKey, memberId),
    sealed.slice(12),
  );
  return matchedStep(seed, otp, now);
}
