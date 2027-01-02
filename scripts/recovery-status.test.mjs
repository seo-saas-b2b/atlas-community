import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import { JSDOM } from "jsdom";
import { compile } from "../cloudflare/build.mjs";
import { libsqlDatabase } from "./libsql.mjs";
import { openSQLite } from "./sqlite.mjs";

const origin = "https://recovery.example.test";
const route = "/_atlas/recovery-status";
const random = () => randomBytes(32).toString("hex");
const dateDaysAgo = (days) =>
  new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);

async function database(t, adapter) {
  if (adapter === "D1") {
    const { Miniflare, convertV4MiniflareOptions } = await import("miniflare");
    const mf = new Miniflare(
      convertV4MiniflareOptions({
        host: "127.0.0.1",
        modules: true,
        script: "export default {fetch(){return new Response()}}",
        d1Databases: ["DB"],
        compatibilityDate: "2026-01-01",
      }),
    );
    t.after(() => mf.dispose());
    return mf.getD1Database("DB");
  }
  if (adapter === "libSQL") {
    const client = createClient({ url: "file::memory:" });
    t.after(() => client.close());
    return libsqlDatabase(client);
  }
  const db = openSQLite(":memory:");
  t.after(() => db.close());
  return db;
}

test("The bundled recovery status route protects and persists owner attestations across database adapters", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "atlas-recovery-status-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, "worker.mjs");
  await compile(origin, file);
  const { default: worker } = await import(pathToFileURL(file));

  for (const adapter of ["SQLite", "libSQL", "D1"]) {
    await t.test(adapter, async (t) => {
      const db = await database(t, adapter);
      const env = {
        DB: db,
        ATLAS_ORIGIN: origin,
        ATLAS_KEY: randomBytes(32).toString("base64"),
        ATLAS_ACTIVATION_CODE: random(),
      };
      const request = (path, body = {}, cookie = "", headers = {}) =>
        worker.fetch(
          new Request(origin + path, {
            method: "POST",
            headers: {
              origin,
              cookie,
              "Content-Type": "application/json",
              ...headers,
            },
            body: JSON.stringify(body),
          }),
          env,
        );
      const cookie = (response) => {
        assert.equal(response.status, 200);
        return response.headers.get("set-cookie").split(";")[0];
      };
      const owner = cookie(
        await request("/_atlas/activate", {
          password: random(),
          code: env.ATLAS_ACTIVATION_CODE,
        }),
      );
      const email = "collaborator@example.invalid";
      const invite = await request(
        "/_atlas/member-invite",
        {
          id: "workspace",
          email,
          role: "editor",
        },
        owner,
      );
      assert.equal(invite.status, 200);
      const member = cookie(
        await request("/_atlas/member-claim", {
          code: (await invite.json()).code,
          email,
          name: "Taylor",
          password: random(),
        }),
      );
      assert.equal((await request("/api/session", {}, member)).status, 200);

      const denial = await request(route);
      assert.equal(denial.status, 401);
      assert.match(denial.headers.get("cache-control"), /no-store/);
      assert.equal((await request(route, {}, member)).status, 401);
      assert.equal(
        (
          await request(
            route,
            {
              kind: "backup",
              date: dateDaysAgo(0),
              previous: null,
            },
            member,
            { "x-user-id": "owner" },
          )
        ).status,
        401,
      );
      assert.equal(
        (await request(route, {}, "", { authorization: "Bearer " + random() }))
          .status,
        403,
      );
      assert.equal(
        (await request(route, {}, owner, { origin: "https://outside.test" }))
          .status,
        403,
      );
      assert.equal(
        (await request(route, {}, owner, { "x-atlas-document": "stale" }))
          .status,
        401,
      );
      assert.equal(
        (await worker.fetch(new Request(origin + route), env)).status,
        405,
      );
      assert.equal(
        await db
          .prepare(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='atlas_recovery_status'",
          )
          .first(),
        null,
      );

      const read = () => request(route, {}, owner);
      const save = (kind, date, previous) =>
        request(route, { kind, date, previous }, owner);
      const today = dateDaysAgo(0);
      assert.deepEqual(await (await read()).json(), {
        ok: true,
        today,
        backup: { checkedOn: null, intervalDays: 7, status: "missing" },
        drill: { checkedOn: null, intervalDays: 90, status: "missing" },
      });
      for (const bad of [
        "2025-02-29",
        "2026-04-31",
        "0000-01-01",
        "2025-4-01",
        dateDaysAgo(-1),
        20,
        "",
      ]) {
        assert.equal((await save("backup", bad, null)).status, 400);
      }
      assert.equal((await request(route, { owner: true }, owner)).status, 400);
      assert.equal((await save("unrelated", today, null)).status, 400);
      assert.equal((await request(route, [], owner)).status, 400);
      assert.equal(
        (await request(route, { data: "x".repeat(2000) }, owner)).status,
        413,
      );

      const overdueBackup = dateDaysAgo(7),
        recentDrill = dateDaysAgo(89);
      const differentChecks = await Promise.all([
        save("backup", overdueBackup, null),
        save("drill", recentDrill, null),
      ]);
      assert.deepEqual(
        differentChecks.map((response) => response.status),
        [200, 200],
      );
      const initial = await (await read()).json();
      assert.deepEqual(initial.backup, {
        checkedOn: overdueBackup,
        intervalDays: 7,
        status: "overdue",
      });
      assert.deepEqual(initial.drill, {
        checkedOn: recentDrill,
        intervalDays: 90,
        status: "current",
      });

      const dates = [today, dateDaysAgo(6)];
      const competing = await Promise.all(
        dates.map((date) => save("backup", date, overdueBackup)),
      );
      assert.deepEqual(
        competing.map((response) => response.status).sort(),
        [200, 409],
      );
      const winner = dates[competing.findIndex((response) => response.ok)];
      assert.equal((await save("backup", winner, overdueBackup)).status, 200);
      assert.equal(
        (await save("drill", dateDaysAgo(90), recentDrill)).status,
        200,
      );
      const latest = await (await read()).json();
      assert.deepEqual(latest.backup, {
        checkedOn: winner,
        intervalDays: 7,
        status: "current",
      });
      assert.deepEqual(latest.drill, {
        checkedOn: dateDaysAgo(90),
        intervalDays: 90,
        status: "overdue",
      });
      assert.equal((await save("backup", null, winner)).status, 200);
      assert.equal((await (await read()).json()).backup.status, "missing");
      if (adapter === "SQLite") {
        const batch = db.batch;
        db.batch = async (commands) => {
          db.batch = batch;
          assert.equal(
            (await request("/_atlas/logout", {}, owner)).status,
            200,
          );
          return batch(commands);
        };
        assert.equal((await save("backup", today, null)).status, 401);
        assert.equal(
          await db
            .prepare(
              "SELECT checked_on FROM atlas_recovery_status WHERE kind='backup'",
            )
            .first("checked_on"),
          null,
        );
      } else {
        assert.equal((await request("/_atlas/logout", {}, owner)).status, 200);
      }
      assert.equal((await read()).status, 401);
      assert.equal((await save("backup", today, null)).status, 401);
    });
  }
});

