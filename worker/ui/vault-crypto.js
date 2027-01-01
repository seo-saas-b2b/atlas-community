// Browser only. No account password, installation key, network or browser
// storage. Only the authenticated ciphertext envelope crosses the API.
(() => {
  "use strict";
  const utf8 = new TextEncoder(),
    text = new TextDecoder("utf-8", { fatal: true });
  const limit = 1024 * 1024;
  const random = (n) => crypto.getRandomValues(new Uint8Array(n));
  function encode(bytes) {
    let out = "";
    for (let i = 0; i < bytes.length; i += 16384)
      out += String.fromCharCode(...bytes.subarray(i, i + 16384));
    return btoa(out);
  }
  function decode(value, length) {
    if (typeof value !== "string" || value.length > 1398124)
      throw Error("format");
    const bin = atob(value);
    if ((length !== undefined && bin.length !== length) || btoa(bin) !== value)
      throw Error("format");
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  const salt = () => encode(random(16));
  const size = (notes) => utf8.encode(JSON.stringify(notes)).length;
  function check(notes) {
    if (!Array.isArray(notes) || notes.length > 500 || size(notes) > limit)
      throw Error("size");
    for (const n of notes) {
      if (
        !n ||
        Object.keys(n).sort().join() !== "body,files,title" ||
        typeof n.body !== "string" ||
        typeof n.title !== "string" ||
        n.title.length > 200 ||
        !Array.isArray(n.files) ||
        n.files.length > 32
      )
        throw Error("format");
      for (const f of n.files) {
        if (
          !f ||
          Object.keys(f).sort().join() !== "data,name" ||
          typeof f.name !== "string" ||
          f.name.length > 240 ||
          typeof f.data !== "string" ||
          !f.data.length ||
          f.data.length > 1048576 ||
          !/^[A-Za-z0-9+/]+={0,2}$/.test(f.data) ||
          f.data.length % 4 !== 0
        )
          throw Error("format");
      }
    }
    return notes;
  }
  async function derive(phrase, value) {
    const raw = utf8.encode(phrase.normalize("NFC"));
    try {
      const material = await crypto.subtle.importKey(
        "raw",
        raw,
        "PBKDF2",
        false,
        ["deriveKey"],
      );
      return await crypto.subtle.deriveKey(
        {
          name: "PBKDF2",
          hash: "SHA-256",
          iterations: 600000,
          salt: decode(value, 16),
        },
        material,
        { name: "AES-GCM", length: 256 },
        false,
        ["encrypt", "decrypt"],
      );
    } finally {
      raw.fill(0);
    }
  }
  const params = (iv, context) => ({
    name: "AES-GCM",
    iv,
    additionalData: utf8.encode(JSON.stringify(context)),
    tagLength: 128,
  });
  async function seal(notes, key, context) {
    const bytes = utf8.encode(JSON.stringify(check(notes)));
    const iv = random(12);
    try {
      const result = await crypto.subtle.encrypt(
        params(iv, context),
        key,
        bytes,
      );
      return { iv: encode(iv), payload: encode(new Uint8Array(result)) };
    } finally {
      bytes.fill(0);
    }
  }
  async function read(record, key, context) {
    const clear = new Uint8Array(
      await crypto.subtle.decrypt(
        params(decode(record.iv, 12), context),
        key,
        decode(record.payload),
      ),
    );
    try {
      return check(JSON.parse(text.decode(clear)));
    } finally {
      clear.fill(0);
    }
  }
  function aad(uid, revision, salt) {
    if (!uid || !Number.isSafeInteger(revision) || revision < 1)
      throw Error("format");
    return ["atlas.private.v1", uid, revision, salt];
  }
  async function encrypt(notes, key, uid, revision, salt) {
    return {
      revision,
      salt,
      ...(await seal(notes, key, aad(uid, revision, salt))),
    };
  }
  async function decrypt(record, key, uid) {
    return read(record, key, aad(uid, record.revision, record.salt));
  }
  // An exported note has a fresh random key. The vault key and account
  // identity never accompany it. The recipient imports a separate copy.
  const format = "atlas.note.v1";
  async function transferKey(bytes) {
    try {
      return await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, [
        "encrypt",
        "decrypt",
      ]);
    } finally {
      bytes.fill(0);
    }
  }
  async function pack(note) {
    const raw = random(32);
    const code = encode(raw)
      .replaceAll("+", "-")
      .replaceAll("/", "_")
      .replace(/=$/, "");
    const key = await transferKey(raw);
    const packet = JSON.stringify({
      format,
      ...(await seal([note], key, [format])),
    });
    return { code, packet };
  }
  async function unpack(packet, code) {
    if (
      typeof packet !== "string" ||
      packet.length > 1400000 ||
      !/^[A-Za-z0-9_-]{43}$/.test(code)
    )
      throw Error("format");
    const record = JSON.parse(packet);
    if (
      record?.format !== format ||
      Object.keys(record).sort().join() !== "format,iv,payload"
    )
      throw Error("format");
    const key = await transferKey(
      decode(code.replaceAll("-", "+").replaceAll("_", "/") + "=", 32),
    );
    const notes = await read(record, key, [format]);
    if (notes.length !== 1) throw Error("format");
    return notes[0];
  }
  window.AtlasVaultCrypto = Object.freeze({
    derive,
    salt,
    size,
    limit,
    check,
    encrypt,
    decrypt,
    encode,
    decode,
    pack,
    unpack,
  });
})();
