import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { JSDOM } from "jsdom";

const wizard = readFileSync(
  new URL("./ui/import-wizard.js", import.meta.url),
  "utf8",
);
const nextFrame = () => new Promise((resolve) => setImmediate(resolve));

function setup(t, service) {
  const { window: w } = new JSDOM("<!doctype html>", {
    url: "https://atlas.test",
    runScripts: "outside-only",
  });
  t.after(() => w.close());
  w.HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  w.HTMLDialogElement.prototype.close = function () {
    this.open = false;
  };
  w.AtlasImport = service;
  w.eval(wizard);
  const q = (selector) => w.document.querySelector(selector);
  const api = () => assert.fail("Unexpected API call");
  const open = (onOpen) =>
    w.AtlasImportWizard.open({
      api,
      onOpen,
      icon: () => "",
      esc(value) {
        const label = w.document.createElement("span");
        label.textContent = value ?? "";
        return label.innerHTML
          .replaceAll('"', "&quot;")
          .replaceAll("'", "&#39;");
      },
    });
  const click = async (cmd) => {
    const button = q(`[data-iw="${cmd}"]`);
    assert.ok(button && !button.disabled, `Missing or disabled ${cmd} command`);
    button.click();
    await nextFrame();
  };
  const type = async (selector, value) => {
    const input = q(selector);
    input.value = value;
    input.dispatchEvent(new w.Event("input"));
    await nextFrame();
  };
  const select = async (name) => {
    const file = q("#iw-file");
    Object.defineProperty(file, "files", {
      value: [new w.File(["sample"], name)],
      configurable: true,
    });
    file.dispatchEvent(new w.Event("change"));
    await nextFrame();
  };
  return { w, q, open, click, type, select };
}

test("Notion ZIP stays local through preview, preserves filtered selections and verifies after a retry", async (t) => {
  const counts = {
    pages: 80,
    databases: 2,
    rows: 18,
    media: 5,
    skipped: 3,
    missing: 1,
    teamspaces: 2,
  };
  const issues = [{ path: "file.png", message: "File missing <img src='x'>" }];
  const report = {
    workspaceId: "import-ws",
    counts,
    done: 22,
    total: 22,
    verified: true,
    issues,
  };
  let finish, imported, previewed;
  const calls = [];
  const { q, open, click, type, select } = setup(t, {
    create({ onProgress }) {
      return {
        async inspect(file) {
          assert.equal(file.name, "test.zip");
          return {
            workspaceName: 'Test "><img> & co',
            roots: Array.from({ length: 85 }, (_, i) => ({
              id: i,
              name: "Folder " + i,
              path: "Export/Team-" + i + "/",
            })),
            issues,
            counts,
          };
        },
        async preview(options) {
          previewed = options;
          return {
            rows: [
              {
                path: "<img src=x>",
                status: "add",
                kind: "page",
                detail: "demo",
              },
            ],
            counts,
            issues,
          };
        },
        run() {
          calls.push("run");
          onProgress({
            phase: "Page upload",
            done: 5,
            total: 20,
            current: "<img src=x>",
          });
          return new Promise((r) => {
            finish = r;
          });
        },
        pause() {
          finish({ ...report, paused: true, verified: false });
        },
        resume() {
          return { ...report, failed: true, verified: false };
        },
        retry() {
          return report;
        },
        verify() {
          calls.push("verify");
          return report;
        },
      };
    },
  });
  open((id) => {
    imported = id;
  });
  await select("wrong.pdf");
  assert.match(q(".iw-error").textContent, /zip/i);
  await select("test.zip");
  assert.equal(q("#iw-name").value, 'Test "><img> & co');
  assert.equal(q("img"), null);
  q(".iw-more").click();
  q("#iw-paths input[value='70']").click();
  await type("#iw-filter", "team-42/");
  assert.match(q("#iw-paths").textContent, /Folder 42/);
  assert.doesNotMatch(q("#iw-paths").textContent, /Folder 0/);
  await type("#iw-filter", "Folder 1");
  await click("none");
  await type("#iw-filter", "");
  q("#iw-teams").click();
  await click("preview");
  await click("scope");
  await click("preview");
  assert.equal(previewed.roots.length, 73);
  assert(!previewed.roots.includes(70));
  assert.equal(previewed.teamspaces, true);
  assert.equal(q(".iw-teams-metric dd").textContent, "2");
  assert.equal(q("img"), null);
  assert.match(q(".iw-issues").textContent, /file.png/);
  assert.deepEqual(calls, []);
  await click("run");
  assert.match(q("#iw-tally").textContent, /5 \/ 20/);
  await click("pause");
  await click("resume");
  await click("retry");
  await click("verify");
  assert.equal(q("#iw-heading").textContent, "Import verified");
  await click("open");
  assert.deepEqual(calls, ["run", "verify"]);
  assert.equal(imported, "import-ws");
  assert.equal(q("#atlas-import"), null);
});