async function securityPanel(t, { language = "en", member = false } = {}) {
  const { window } = new JSDOM("", {
    url: origin,
    runScripts: "outside-only",
  });
  t.after(() => window.close());
  window.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  window.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  window.AtlasI18n = { lang: language, locale: language };
  window.AtlasDocumentHeaders = { "x-atlas-document": "fixture" };
  const calls = [];
  const state = {
    fail: false,
    data: {
      ok: true,
      today: "2026-03-20",
      backup: { checkedOn: null, intervalDays: 7, status: "missing" },
      drill: { checkedOn: "2025-08-15", intervalDays: 90, status: "overdue" },
    },
  };
  window.fetch = async (path, options) => {
    assert.equal(options.method, "POST");
    assert.equal(options.mode, "same-origin");
    assert.equal(options.referrerPolicy, "origin");
    assert.equal(options.redirect, "error");
    assert.equal(options.headers["x-atlas-document"], "fixture");
    const input = JSON.parse(options.body);
    calls.push({ path, input });
    if (path === "/_atlas/member-idle")
      return Response.json({ ok: true, idle: { maximum: 0, minutes: 0 } });
    if (path === "/_atlas/sessions")
      return Response.json({ ok: true, sessions: [], salt: "fixture" });
    assert.equal(path, route);
    if (state.fail) return Response.json({ ok: false }, { status: 503 });
    if (input.kind) {
      const check = state.data[input.kind];
      if (check.checkedOn !== input.previous)
        return Response.json({ ok: false }, { status: 409 });
      check.checkedOn = input.date;
      check.status = input.date ? "current" : "missing";
    }
    return Response.json(state.data);
  };
  for (const file of ["recovery-status.js", "security.js"])
    window.eval(
      readFileSync(new URL("../worker/ui/" + file, import.meta.url), "utf8"),
    );
  const q = (query) => window.document.querySelector(query);
  const until = async (condition) => {
    for (let i = 0; i < 100; i++) {
      if (condition()) return;
      await new Promise((resolve) => setTimeout(resolve, 4));
    }
    assert.fail("Security panel did not settle");
  };
  window.AtlasSecurity.open({
    icon: () => "",
    esc: String,
    onClose() {},
    onSignOut() {},
    onMemberAction: member ? () => {} : null,
  });
  await until(() =>
    q('#atlas-security:not([aria-busy="true"]) .as-body button'),
  );
  return { q, until, calls, state };
}

