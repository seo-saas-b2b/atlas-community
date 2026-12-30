import { test } from "node:test";
import { DatabaseSync } from "node:sqlite";
import { createHash, pbkdf2Sync, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import {
  auth,
  publicSalt,
  setupAuth,
  setupOwner,
  signedIn,
  loginState,
} from "./auth.mjs";
import { d1Bucket } from "./d1-bucket.mjs";
import { bootstrap, ownerProfile } from "./bootstrap.mjs";

const origin = "https://atlas.test";
const hash = (text) => createHash("sha256").update(text).digest("hex");
const code = "CaseSensitiveExampleActivation";
const salt = randomBytes(32).toString("base64");
const plain = "Synthetïc password 123";
const password = pbkdf2Sync(plain, salt, 600000, 32, "sha256").toString("hex");
const request = (
  action,
  data,
  headers = {},
  method = "POST",
  source = origin,
) =>
  new Request(source + "/_atlas/" + action, {
    method,
    headers: { "Content-Type": "application/json", Origin: source, ...headers },
    body: data ? JSON.stringify(data) : undefined,
  });

function emptyDatabase(t) {
  const raw = new DatabaseSync(":memory:");
  t.after(() => raw.close());
  const db = {
    prepare(sql) {
      const prep = (values = []) => ({
        bind: (...params) => prep(params),
        first: async () => raw.prepare(sql).get(...values) ?? null,
        run: async () => ({ meta: raw.prepare(sql).run(...values) }),
        execute: () => ({ results: raw.prepare(sql).all(...values) }),
        all: async () => ({ results: raw.prepare(sql).all(...values) }),
      });
      return prep();
    },
    async batch(items) {
      raw.exec("BEGIN");
      try {
        const results = items.map((s) => s.execute());
        raw.exec("COMMIT");
        return results;
      } catch (e) {
        raw.exec("ROLLBACK");
        throw e;
      }
    },
  };
  return { db, raw };
}

async function fixture(t) {
  const { db, raw } = emptyDatabase(t);
  await setupAuth(db);
  await setupAuth(db);
  const statement = setupOwner(db, hash(code), salt);
  assert.equal(await publicSalt(db), null);
  await db.batch([statement]);
  assert.equal(await publicSalt(db), salt);
  return { db, raw, send: (...args) => auth(request(...args), db) };
}

test("Provisioning never resets an account. Activation is atomic and case-sensitive.", async (t) => {
  const { db, raw, send } = await fixture(t);
  await assert.rejects(() => setupOwner(db, hash(code), salt).run());
  assert.throws(() => setupOwner(db, hash(code), '">test<script>'));
  assert.equal((await send("login", { password })).status, 401);
  assert.equal(
    (await send("activate", { password, code: code.toLowerCase() })).status,
    401,
  );
  const results = await Promise.all([
    send("activate", { password, code }),
    send("activate", { password, code }),
  ]);
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 401]);
  assert.ok(
    results.find((r) => r.status === 401).headers.get("set-cookie") === null,
  );
  const record = raw.prepare("SELECT * FROM atlas_owner").get();
  assert.equal(record.activation, null);
  assert.notEqual(record.verifier, password);
  assert.notEqual(record.server_salt, salt);
  assert.equal(
    (await send("activate", { password: hash("different"), code })).status,
    401,
  );
  assert.equal(
    (await send("login", { password: hash("different") })).status,
    401,
  );
  assert.equal(
    (await send("login", { password: record.verifier })).status,
    401,
  );
  assert.equal((await send("login", { password })).status, 200);
});

test("Only a live secure session grants access. Rotation, expiry, logout and no token in session table.", async (t) => {
  const { db, raw, send } = await fixture(t);
  const active = await send("activate", { password, code });
  const header = active.headers.get("set-cookie");
  assert.match(
    header,
    /^__Host-atlas=[a-f0-9]{64}; Path=\/; Secure; HttpOnly; SameSite=Lax; Max-Age=1209600$/,
  );
  assert.match(active.headers.get("cache-control"), /no-store/);
  const cookie = header.split(";")[0];
  const loggedIn = (value) =>
    signedIn(request("me", undefined, { cookie: value }, "GET"), db);
  const session = raw.prepare("SELECT hash FROM atlas_sessions").get();
  assert.equal(session.hash, hash(cookie.split("=")[1]));
  assert.equal(await loggedIn("__Host-atlas=" + session.hash), false);
  assert.equal(await loggedIn(cookie), true);
  assert.equal(await loggedIn(cookie + "; " + cookie), false);
  assert.equal(await loggedIn("test=1; " + cookie + "; theme=dark"), true);
  assert.equal(
    await signedIn(
      request("me", undefined, { "x-user-id": "dummy" }, "GET"),
      db,
    ),
    false,
  );
  assert.equal(
    await signedIn(
      request("me", undefined, { cookie }, "GET", "http://atlas.test"),
      db,
    ),
    false,
  );
  const login = await send("login", { password }, { cookie });
  const newCookie = login.headers.get("set-cookie").split(";")[0];
  assert.notEqual(cookie, newCookie);
  assert.equal(await loggedIn(cookie), false);
  assert.equal(await loggedIn(newCookie), true);
  assert.equal(
    (
      await send("logout", undefined, {
        cookie: newCookie,
        origin: "https://other.invalid",
      })
    ).status,
    403,
  );
  assert.equal(await loggedIn(newCookie), true);
  const logout = await send("logout", undefined, { cookie: newCookie });
  assert.equal(logout.status, 200);
  assert.match(logout.headers.get("set-cookie"), /Max-Age=0$/);
  assert.equal(await loggedIn(newCookie), false);
  const fresh = (await send("login", { password })).headers
    .get("set-cookie")
    .split(";")[0];
  assert.equal(await loggedIn(fresh), true);
  raw.exec("UPDATE atlas_sessions SET expires=0");
  assert.equal(await loggedIn(fresh), false);
});

