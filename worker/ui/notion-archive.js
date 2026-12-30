// Read Notion Markdown + CSV exports in the browser. No filesystem writes,
// network requests, HTML execution or dependency on server-side ZIP tools.
(function (root) {
  "use strict";
  const limits = Object.freeze({
    archive: 50 * 1024 * 1024,
    extracted: 100 * 1024 * 1024,
    entry: 25000000,
    text: 11500000,
    entries: 3000,
    depth: 60,
  });
  const errors = {
    ZIP_INVALID: "Invalid or damaged ZIP file. Download a fresh copy.",
    ZIP_UNSUPPORTED:
      "Encrypted, split, ZIP64 or unsupported ZIP. Export a smaller unencrypted ZIP.",
    BAD_PATH: "Unsafe or invalid archive path.",
    TOO_LARGE: "This export exceeds an import limit. Export smaller sections.",
    DUPLICATE_PATH: "The export contains two files at the same path.",
    UNSUPPORTED:
      "Export as Markdown & CSV, then select the ZIP or extracted folder.",
    UTF8: "Expected UTF-8 filenames and text.",
    CSV: "Unable to parse the CSV data.",
    EMPTY: "The export has no readable pages or databases.",
    BROWSER:
      "This browser cannot read compressed archives. Try an up-to-date browser.",
  };
  function fail(code = "ZIP_INVALID") {
    throw Object.assign(new Error(errors[code]), { code });
  }
  function check(ok, code) {
    if (!ok) fail(code);
  }
  const encoder = new TextEncoder();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  function utf8(bytes) {
    try {
      return decoder.decode(bytes);
    } catch {
      fail("UTF8");
    }
  }
  const basename = (path) => path.slice(path.lastIndexOf("/") + 1);
  const dirname = (path) => path.slice(0, Math.max(0, path.lastIndexOf("/")));
  function safePath(path) {
    check(
      typeof path === "string" &&
        path.length &&
        path.length <= 2048 &&
        !/[\\\x00-\x1f\x7f]/.test(path) &&
        !/^[a-z]:/i.test(path),
      "BAD_PATH",
    );
    const parts = path.split("/");
    check(
      parts.every((p) => p && p !== "." && p !== ".."),
      "BAD_PATH",
    );
    check(parts.length <= limits.depth, "TOO_LARGE");
    return path.normalize("NFC");
  }
  const crcTable = Uint32Array.from({ length: 256 }, (_, i) => {
    for (let n = 0; n < 8; n++) i = (i >>> 1) ^ (i & 1 ? 0xedb88320 : 0);
    return i;
  });
  function checksum(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++)
      c = crcTable[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function inflate(data, size, signal) {
    // Limit the *actual* output, even when both headers lie about its size.
    let stream;
    try {
      stream = new DecompressionStream("deflate-raw");
    } catch {
      fail("BROWSER");
    }
    const reader = new Blob([data]).stream().pipeThrough(stream).getReader();
    const out = new Uint8Array(size);
    let used = 0;
    try {
      for (;;) {
        signal?.throwIfAborted();
        const { value, done } = await reader.read();
        if (done) break;
        check(used + value.byteLength <= size);
        out.set(value, used);
        used += value.byteLength;
      }
    } catch (e) {
      await reader.cancel().catch(() => {});
      signal?.throwIfAborted();
      fail();
    }
    check(used === size);
    return out;
  }

  // Read only ordinary single-disk archives. Never trust a central directory
  // without checking the corresponding local record, bounds and CRC.
  function directory(bytes, budget) {
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const u16 = (i) => view.getUint16(i, true),
      u32 = (i) => view.getUint32(i, true);
    let end = bytes.length - 22;
    const min = Math.max(0, end - 65535);
    while (
      end >= min &&
      (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== bytes.length)
    )
      end--;
    check(end >= min);
    const count = u16(end + 10),
      offset = u32(end + 16);
    check(
      u16(end + 4) === 0 &&
        u16(end + 6) === 0 &&
        u16(end + 8) === count &&
        count !== 65535 &&
        offset !== 0xffffffff,
      "ZIP_UNSUPPORTED",
    );
    check(offset + u32(end + 12) === end);
    check(count + budget.files <= limits.entries, "TOO_LARGE");
    const entries = [];
    let cursor = offset;
    for (let i = 0; i < count; i++) {
      check(cursor + 46 <= end && u32(cursor) === 0x02014b50);
      const flags = u16(cursor + 8),
        method = u16(cursor + 10),
        crc = u32(cursor + 16);
      const compressed = u32(cursor + 20),
        size = u32(cursor + 24);
      const nameLength = u16(cursor + 28),
        extLength = u16(cursor + 30);
      const local = u32(cursor + 42),
        mode = u32(cursor + 38) >>> 16;
      check(
        !(flags & ~0x080e) &&
          (method === 0 || method === 8) &&
          !u16(cursor + 34) &&
          compressed !== 0xffffffff &&
          size !== 0xffffffff &&
          local !== 0xffffffff,
        "ZIP_UNSUPPORTED",
      );
      check(
        ![0xa000, 0x6000, 0x2000, 0xc000, 0x1000].includes(mode & 0xf000),
        "BAD_PATH",
      );
      const next = cursor + 46 + nameLength + extLength + u16(cursor + 32);
      check(next <= end && local + 30 <= offset && u32(local) === 0x04034b50);
      check(
        u16(local + 6) === flags &&
          u16(local + 8) === method &&
          u16(local + 26) === nameLength,
      );
      const start = local + 30 + nameLength + u16(local + 28),
        stop = start + compressed;
      check(stop <= offset && (method === 8 || compressed === size));
      if (!(flags & 8))
        check(
          u32(local + 14) === crc &&
            u32(local + 18) === compressed &&
            u32(local + 22) === size,
        );
      const raw = bytes.subarray(cursor + 46, cursor + 46 + nameLength);
      check(raw.every((v, n) => v === bytes[local + 30 + n]));
      check(raw.length <= 8192, "BAD_PATH");
      const name = utf8(raw),
        folder = name.endsWith("/");
      const path = safePath(folder ? name.slice(0, -1) : name);
      check(!folder || size === 0);
      budget.add(size);
      entries.push({ path, folder, size, crc, method, local, start, stop });
      cursor = next;
    }
    check(cursor === end);
    entries.sort((a, b) => a.local - b.local);
    for (let i = 1; i < entries.length; i++)
      check(entries[i].local >= entries[i - 1].stop);
    return entries;
  }
  const docKind = (p) => /\.(?:md|markdown|csv)$/i.test(p);
  const ignored = (p) =>
    p.split("/").some((part) => part === "__MACOSX" || part.startsWith("."));
  async function collect(input, { onProgress, signal }) {
    const files = new Map();
    const budget = {
      files: 0,
      bytes: 0,
      add(n) {
        check(
          Number.isSafeInteger(n) &&
            n >= 0 &&
            n <= limits.entry &&
            ++this.files <= limits.entries &&
            (this.bytes += n) <= limits.extracted,
          "TOO_LARGE",
        );
      },
    };
    const put = (path, file) => {
      if (ignored(path)) return;
      check(!files.has(path), "DUPLICATE_PATH");
      files.set(path, file);
    };
    let done = 0;
    const progress = async () => {
      signal?.throwIfAborted();
      onProgress?.({ done: ++done, total: budget.files });
      if (done % 40 === 0) await new Promise((r) => setTimeout(r, 0));
    };
    async function unzip(bytes, inner = false) {
      check(bytes.length <= limits.archive, "TOO_LARGE");
      const entries = directory(bytes, budget);
      // Some workspace downloads wrap a set of part ZIPs. A ZIP referenced by
      // an ordinary page is an attachment and must not be expanded.
      const wrapper =
        !inner && !entries.some((e) => !e.folder && docKind(e.path));
      for (const entry of entries) {
        signal?.throwIfAborted();
        const { path, folder, crc, method, size, start, stop } = entry;
        const packed = bytes.subarray(start, stop);
        const data =
          method === 8 ? await inflate(packed, size, signal) : packed;
        check(checksum(data) === crc);
        if (!folder && !ignored(path)) {
          if (wrapper && /\.zip$/i.test(path)) await unzip(data, true);
          else put(path, new Blob([data]));
        }
        await progress();
      }
    }
    signal?.throwIfAborted();
    if (input instanceof ArrayBuffer || input instanceof Uint8Array)
      await unzip(input instanceof Uint8Array ? input : new Uint8Array(input));
    else if (
      typeof input?.arrayBuffer === "function" &&
      (!input.name || /\.zip$/i.test(input.name))
    ) {
      check(input.size <= limits.archive, "TOO_LARGE");
      await unzip(new Uint8Array(await input.arrayBuffer()));
    } else {
      const list =
        typeof input?.arrayBuffer === "function"
          ? [input]
          : Array.from(input || []);
      if (
        list.length === 1 &&
        !list[0].webkitRelativePath &&
        /\.zip$/i.test(list[0].name)
      )
        return collect(list[0], { onProgress, signal });
      check(list.length <= limits.entries, "TOO_LARGE");
      for (const file of list) budget.add(file.size);
      for (const file of list) {
        put(safePath(file.webkitRelativePath || file.name), file);
        await progress();
      }
    }
    return files;
  }

  const extension = /\.(?:md|markdown|csv)$/i;
  const sourceSuffix =
    /(?:^|[ -])([a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i;
  const stem = (path) => path.replace(extension, "").replace(/_all$/i, "");
  const sourceId = (name) =>
    name.match(sourceSuffix)?.[1]?.replaceAll("-", "").toLowerCase();
  const titleOf = (name) => name.replace(sourceSuffix, "").trim() || name;
  const lower = (s) => s.trim().normalize("NFC").toLowerCase();
  async function stableId(path) {
    const hash = await crypto.subtle.digest(
      "SHA-256",
      encoder.encode("atlas-notion-import-v1\n" + path),
    );
    const s = Array.from(new Uint8Array(hash).slice(0, 16), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    return (
      s.slice(0, 8) +
      "-" +
      s.slice(8, 12) +
      "-8" +
      s.slice(13, 16) +
      "-a" +
      s.slice(17, 20) +
      "-" +
      s.slice(20)
    );
  }
  function urlId(url) {
    if (!/^https?:\/\/(?:[\w-]+\.)?notion\.(?:com|so|site)\//i.test(url))
      return;
    return sourceId(url.split(/[?#]/)[0].split("/").at(-1));
  }
  function unique(index, k, v) {
    if (!k) return;
    if (index.has(k) && index.get(k) !== v) index.set(k, null);
    else index.set(k, v);
  }
  const pageHref = (page) => "#page=" + page.id;
  const propNames = {
    title: [
      "name",
      "title",
      "task",
      "nom",
      "titre",
      "tâche",
      "nombre",
      "título",
      "tarea",
    ],
    status: ["status", "statut", "état", "estado"],
    priority: ["priority", "priorité", "prioridad"],
    assignee: [
      "assignee",
      "assign to",
      "assigned to",
      "responsable",
      "assigné à",
      "asignado a",
    ],
    due: ["due", "due date", "échéance", "fecha límite", "fecha de entrega"],
  };
  function csvData(source, entry) {
    let data;
    try {
      data = root.AtlasCSV.parse(source);
    } catch {
      // The generic parser expects data rows. A single valid header
      // suffices for a new empty database in an exported workspace.
      try {
        data = root.AtlasCSV.parse(source, "", false);
      } catch {
        fail("CSV");
      }
      check(data.rows.length === 1, "CSV");
      data.headers = data.rows.shift().cells.map((s) => s.trim());
    }
    const headers = data.headers;
    check(
      data.rows.every((row) => row.cells.length === headers.length),
      "CSV",
    );
    const columns = headers.map(lower);
    const title = Math.max(
      0,
      columns.findIndex((key) => propNames.title.includes(key)),
    );
    const taken = new Set(["title"]);
    const db = { view: "table", rows: [], properties: [], fieldOptions: {} };
    const keys = headers.map((name, i) => {
      if (i === title) return "title";
      const values = data.rows.map((r) => r.cells[i]).filter(Boolean);
      let key = Object.keys(propNames).find(
        (k) => !taken.has(k) && propNames[k].includes(columns[i]),
      );
      const date =
        values.length &&
        values.every(
          (v) => /^\d{4}-\d\d-\d\d$/.test(v) && Number.isFinite(Date.parse(v)),
        );
      if (key === "due" && values.length && !date) key = null;
      if (key) {
        taken.add(key);
        if ((key === "status" || key === "priority") && values.length)
          db.fieldOptions[key] = [...new Set(values)].map((name, n) => ({
            name,
            color: ["gray", "blue", "green", "yellow", "orange", "purple"][
              n % 6
            ],
          }));
        return key;
      }
      const id = "prop_" + i;
      let type = "text";
      if (date) type = "date";
      else if (
        values.length &&
        values.every((v) => v === "true" || v === "false")
      )
        type = "checkbox";
      else if (
        values.length &&
        values.every(
          (v) =>
            /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(v) &&
            String(Number(v)) === v &&
            Math.abs(Number(v)) < Number.MAX_SAFE_INTEGER,
        )
      )
        type = "number";
      else if (
        values.length &&
        values.every((v) => /^https?:\/\/\S+$/i.test(v))
      )
        type = "url";
      else if (
        values.length &&
        values.every((v) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v))
      )
        type = "email";
      db.properties.push({ id, name: name || "Column " + (i + 1), type });
      return id;
    });
    db.hiddenColumns = ["status", "priority", "due", "assignee"].filter(
      (k) => !taken.has(k),
    );
    const types = new Map(db.properties.map((p) => [p.id, p.type]));
    const names = new Map(),
      ids = new Map(),
      records = [];
    for (const { cells, line } of data.rows) {
      if (!cells.some((c) => c.trim())) continue;
      const row = {
        id: entry.page.id.slice(0, -8) + line.toString(16).padStart(8, "0"),
      };
      cells.forEach((v, i) => {
        const k = keys[i];
        row[k] = !v
          ? ""
          : types.get(k) === "number"
            ? Number(v)
            : types.get(k) === "checkbox"
              ? v === "true"
              : v;
      });
      const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(row.title);
      if (link) row.title = link[1];
      unique(names, lower(row.title), row);
      const original = link ? sourceId(basename(stem(link[2]))) : undefined;
      if (original) unique(ids, original, row);
      records.push({ row, cells });
      db.rows.push(row);
    }
    entry.page.db = db;
    entry.page.type = "db";
    entry.csv = { names, ids, headers, records };
  }

  function linkPath(path, href) {
    if (!href || /^(?:#|\/\/|[a-z][\w+.-]*:)/i.test(href)) return;
    let decoded;
    try {
      decoded = decodeURIComponent(href.split(/[?#]/)[0]).normalize("NFC");
    } catch {
      return;
    }
    if (!decoded || /[\\\x00-\x1f]/.test(decoded)) return;
    const base = dirname(path);
    const parts = decoded.startsWith("/") || !base ? [] : base.split("/");
    for (const segment of decoded.split("/")) {
      if (!segment || segment === ".") continue;
      if (segment === "..") {
        if (!parts.length) return;
        parts.pop();
      } else parts.push(segment);
    }
    return parts.join("/");
  }
  const mime = {
    jpg: "image/jpeg",
    jpeg: "image/jpeg",
    png: "image/png",
    gif: "image/gif",
    webp: "image/webp",
    avif: "image/avif",
    pdf: "application/pdf",
    txt: "text/plain",
    mp4: "video/mp4",
    mp3: "audio/mpeg",
    zip: "application/zip",
  };
  const neutral =
    /^(?:Export(?:Block)?[-_ ][a-f0-9-]{8,}(?:[-_ ]part[-_ ]?\d+)?|Export|Notion Export)$/i;
  async function parse(input, opts = {}) {
    const { signal } = opts;
    const files = await collect(input, opts);
    const media = [],
      skipped = [],
      teamspaces = [],
      pages = [];
    const stats = {
      pages: 0,
      databases: 0,
      rows: 0,
      media: 0,
      skipped: 0,
      missing: 0,
    };
    const skippedMessages = {
      blank: "Empty file.",
      csv: "Could not parse CSV. Check UTF-8, consistent cells, 1 MiB, 100 columns and 1,000 data rows.",
      "duplicate-view": "Used the complete _all.csv export instead.",
      missing: "File or linked page not found in the export.",
      unsupported: "HTML export is unsupported. Export Markdown & CSV instead.",
      unreferenced: "No link from an imported page or record.",
    };
    const skip = (path, reason) =>
      skipped.push({ path, reason, message: skippedMessages[reason] });
    const documents = new Map(),
      directories = new Map(),
      byId = new Map(),
      aliases = new Map();
    const paths = [...files.keys()].sort();
    const primary = new Map();
    for (const path of paths) {
      if (!docKind(path)) continue;
      if (/_all\.csv$/i.test(path)) {
        const plain = path.replace(/_all\.csv$/i, ".csv");
        if (files.has(plain)) primary.set(plain, path);
      }
    }
    let textBytes = 0;
    // Prefer the full export to its filtered duplicate only after it parses.
    const allViews = new Set(primary.values());
    for (const path of [
      ...paths.filter((p) => allViews.has(p)),
      ...paths.filter((p) => !allViews.has(p)),
    ]) {
      if (!docKind(path)) continue;
      signal?.throwIfAborted();
      if (documents.has(primary.get(path))) {
        skip(path, "duplicate-view");
        continue;
      }
      const file = files.get(path);
      if (/\.csv$/i.test(path) && file.size > 1024 * 1024) {
        skip(path, "csv");
        continue;
      }
      check((textBytes += file.size) <= limits.text, "TOO_LARGE");
      const source = utf8(new Uint8Array(await file.arrayBuffer())).replace(
        /\r\n?/g,
        "\n",
      );
      if (!source.trim()) {
        skip(path, "blank");
        continue;
      }
      const csv = /\.csv$/i.test(path),
        name = basename(stem(path));
      const heading = !csv && /^\s*#[ \t]+([^\n]+)(?:\n|$)/.exec(source);
      const title = heading ? heading[1].trim() : titleOf(name);
      const page = {
        id: await stableId(path),
        title,
        html: "",
        icon: csv ? "table" : "page",
        atlasBlocks: true,
        importPath: path,
      };
      const entry = {
        path,
        page,
        body: heading ? source.slice(heading[0].length).trimStart() : source,
      };
      if (!csv) {
        check(!source.includes("\0"), "UTF8");
        check(
          source.split("\n").every((s) => s.length <= 65535),
          "TOO_LARGE",
        );
      }
      if (csv) {
        try {
          csvData(source, entry);
        } catch (err) {
          if (err.code !== "CSV") throw err;
          skip(path, "csv");
          continue;
        }
      }
      documents.set(path, entry);
      unique(directories, stem(path), entry);
      unique(byId, sourceId(name), entry);
      unique(aliases, dirname(path) + "/" + lower(titleOf(name)), entry);
    }
    if (!documents.size) {
      const code = skipped.some((s) => s.reason === "csv")
        ? "CSV"
        : paths.some((p) => /\.html?$/i.test(p))
          ? "UNSUPPORTED"
          : "EMPTY";
      fail(code);
    }
    for (const [plain, full] of primary)
      if (documents.has(full)) documents.set(plain, documents.get(full));
    const top = paths[0].split("/")[0];
    const wrapper =
      neutral.test(top) && paths.every((path) => path.startsWith(top + "/"))
        ? top
        : "";
    const nodes = [...new Set(documents.values())].sort((a, b) =>
      a.path < b.path ? -1 : a.path > b.path ? 1 : 0,
    );
    const directoryCache = new Map();
    async function folder(name) {
      if (!name || name === wrapper) return;
      if (directoryCache.has(name)) return directoryCache.get(name);
      const id = sourceId(basename(name));
      let found = directories.get(name);
      if (!found && id) {
        const byOriginal = byId.get(id);
        if (byOriginal && dirname(byOriginal.path) === dirname(name))
          found = byOriginal;
      }
      if (!found && !id)
        found = aliases.get(dirname(name) + "/" + lower(basename(name)));
      if (!found) {
        check(nodes.length < limits.entries, "TOO_LARGE");
        const path = name + "/";
        const title = titleOf(basename(name));
        const page = {
          id: await stableId(path),
          title,
          icon: "folder",
          html: "<p></p>",
          atlasBlocks: true,
          importPath: path,
        };
        found = {
          path,
          page,
          dir: true,
          body: "",
          parent: await folder(dirname(name)),
        };
        nodes.push(found);
        if (!found.parent) teamspaces.push({ name: title, pageId: page.id });
      }
      directoryCache.set(name, found);
      return found;
    }
    for (const entry of nodes) {
      if (!entry.dir) entry.parent = await folder(dirname(entry.path));
    }
    // A row document may have its own children. Attach the rich body only
    // when it is safe to identify exactly one record and one matching file.
    const candidates = new Map();
    for (const entry of nodes) {
      const csv = entry.parent?.csv;
      if (!csv || entry.dir || entry.csv) continue;
      const key = sourceId(basename(stem(entry.path)));
      const row =
        (key && csv.ids.get(key)) || csv.names.get(lower(entry.page.title));
      if (row) unique(candidates, row, entry);
    }
    for (const [row, entry] of candidates) if (entry) entry.row = row;
    const links = new Map(),
      notion = new Map();
    for (const entry of nodes) {
      const { parent, page, row, path } = entry;
      if (!row) {
        if (parent) {
          if (parent.row) {
            page.parent = parent.parent.page.id;
            page.sourceRow = parent.row.id;
          } else page.parent = parent.page.id;
        }
        pages.push(page);
      }
      const href = row
        ? pageHref(parent.page) + "&row=" + row.id
        : pageHref(page);
      links.set(path, href);
      unique(notion, sourceId(basename(stem(path))), href);
    }
    for (const [plain, full] of primary)
      if (links.has(full)) links.set(plain, links.get(full));
    for (const [path, entry] of directoryCache)
      if (entry) links.set(path, links.get(entry.path));
    let mediaBytes = 0;
    const pathNumbers = new Map(paths.map((path, i) => [path, i]));
    const mediaKeys = new Map(),
      missing = new Set();
    function destination(from, owner, raw, quiet = false) {
      const href = raw.replace(/&amp;/gi, "&").replace(/^<(.+)>$/, "$1");
      const target = notion.get(urlId(href));
      if (target) return target;
      const path = linkPath(from, href);
      if (!path) return;
      if (links.get(path)) return links.get(path);
      const routed = notion.get(sourceId(basename(stem(path))));
      if (routed) return routed;
      if (files.has(path) && !docKind(path) && files.get(path).size > 0) {
        const key = owner + "\n" + path;
        if (!mediaKeys.has(key)) {
          check(
            media.length < limits.entries &&
              (mediaBytes += files.get(path).size) <= limits.extracted,
            "TOO_LARGE",
          );
          const name = basename(path).slice(0, 256),
            placeholder =
              "/media/import-" +
              owner.slice(0, -8) +
              pathNumbers.get(path).toString(16).padStart(8, "0");
          const type = mime[name.split(".").at(-1).toLowerCase()];
          const file = new File([files.get(path)], name, {
            type: typeof type === "string" ? type : "application/octet-stream",
          });
          media.push({ pageId: owner, path, name, file, placeholder });
          mediaKeys.set(key, placeholder);
        }
        return mediaKeys.get(key);
      }
      if (!quiet && !missing.has(path)) {
        missing.add(path);
        skip(path, "missing");
      }
    }
    // Change destinations before the normal document sanitizer runs, while
    // leaving literals inside inline and fenced code completely untouched.
    function rewrite(body, from, owner) {
      let fence = false;
      return body
        .split("\n")
        .map((line) => {
          if (/^\s*```/.test(line)) {
            fence = !fence;
            return line;
          }
          if (fence) return line;
          return line.replace(
            /`[^`]*`|!?\[(?:\\.|[^\[\]\\])*\]\((?:<[^<>]+>|(?:[^()<>]|\([^()]*\))+)\)|<(?:page|database|mention|image|img|file|a|pdf|audio|video)\b[^<>]*>|https?:\/\/(?:[\w-]+\.)?notion\.(?:so|com|site)\/[^\s<>`]+/gi,
            (token) => {
              if (token[0] === "`") return token;
              if (token[0] === "<")
                return token.replace(
                  /(\s(?:href|src|source|url)\s*=\s*)(["'])(.*?)\2/gi,
                  (all, prefix, q, raw) => {
                    const url = destination(from, owner, raw);
                    return url ? prefix + q + url + q : all;
                  },
                );
              if (token.startsWith("http")) {
                const clean = token.replace(/[.,!?:;)\]]+$/, "");
                const url = destination(from, owner, clean);
                return url
                  ? "[" + clean + "](" + url + ")" + token.slice(clean.length)
                  : token;
              }
              const pos = token.indexOf("](") + 2;
              const raw = token
                .slice(pos, -1)
                .trim()
                .replace(/\s+"[^"]*"$/, "");
              const url = destination(from, owner, raw);
              return url ? token.slice(0, pos) + url + ")" : token;
            },
          );
        })
        .join("\n");
    }
    let outputBytes = 0;
    for (const entry of nodes) {
      signal?.throwIfAborted();
      const { path, page, row, parent, csv } = entry;
      if (entry.dir) continue;
      if (csv) {
        stats.databases++;
        stats.rows += page.db.rows.length;
        // CSV cells remain plain data. Store linked attachment previews in
        // the native rich body so editing a typed cell never opens a file.
        for (const record of csv.records) {
          const docs = [];
          for (const cell of record.cells) {
            for (const ref of cell.split(/,\s+/)) {
              const match = /^!?\[([^\]]*)\]\(([^)]+)\)$/.exec(ref);
              if (!match && !/\.[a-z\d]{1,8}$/i.test(ref)) continue;
              const href = destination(
                path,
                page.id,
                match ? match[2] : ref,
                true,
              );
              if (!href) continue;
              const label = (match ? match[1] : basename(ref)).replace(
                /[[\]<>]/g,
                " ",
              );
              docs.push("[" + label + "](" + href + ")");
            }
          }
          if (docs.length)
            record.row.notesHTML =
              (record.row.notesHTML || "") +
              root.rowContentHTML({ notes: docs.join("\n") }, pages);
        }
      } else {
        const owner = row ? parent.page.id : page.id;
        const notes = rewrite(entry.body, path, owner);
        const html = root.rowContentHTML({ notes }, pages);
        if (row) row.notesHTML = html + (row.notesHTML || "");
        else page.html = html || "<p></p>";
        outputBytes += encoder.encode(html).length;
        check(outputBytes <= limits.text, "TOO_LARGE");
      }
    }
    // Sanitization may remove an unsupported embed or a hidden script.
    // Upload only media whose placeholder survives in its owning document.
    const kept = new Map();
    for (const page of pages) {
      const ids = new Set();
      for (const html of [
        page.html,
        ...(page.db?.rows || []).map((r) => r.notesHTML),
      ]) {
        if (!html) continue;
        for (const m of html.matchAll(
          /(?:href|src)="(\/media\/import-[a-f\d-]+)"/gi,
        ))
          ids.add(m[1]);
      }
      kept.set(page.id, ids);
    }
    const referenced = new Set();
    for (let n = media.length - 1; n >= 0; n--) {
      const m = media[n];
      if (!kept.get(m.pageId)?.has(m.placeholder)) media.splice(n, 1);
      else referenced.add(m.path);
    }
    for (const path of paths) {
      if (!docKind(path) && !referenced.has(path))
        skip(path, /\.html?$/i.test(path) ? "unsupported" : "unreferenced");
    }
    check(
      encoder.encode(JSON.stringify({ pages })).length <= limits.text,
      "TOO_LARGE",
    );
    const pageIndex = new Map(pages.map((page) => [page.id, page]));
    const level = (p) => {
      let n = 0;
      while (p.parent) {
        p = pageIndex.get(p.parent);
        check(p && ++n <= limits.depth, "BAD_PATH");
      }
      return n;
    };
    pages.sort((a, b) => level(a) - level(b));
    Object.assign(stats, {
      pages: pages.length,
      media: media.length,
      skipped: skipped.length,
      missing: missing.size,
    });
    return { pages, media, teamspaces, stats, skipped };
  }
  root.AtlasNotionArchive = Object.freeze({ parse, limits });
})(typeof window === "undefined" ? globalThis : window);