test("Owners see missing and overdue dates, can record or clear them, and get help with conflicting edits", async (t) => {
  const { q, until, calls, state } = await securityPanel(t);
  const backup = '[data-recovery-check="backup"]';
  const drill = '[data-recovery-check="drill"]';
  const message = "[data-recovery-message]";
  await until(() => q(backup));
  assert.match(
    q("[data-recovery-panel]").textContent,
    /Atlas relies on your confirmation/,
  );
  assert.match(q(backup).textContent, /No date recorded/);
  assert.match(q(drill).textContent, /Overdue/);
  assert.match(q(drill + " [data-recovery-status]").textContent, /2025/);
  assert.equal(q(backup + " input").value, "");
  q(backup + " details").open = true;
  q(backup + " input").value = "2026-03-20";
  q(backup + ' button[type="submit"]').click();
  await until(() => q(message).textContent === "Date saved.");
  assert.deepEqual(calls.at(-1), {
    path: route,
    input: { kind: "backup", date: "2026-03-20", previous: null },
  });
  assert.equal(
    q(backup + " [data-recovery-status]").dataset.recoveryStatus,
    "current",
  );

  state.data.backup.checkedOn = "2026-03-19";
  q(backup + " details").open = true;
  q(backup + " input").value = "2026-03-18";
  q(backup + ' button[type="submit"]').click();
  await until(() => q(message).textContent.startsWith("This date changed"));
  assert.equal(q(backup + " input").value, "2026-03-19");
  assert.equal(q(message).getAttribute("role"), "alert");
  q(backup + " details").open = true;
  q(backup + " [data-recovery-clear]").click();
  await until(() => q(message).textContent === "Date cleared.");
  assert.equal(q(backup + " input").value, "");
});

test("Recovery dates stay out of collaborator settings and owner reminders are translated", async (t) => {
  const member = await securityPanel(t, { member: true });
  assert.equal(member.q("[data-recovery-panel]"), null);
  assert.deepEqual(
    member.calls.map(({ path }) => path),
    ["/_atlas/member-idle"],
  );
  for (const [language, title, missing, overdue] of [
    [
      "fr",
      "Sauvegarde et restauration",
      "Aucune date enregistrée",
      "En retard",
    ],
    [
      "es",
      "Copia de seguridad y restauración",
      "Sin fecha registrada",
      "Vencido",
    ],
  ]) {
    const { q, until } = await securityPanel(t, { language });
    await until(() => q("[data-recovery-status]"));
    assert.equal(q("#recovery-status-title").textContent, title);
    assert.equal(q("[data-recovery-status=missing]").textContent, missing);
    assert.ok(
      q("[data-recovery-status=overdue]").textContent.endsWith(overdue),
    );
  }
});

test("An unavailable record does not produce missing-date reminders and can be reloaded", async (t) => {
  const { q, until, state } = await securityPanel(t);
  const retry = "[data-recovery-retry]";
  await until(() => q("[data-recovery-status]"));
  state.fail = true;
  q("[data-security=refresh]").click();
  await until(() => q(retry)?.hidden === false);
  assert.equal(q("[data-recovery-status]"), null);
  assert.match(q("[data-recovery-message]").textContent, /Could not load/);
  state.fail = false;
  q(retry).click();
  await until(() => q("[data-recovery-status=overdue]"));
  assert.equal(q(retry).hidden, true);
});