test("Reject cross-origin, insecure, malformed and oversized requests, with no raw passwords accepted.", async (t) => {
  const { db, send } = await fixture(t);
  const body = { password, code };
  assert.equal(
    (await send("activate", body, { origin: "https://other.test" })).status,
    403,
  );
  assert.equal(
    (await send("activate", body, { "sec-fetch-site": "cross-site" })).status,
    403,
  );
  assert.equal(
    (await send("activate", body, {}, "POST", "http://atlas.test")).status,
    403,
  );
  assert.equal((await send("activate", undefined, {}, "GET")).status, 405);
  assert.equal(
    (await send("activate", body, { "content-type": "text/plain" })).status,
    415,
  );
  assert.equal(
    (await send("activate", { ...body, password: plain })).status,
    400,
  );
  assert.equal(
    (await send("activate", { ...body, password: [password] })).status,
    400,
  );
  assert.equal(
    (await send("activate", { ...body, code: "a".repeat(9000) })).status,
    400,
  );
  assert.equal((await send("invalid", body)).status, 404);
  assert.equal(
    (await auth(new Request(origin + "/_atlas/login", { method: "POST" }), db))
      .status,
    403,
  );
  assert.equal((await send("activate", body)).status, 200);
});

test("D1 throttles login and activation atomically across isolates, and resets after expiry", async (t) => {
  const { raw, send } = await fixture(t);
  const result = await Promise.all(
    Array.from({ length: 14 }, () => send("login", { password })),
  );
  assert.equal(result.filter((r) => r.status === 429).length, 4);
  const blocked = await send("activate", { password, code });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "300");
  raw.exec("UPDATE atlas_attempts SET expires=0");
  assert.equal((await send("activate", { password, code })).status, 200);
});

let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND") throw e;
}
test(
  "Login page sends only the expected PBKDF2 output and preserves the page hash across locales",
  { skip: !JSDOM },
  async (t) => {
    const entry = readFileSync(
      new URL("./login.html", import.meta.url),
      "utf8",
    );
    assert.equal(entry.split("%%SALT%%").length, 2);
    const { window: w } = new JSDOM(entry.replace("%%SALT%%", salt), {
      url: origin + "/?code=fake#page=test&space=demo&activation=fake",
      runScripts: "dangerously",
      beforeParse(window) {
        Object.defineProperty(window, "crypto", { value: crypto });
        window.TextEncoder = TextEncoder;
      },
    });
    t.after(() => w.close());
    const q = (id) => w.document.getElementById(id);
    const submit = () =>
      w.document.querySelector("form").onsubmit({ preventDefault() {} });
    const calls = [];
    w.fetch = async (path, options) => {
      calls.push({ path, options });
      return { status: 429 };
    };
    assert.equal(w.location.href, origin + "/#page=test&space=demo");
    q("password").value = plain;
    await submit();
    assert.equal(calls[0].path, "/_atlas/login");
    assert.deepEqual(JSON.parse(calls[0].options.body), { password });
    assert.equal(calls[0].options.redirect, "error");
    q("lang").value = "es";
    q("lang").onchange();
    assert.match(q("status").textContent, /Demasiados/);
    q("toggle").click();
    assert.equal(q("password").value, "");
    q("lang").value = "fr";
    q("lang").onchange();
    await q("file").onchange({
      target: { files: [{ size: 40, text: async () => code + "\n" }] },
    });
    assert.equal(q("code").value, code);
    q("password").value = "short";
    await submit();
    assert.match(q("status").textContent, /12/);
    q("password").value = plain;
    await submit();
    assert.match(q("status").textContent, /correspondent/);
    q("confirm").value = plain;
    await submit();
    assert.equal(calls[1].path, "/_atlas/activate");
    assert.deepEqual(JSON.parse(calls[1].options.body), { password, code });
    assert.equal(w.localStorage.length, 1);
    assert.equal(w.localStorage.key(0), "atlas.language");
  },
);

const secrets = () => ({
  ATLAS_ACTIVATION_CODE: randomBytes(32).toString("hex"),
  ATLAS_KEY: randomBytes(32).toString("base64"),
});

