import { authSchema, digest, setupOwner } from "./auth.mjs";
import { appSchema, initialSnapshot } from "./d1-bucket.mjs";

const owner = "owner";
const version = 1;
const ready = new WeakMap();

// D1 and SQLite reserve these prefixes. An empty deployment must never
// claim an existing workspace or add login tables to another application.
const userObjects = `FROM sqlite_master
  WHERE type IN ('table','view','trigger')
    AND name NOT GLOB 'sqlite_*' AND name NOT GLOB '_cf_*'`;

export function ownerProfile(env) {
  const name = env.ATLAS_OWNER_NAME?.trim() || "Workspace owner";
  const email = env.ATLAS_OWNER_EMAIL?.trim() || "owner@example.invalid";
  if (
    name.length > 100 ||
    /[\x00-\x1f\x7f]/.test(name) ||
    email.length > 254 ||
    !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email)
  )
    throw Error("Invalid Atlas owner profile");
  return { uid: owner, name, email };
}

async function provision(db, fingerprint, env) {
  const code = env.ATLAS_ACTIVATION_CODE;
  if (typeof code !== "string" || !/^[0-9a-f]{64}$/.test(code))
    throw Error("Missing Atlas activation code");
  const ref = "snap/" + crypto.randomUUID();
  const profile = ownerProfile(env);
  const salt = btoa(
    String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))),
  );
  const initial = {
    pages: [{ id: "home", title: "Home", icon: "home", html: "<p></p>" }],
  };
  // D1 batches are transactional. Check for foreign tables again inside
  // the batch. The singleton ID constraint rolls back any conflicting install.
  await db.batch([
    db.prepare(`CREATE TABLE atlas_installation (
      id INTEGER PRIMARY KEY CHECK(id=1),
      schema_version INTEGER NOT NULL,
      key_fingerprint TEXT NOT NULL
    )`),
    db
      .prepare(
        `INSERT INTO atlas_installation(id,schema_version,key_fingerprint)
      SELECT 1+count(*),?,? ${userObjects} AND name!='atlas_installation'`,
      )
      .bind(version, fingerprint),
    ...[...authSchema, ...appSchema].map((sql) => db.prepare(sql)),
    setupOwner(db, await digest(code), salt),
    ...initialSnapshot(db, ref, initial),
    db
      .prepare("INSERT INTO people(id,name,email,language) VALUES(?,?,?,'en')")
      .bind(profile.uid, profile.name, profile.email),
    db
      .prepare(
        "INSERT INTO spaces(id,name,icon,version,ref) VALUES('workspace','Atlas','layers',1,?)",
      )
      .bind(ref),
    db
      .prepare(
        "INSERT INTO members(wid,uid,role) VALUES('workspace',?,'owner')",
      )
      .bind(profile.uid),
  ]);
}

export async function bootstrap(db, env) {
  const key = env.ATLAS_KEY;
  if (
    typeof key !== "string" ||
    !/^[A-Za-z0-9+/]{43}=$/.test(key) ||
    btoa(atob(key)) !== key
  )
    throw Error("Missing Atlas key");
  const fingerprint = await digest("atlas-community-key-v1:" + key);
  if (ready.get(db) === fingerprint) return;
  const found = await db
    .prepare(
      `SELECT name ${userObjects} ORDER BY name='atlas_installation' DESC LIMIT 1`,
    )
    .first();
  if (!found) {
    try {
      await provision(db, fingerprint, env);
    } catch (error) {
      // A concurrent first request can have completed the transaction.
      // Only accept the installation after verifying the marker and key.
      const winner = await db
        .prepare(
          "SELECT name FROM sqlite_master WHERE type='table' AND name='atlas_installation'",
        )
        .first();
      if (!winner) throw error;
    }
  } else if (found.name !== "atlas_installation") {
    throw Error("Atlas requires an empty database");
  }
  const install = await db
    .prepare(
      "SELECT schema_version,key_fingerprint FROM atlas_installation WHERE id=1",
    )
    .first();
  if (
    install?.schema_version !== version ||
    install.key_fingerprint !== fingerprint
  )
    throw Error("Incompatible Atlas database or key");
  ready.set(db, fingerprint);
}