test("Notion MCP shows credentials once, excludes tokens from instructions and restores sessions without secrets", async (t) => {
  const connection = {
    workspaceId: "agent-ws",
    token: "testtoken-value",
    url: "https://atlas.test/mcp",
    expires: Date.now() + 60000,
    prompt: "Ask before calling notion_commit.",
  };
  let imported,
    copied,
    revoked = false;
  const { w, q, open, click, type } = setup(t, {
    pending: async () => [
      {
        name: "Old <img>",
        workspaceId: "agent-ws",
        expires: connection.expires,
        staged: 1,
      },
    ],
    status: async () => ({
      staged: 1,
      complete: true,
      verified: true,
      done: 2,
      total: 2,
      revoked,
    }),
    mcp: async () => connection,
    rotate: async () => ({ ...connection, token: "replacement" }),
    revoke: async (_, id) => {
      assert.equal(id, connection.workspaceId);
      revoked = true;
    },
  });
  w.confirm = () => true;
  w.navigator.clipboard = {
    writeText: async (text) => {
      copied = text;
    },
  };
  open((id) => {
    imported = id;
  });
  await click("mcp");
  await type("#iw-name", "Test workspace");
  await click("connect");
  assert.doesNotMatch(q(".iw-state").textContent, /imported/);
  assert.equal(q("#iw-token").type, "password");
  assert.equal(q("#atlas-import").innerHTML.includes(connection.token), false);
  await click("copy-token");
  assert.equal(copied, connection.token);
  await click("copy-prompt");
  assert.equal(copied, connection.prompt);
  await click("rotate");
  assert.equal(q("#iw-token").value, "replacement");
  w.navigator.clipboard = undefined;
  await click("copy-token");
  assert.equal(q("#iw-token").type, "password");
  await click("reveal");
  assert.equal(q("#iw-token").type, "text");
  await click("reveal");
  assert.equal(q("#iw-token").type, "password");
  w.confirm = () => false;
  await click("close");
  assert(q("#atlas-import"));
  w.confirm = () => true;
  await click("revoke");
  assert.equal(revoked, true);
  assert.equal(q("#iw-token"), null);
  await click("refresh");
  await click("open");
  assert.equal(imported, "agent-ws");
  open();
  await click("mcp");
  await click("manage");
  assert.equal(q("#iw-token"), null);
  assert.equal(q("img"), null);
  assert.match(q("#atlas-import").textContent, /Verified/);
  assert.equal(w.localStorage.length, 0);
  assert.equal(w.sessionStorage.length, 0);
  await click("close");
});

test("An extracted directory uses original folder paths and handles a failed transfer without losing the selection", async (t) => {
  let attempt = 0,
    files;
  const { w, q, open, click } = setup(t, {
    create: ({ onProgress }) => ({
      inspect: async (input) => {
        files = input;
        return { roots: [{ id: "a", name: "Sample" }] };
      },
      preview: async () => ({
        rows: [{ path: "Sample/Page.md", kind: "Page", status: "Create" }],
      }),
      run: async () => {
        attempt++;
        onProgress({
          phase: "Checking file",
          current: "Sample/Image.png",
          done: 1,
          total: 2,
        });
        throw new Error("Please try again.");
      },
      retry: async () => {
        attempt++;
        return { workspaceId: "demo", done: 2, total: 2, verified: true };
      },
    }),
  });
  w.HTMLInputElement.prototype.webkitdirectory = false;
  open();
  const sample = ["Page.md", "Image.png"].map((name) => {
    const file = new w.File(["sample"], name);
    Object.defineProperty(file, "webkitRelativePath", {
      value: "Sample/" + name,
    });
    return file;
  });
  const dir = q("#iw-folder");
  Object.defineProperty(dir, "files", { value: sample });
  dir.dispatchEvent(new w.Event("change"));
  await nextFrame();
  assert.ok(Array.isArray(files));
  assert.equal(files[1].webkitRelativePath, "Sample/Image.png");
  await click("preview");
  await click("run");
  assert.equal(q(".iw-error").textContent, "Please try again.");
  assert.equal(q(".iw-path").textContent, "Sample/Image.png");
  await click("retry");
  assert.equal(q("#iw-heading").textContent, "Import verified");
  assert.equal(attempt, 2);
});