test("Fresh install provisions one owner and home, even with concurrent first requests", async (t) => {
  const { db, raw } = emptyDatabase(t);
  const env = secrets();
  const competing = {
    ...env,
    ATLAS_ACTIVATION_CODE: secrets().ATLAS_ACTIVATION_CODE,
  };
  await Promise.all([bootstrap(db, env), bootstrap(db, competing)]);
  const state = await loginState(db);
  assert.equal(state.activating, 1);
  assert.match(state.public_salt, /^[A-Za-z0-9+\/]{43}=$/);
  const profile = ownerProfile(env);
  assert.equal(profile.uid, "owner");
  const people = raw.prepare("SELECT id,name,email,language FROM people").all();
  assert.equal(people.length, 1);
  assert.deepEqual(
    { ...people[0] },
    {
      id: profile.uid,
      name: profile.name,
      email: profile.email,
      language: "en",
    },
  );
  const memberships = raw.prepare("SELECT * FROM members").all();
  assert.equal(memberships.length, 1);
  assert.deepEqual(
    { ...memberships[0] },
    { wid: "workspace", uid: profile.uid, role: "owner" },
  );
  const { ref, version } = raw
    .prepare("SELECT ref,version FROM spaces WHERE id='workspace'")
    .get();
  assert.equal(version, 1);
  const initial = await (await d1Bucket(db).get(ref)).json();
  assert.deepEqual(initial.pages, [
    { id: "home", title: "Home", icon: "home", html: "<p></p>" },
  ]);
  const { activation } = raw
    .prepare("SELECT activation FROM atlas_owner")
    .get();
  const first = [env, competing].find(
    (item) => hash(item.ATLAS_ACTIVATION_CODE) === activation,
  );
  assert.ok(first);
  const activated = await auth(
    request("activate", { password, code: first.ATLAS_ACTIVATION_CODE }),
    db,
  );
  assert.equal(activated.status, 200);
  assert.equal((await loginState(db)).activating, 0);
  raw.exec("UPDATE spaces SET name='Updated',version=2");
  const cold = { ...db };
  await bootstrap(cold, { ATLAS_KEY: env.ATLAS_KEY });
  await assert.rejects(bootstrap(cold, secrets()), /Incompatible/);
  assert.equal((await loginState(db)).public_salt, state.public_salt);
  assert.equal(
    raw
      .prepare(
        "SELECT count(*) n FROM spaces WHERE name='Updated' AND version=2",
      )
      .get().n,
    1,
  );
  assert.equal(
    (
      await auth(
        request("activate", { password, code: first.ATLAS_ACTIVATION_CODE }),
        db,
      )
    ).status,
    401,
  );
  assert.equal((await auth(request("login", { password }), db)).status, 200);
});

test("Provisioning fails closed before touching unrelated databases, missing secrets or incomplete setup", async (t) => {
  const { db, raw } = emptyDatabase(t);
  const count = () =>
    raw
      .prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'")
      .get().n;
  await assert.rejects(bootstrap(db, {}), /Missing Atlas key/);
  await assert.rejects(
    bootstrap(db, { ATLAS_KEY: secrets().ATLAS_KEY }),
    /activation code/,
  );
  await assert.rejects(
    bootstrap(db, { ...secrets(), ATLAS_ACTIVATION_CODE: "short" }),
    /activation code/,
  );
  await assert.rejects(
    bootstrap(db, { ...secrets(), ATLAS_OWNER_EMAIL: "not an email" }),
    /profile/,
  );
  assert.equal(count(), 0);
  raw.exec("CREATE TABLE unrelated (id TEXT)");
  await assert.rejects(bootstrap(db, secrets()), /empty database/);
  assert.equal(count(), 1);
  raw.exec(
    "CREATE TABLE atlas_installation(id INTEGER PRIMARY KEY,schema_version INTEGER,key_fingerprint TEXT)",
  );
  await assert.rejects(bootstrap(db, secrets()), /Incompatible/);
  assert.equal(count(), 2);
});

test("The bootstrap transaction rolls back if another application writes between inspection and setup", async (t) => {
  const { db, raw } = emptyDatabase(t);
  const raced = {
    ...db,
    batch: async (statements) => {
      raw.exec("CREATE TABLE unrelated (id TEXT)");
      return db.batch(statements);
    },
  };
  await assert.rejects(bootstrap(raced, secrets()), /CHECK constraint/);
  assert.deepEqual(
    raw
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all()
      .map((row) => row.name),
    ["unrelated"],
  );
});

test("HTTP works for loopback development only and uses distinct cookies per port", async (t) => {
  const { db } = await fixture(t);
  const local = "http://localhost:8787";
  const active = await auth(
    request("activate", { password, code }, {}, "POST", local),
    db,
  );
  const header = active.headers.get("set-cookie");
  assert.match(
    header,
    /^atlas-local-8787=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax;/,
  );
  const cookie = header.split(";")[0];
  const check = (url) =>
    signedIn(request("me", undefined, { cookie }, "GET", url), db);
  assert.ok(await check(local));
  for (const other of [
    "http://localhost:3000",
    "http://example.test:8787",
    "https://example.test:8787",
  ])
    assert.equal(await check(other), false);
  assert.equal(
    (await auth(request("logout", undefined, { cookie }, "POST", local), db))
      .status,
    200,
  );
  assert.equal(await check(local), false);
});
