// Test the exact coordinator and parser delivered to a signed-in browser.
import assert from "node:assert/strict";
import { exampleArchive } from "./notion-fixture.mjs";

export async function checkArchiveImport({ w, api, request, auth }) {
  const sleep = () => new Promise((r) => setTimeout(r, 15));
  const wait = async (selector) => {
    for (let i = 0; i < 120; i++) {
      const element = w.document.querySelector(selector);
      if (element && !element.disabled) return element;
      await sleep();
    }
    throw Error(
      "Import UI missing " +
        selector +
        " " +
        w.document.querySelector(".iw-message")?.textContent,
    );
  };
  const apiCalls = [];
  const clientApi = async (action, body) => {
    apiCalls.push(action);
    return api(action, body);
  };
  let paused = false,
    transferred = 0;
  const source = new File([exampleArchive()], "example.zip", {
    type: "application/zip",
  });
  const initial = await api("me");
  const client = w.AtlasImport.create({
    api: clientApi,
    onProgress: ({ phase }) => {
      if (phase === "Saved checkpoint" && !paused) {
        paused = true;
        client.pause();
      }
    },
  });
  const preview = async (coordinator) => {
    const info = await coordinator.inspect(source);
    assert.equal(info.roots.length, 2);
    const options = {
      roots: [info.roots.find((r) => r.name === "Studio").id],
      teamspaces: true,
      workspaceName: "Example Studio",
    };
    const plan = await coordinator.preview(options);
    assert.equal(plan.rows.length, 5);
    assert.equal(plan.counts.pages, 4);
    assert.equal(plan.counts.teams ?? plan.counts.teamspaces, 1);
    assert.equal(plan.counts.rows, 3);
    assert.equal(plan.counts.media, 1);
    assert.equal(plan.issues.length, 0);
  };
  await preview(client);
  assert.deepEqual(apiCalls, [], "Local previews must be private");
  const pausedState = await client.run();
  assert.ok(pausedState.paused);
  assert.equal(pausedState.done, 4);
  const { workspaceId } = pausedState;
  assert.deepEqual((await api("me")).workspaces, initial.workspaces);
  await api("importPreview", { workspaceId }, 409);
  await request("/api/importStatus", { workspaceId }, {}, 401);
  const original = w.fetch;
  w.fetch = async (url, options) => {
    if (!url.startsWith("/api/importFile?")) return original(url, options);
    assert.equal(
      new URL(url, "https://atlas.test").searchParams.has("name"),
      false,
    );
    assert.ok(options.headers["X-Atlas-File-Name"]);
    const payload = await options.body.text();
    if (++transferred === 1) {
      await request(url, "corrupted", { ...auth, ...options.headers }, 400);
      throw Error("Simulated connection loss");
    }
    return request(url, payload, { ...auth, ...options.headers });
  };
  const reopened = w.AtlasImport.create({ api: clientApi });
  await preview(reopened);
  await assert.rejects(reopened.resume(), /Simulated connection loss/);
  const result = await reopened.retry();
  assert.equal(result.workspaceId, workspaceId);
  assert.ok(result.complete && result.verified);
  assert.equal(result.done, 5);
  assert.equal(result.counts.teamspaces, 1);
  assert.equal(apiCalls.filter((a) => a === "importStage").length, 1);
  assert.ok((await reopened.verify()).verified);
  const load = () => api("load", { id: workspaceId });
  const imported = await load();
  assert.equal(imported.members.length, 1);
  assert.equal(imported.teams[0].visibility, "private");
  assert.equal(imported.teams[0].name, "Studio");
  const pages = imported.data.pages;
  assert.equal(pages.length, 4);
  const campaign = pages.find((p) => p.title === "Campaign brief");
  assert.equal(
    pages.find((p) => p.title === "Creative checklist").parent,
    campaign.id,
  );
  assert.equal(pages.find((p) => p.db).db.rows.length, 3);
  assert.ok(pages.every((p) => !p.importPath && p.title !== "Internal notes"));
  const path = campaign.html.match(/\/media\/[a-f0-9-]+/)[0];
  await request(path, undefined, {}, 401);
  assert.match(
    await (await request(path, undefined, auth)).text(),
    /Find your next walk/,
  );
  // Go through the real wizard, including a replay of the same completed ZIP.
  (await wait('.home-tips [data-a="notion-import"]')).click();
  const file = await wait("#iw-file");
  Object.defineProperty(file, "files", { value: [source] });
  file.dispatchEvent(new w.Event("change"));
  const name = await wait("#iw-name");
  name.value = "Example Studio";
  name.dispatchEvent(new w.Event("input"));
  const boxes = w.document.querySelectorAll("#iw-paths input");
  assert.equal(boxes.length, 2);
  for (const box of boxes)
    if (box.parentElement.textContent.includes("Internal notes")) box.click();
  (await wait("#iw-teams")).click();
  (await wait('[data-iw="preview"]')).click();
  (await wait('[data-iw="run"]')).click();
  await wait('[data-iw="open"]');
  assert.equal(
    w.document.querySelector("#iw-heading").textContent,
    "Import verified",
  );
  (await wait('[data-iw="close"]')).click();
  assert.equal(
    (await api("me")).workspaces.length,
    initial.workspaces.length + 1,
  );
  assert.equal(transferred, 2);
  // A replay after an edit must preserve the newer content and report a difference.
  campaign.title = "Edited by owner";
  await api("save", {
    id: workspaceId,
    data: imported.data,
    version: imported.version,
    accessVersion: imported.accessVersion,
  });
  const replay = await reopened.run();
  assert.equal(replay.workspaceId, workspaceId);
  assert.equal(replay.verified, false);
  assert.equal(
    (await load()).data.pages.find((p) => p.id === campaign.id).title,
    "Edited by owner",
  );
  assert.equal(transferred, 2);
  w.fetch = original;
  console.log(
    "OK · browser ZIP preview, scoped teamspace, pause, recovery, file integrity, replay and edit protection",
  );
}
