// Read-only compatibility with a previously activated v18 installation.
// The caller must enforce the configured origin and owner session. No setup,
// repair, account reassignment or automatic fallback to a different profile.
const profileSQL = `
  SELECT p.uid, p.ownerEmail, p.ownerName, p.storageKey, s.id AS workspaceId
  FROM atlas_private p
  JOIN atlas_owner a ON a.id=1
  JOIN people person ON person.id=p.uid
    AND lower(person.email)=lower(p.ownerEmail)
  JOIN members m ON m.uid=p.uid AND m.role='owner'
  JOIN spaces s ON s.id=m.wid
  JOIN atlas_objects o ON o.name=s.ref
  WHERE p.id=1 AND p.verified=1
    AND a.activation IS NULL AND a.verifier IS NOT NULL
    AND length(a.verifier)=64 AND a.verifier NOT GLOB '*[^0-9a-f]*'
    AND length(a.server_salt)=64 AND a.server_salt NOT GLOB '*[^0-9a-f]*'
    AND length(a.public_salt) BETWEEN 16 AND 128
    AND a.public_salt NOT GLOB '*[^A-Za-z0-9_+/=-]*'
    AND m.rowid=(SELECT first.rowid FROM members first
                 WHERE first.uid=p.uid ORDER BY first.rowid LIMIT 1)
    AND o.bytes BETWEEN 1 AND 25000000 AND o.gzip IN (0,1)
    AND o.parts BETWEEN 1 AND 34 AND length(o.generation)>0
    AND o.parts=(SELECT count(*) FROM atlas_parts t WHERE t.generation=o.generation)
    AND o.parts=(SELECT count(*) FROM atlas_parts t WHERE t.generation=o.generation
                 AND t.part BETWEEN 0 AND o.parts-1)
    AND EXISTS (SELECT payload FROM atlas_parts WHERE generation=o.generation)
    AND NOT EXISTS (SELECT 1 FROM sqlite_master WHERE name='atlas_installation')
`;

// The v18 installer wrote the original workspace membership first. The value
// of atlas_private.version is its snapshot revision, not a software version.
// Check part continuity using the primary key. d1Bucket.get verifies payload
// encoding and byte length on actual reads, so login need not load a workspace.
export async function legacyProfile(db, env) {
  if (env?.ATLAS_PROFILE !== "legacy-v18")
    throw Error("Legacy compatibility is not enabled.");
  try {
    const row = await db.prepare(profileSQL).first();
    const key = env.ATLAS_KEY || row?.storageKey;
    if (
      row &&
      typeof row.uid === "string" &&
      row.uid.trim() &&
      typeof row.ownerName === "string" &&
      row.ownerName.trim() &&
      typeof row.ownerEmail === "string" &&
      /^[^\s<>@]+@[^\s<>@]+$/.test(row.ownerEmail) &&
      typeof row.workspaceId === "string" &&
      row.workspaceId.trim() &&
      typeof key === "string" &&
      /^[A-Za-z0-9+/]{43}=$/.test(key) &&
      btoa(atob(key)) === key
    ) {
      return {
        principal: { uid: row.uid, email: row.ownerEmail, name: row.ownerName },
        key,
        workspaceId: row.workspaceId,
      };
    }
  } catch {
    // Don't propagate storage details or driver diagnostics to the client.
  }
  throw Error("The existing Atlas installation could not be verified.");
}

const mediaHeaders = {
  "Cache-Control": "private, no-store",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
  "Cross-Origin-Resource-Policy": "same-origin",
};
const absent = () => new Response(null, { status: 404, headers: mediaHeaders });

// Only call for signed owner GETs after legacyProfile has succeeded. Null
// leaves other media paths to the ordinary page-aware attachment handler.
export async function legacyMedia(db, bucket, path) {
  if (typeof path !== "string" || !/^\/media\/atlas-src[0-9]+$/.test(path))
    return null;
  const row = await db
    .prepare("SELECT objectName FROM atlas_imports WHERE name=?")
    .bind(path.slice("/media/".length))
    .first();
  // Never allow a bad import mapping to open a workspace, history or new file.
  if (!row || !/^import\/[1-9][0-9]{0,3}$/.test(row.objectName))
    return absent();
  const file = await bucket.get(row.objectName);
  if (!file?.body) return absent();
  const reader = file.body.getReader();
  const chunks = [];
  const prefix = new Uint8Array(12);
  let length = 0;
  let done = false;
  while (length < prefix.length) {
    const part = await reader.read();
    if (part.done) {
      done = true;
      break;
    }
    if (!part.value.length) continue;
    chunks.push(part.value);
    const head = part.value.subarray(0, prefix.length - length);
    prefix.set(head, length);
    length += head.length;
  }
  const webp =
    length === 12 &&
    String.fromCharCode(...prefix.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...prefix.subarray(8, 12)) === "WEBP";
  // Replay only the inspected chunks and stream the rest without buffering
  // a second copy of the object in the Worker.
  const body = new ReadableStream({
    async pull(controller) {
      if (chunks.length) return controller.enqueue(chunks.shift());
      if (done) return controller.close();
      const part = await reader.read();
      if (part.done) controller.close();
      else controller.enqueue(part.value);
    },
    cancel(reason) {
      return reader.cancel(reason);
    },
  });
  return new Response(body, {
    headers: {
      ...mediaHeaders,
      "Content-Type": webp ? "image/webp" : "application/octet-stream",
      "Content-Disposition": webp
        ? "inline"
        : 'attachment; filename="attachment.bin"',
    },
  });
}
