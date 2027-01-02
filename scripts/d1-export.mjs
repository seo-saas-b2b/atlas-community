// Explicit operator-initiated D1 export and authenticated encryption.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { constants, createReadStream, createWriteStream } from "node:fs";
import {
  appendFile,
  chmod,
  link,
  lstat,
  mkdtemp,
  open,
  readFile,
  realpath,
  rm,
  stat,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { pipeline } from "node:stream/promises";
import { Writable } from "node:stream";
import { spawn } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const magic = Buffer.from("ATLD1E01");
const headerSize = 20,
  tagSize = 16;
const wrangler = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../node_modules/wrangler/bin/wrangler.js",
);
function fail(message) {
  throw new Error(message);
}
async function privateDir(path) {
  const dir = resolve(path),
    info = await lstat(dir);
  if (
    !info.isDirectory() ||
    (await realpath(dir)) !== dir ||
    (process.getuid && (info.uid !== process.getuid() || info.mode & 0o077))
  )
    fail(
      "Output directory must be an owned private directory without symlinks (0700).",
    );
  return dir;
}
async function keyFile(path) {
  const info = await lstat(path);
  if (
    !info.isFile() ||
    info.nlink !== 1 ||
    (process.getuid && (info.uid !== process.getuid() || info.mode & 0o077))
  )
    fail("Key must be an owned private regular file (0600).");
  const handle = await open(
    path,
    constants.O_RDONLY | (constants.O_NOFOLLOW || 0),
  );
  try {
    const actual = await handle.stat();
    if (
      actual.dev !== info.dev ||
      actual.ino !== info.ino ||
      actual.size !== 32
    )
      fail("Key must contain exactly 32 random bytes.");
    return await handle.readFile();
  } finally {
    await handle.close();
  }
}
async function decrypt(input, key, output) {
  const file = await open(input, "r");
  try {
    const size = (await file.stat()).size;
    if (size < headerSize + tagSize) fail("Invalid encrypted export.");
    const header = Buffer.alloc(headerSize),
      tag = Buffer.alloc(tagSize);
    if (
      (await file.read(header, 0, header.length, 0)).bytesRead !==
        header.length ||
      (await file.read(tag, 0, tag.length, size - tagSize)).bytesRead !==
        tag.length ||
      !header.subarray(0, 8).equals(magic)
    )
      fail("Invalid encrypted export.");
    const decipher = createDecipheriv("aes-256-gcm", key, header.subarray(8));
    decipher.setAAD(header);
    decipher.setAuthTag(tag);
    const sink = output
      ? createWriteStream(output, { flags: "wx", mode: 0o600 })
      : new Writable({
          write(_chunk, _encoding, done) {
            done();
          },
        });
    await pipeline(
      file.createReadStream({
        start: headerSize,
        end: size - tagSize - 1,
        autoClose: false,
      }),
      decipher,
      sink,
    );
  } finally {
    await file.close();
  }
}
async function requireAbsent(output) {
  try {
    await lstat(output);
  } catch (error) {
    if (error.code === "ENOENT") return;
    throw error;
  }
  const error = new Error("Output already exists.");
  error.code = "EEXIST";
  throw error;
}
async function publish(temp, output) {
  // Hard link is atomic and fails if the destination already exists.
  await link(temp, output);
}
async function encrypt(input, key, encrypted) {
  const header = Buffer.concat([magic, randomBytes(12)]);
  const cipher = createCipheriv("aes-256-gcm", key, header.subarray(8));
  cipher.setAAD(header);
  const handle = await open(encrypted, "wx", 0o600);
  try {
    await handle.writeFile(header);
  } finally {
    await handle.close();
  }
  await pipeline(
    createReadStream(input),
    cipher,
    createWriteStream(encrypted, { flags: "a", mode: 0o600 }),
  );
  await appendFile(encrypted, cipher.getAuthTag());
  await decrypt(encrypted, key);
}
function runWrangler({ config, database, output }) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(
      process.execPath,
      [
        wrangler,
        "d1",
        "export",
        database,
        "--remote",
        "--config",
        config,
        "--output",
        output,
      ],
      {
        stdio: "ignore",
        env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
      },
    );
    child.on("error", () =>
      reject(new Error("Wrangler could not be started.")),
    );
    child.on("close", (code) =>
      code === 0
        ? resolveRun()
        : reject(
            new Error(
              "Wrangler export failed; check the configuration and provider logs.",
            ),
          ),
    );
  });
}
export async function exportEncrypted({
  config,
  database,
  keyPath,
  output,
  exporter = runWrangler,
}) {
  if (
    typeof database !== "string" ||
    !/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(database)
  )
    fail("Invalid database name.");
  config = resolve(config);
  output = resolve(output);
  if (!(await stat(config)).isFile()) fail("Wrangler config must be a file.");
  const dir = await privateDir(dirname(output));
  await requireAbsent(output);
  const key = await keyFile(resolve(keyPath));
  const plainDir = await mkdtemp(join(tmpdir(), "atlas-d1-export-"));
  let encryptedDir;
  try {
    await chmod(plainDir, 0o700);
    encryptedDir = await mkdtemp(join(dir, ".atlas-encrypted-"));
    const plain = join(plainDir, "export.sql"),
      encrypted = join(encryptedDir, "export.enc");
    await exporter({ config, database, output: plain });
    const info = await lstat(plain);
    if (
      !info.isFile() ||
      info.nlink !== 1 ||
      info.size === 0 ||
      (process.getuid && (info.uid !== process.getuid() || info.mode & 0o077))
    )
      fail("Export was not a nonempty private regular file.");
    await encrypt(plain, key, encrypted);
    await publish(encrypted, output);
  } finally {
    key.fill(0);
    await rm(plainDir, { recursive: true, force: true });
    if (encryptedDir) await rm(encryptedDir, { recursive: true, force: true });
  }
}
export async function restoreEncrypted({ input, keyPath, output }) {
  output = resolve(output);
  const dir = await privateDir(dirname(output));
  await requireAbsent(output);
  const key = await keyFile(resolve(keyPath));
  let temp;
  try {
    temp = await mkdtemp(join(dir, ".atlas-restore-"));
    const plain = join(temp, "restore.sql");
    await decrypt(resolve(input), key, plain);
    await publish(plain, output);
  } finally {
    key.fill(0);
    if (temp) await rm(temp, { recursive: true, force: true });
  }
}
async function main(args) {
  const [action, ...items] = args;
  const allowed =
    action === "export"
      ? ["config", "database", "key", "output"]
      : action === "restore"
        ? ["input", "key", "output"]
        : [];
  if (!allowed.length || items.length !== allowed.length * 2)
    fail(
      "Usage: d1-export.mjs export --config FILE --database NAME --key FILE --output FILE | restore --input FILE --key FILE --output FILE",
    );
  const values = {};
  for (let i = 0; i < items.length; i += 2) {
    const name = items[i].startsWith("--") ? items[i].slice(2) : "";
    if (
      !allowed.includes(name) ||
      values[name] ||
      !items[i + 1] ||
      items[i + 1].startsWith("--")
    )
      fail("Invalid arguments.");
    values[name] = items[i + 1];
  }
  if (allowed.some((name) => !values[name])) fail("Missing argument.");
  if (action === "export")
    await exportEncrypted({
      config: values.config,
      database: values.database,
      keyPath: values.key,
      output: values.output,
    });
  else
    await restoreEncrypted({
      input: values.input,
      keyPath: values.key,
      output: values.output,
    });
  console.log(
    action === "export"
      ? "Encrypted export verified and saved."
      : "Export authenticated and restored to a private file.",
  );
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  process.umask(0o077);
  main(process.argv.slice(2)).catch((error) => {
    console.error(
      "D1 export: " +
        (error.code === "EEXIST"
          ? "Output already exists."
          : error.code
            ? "File operation failed. Check private paths and permissions."
            : error.message),
    );
    process.exitCode = 1;
  });
}
