import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { webcrypto } from "node:crypto";
let JSDOM;
try {
  ({ JSDOM } = createRequire(import.meta.url)("jsdom"));
} catch (e) {
  if (e.code !== "MODULE_NOT_FOUND") throw e;
}
const options = { skip: !JSDOM && "Install jsdom" };
function setup(t, initial = { revision: 0 }, opts = {}) {
  const win = new JSDOM("<section></section>", {
    url: "https://example.test",
    runScripts: "outside-only",
    pretendToBeVisual: true,
  }).window;
  t.after(() => win.close());
  Object.defineProperty(win, "crypto", { value: webcrypto });
  win.TextEncoder = TextEncoder;
  win.TextDecoder = TextDecoder;
  win.eval(
    readFileSync(new URL("./ui/sealed-page.js", import.meta.url), "utf8"),
  );
  const host = win.document.querySelector("section"),
    calls = [];
  let record = initial;
  const esc = (s) =>
    String(s)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;");
  const cleanup = win.AtlasSealedPage.mount(host, {
    wid: "w",
    pageId: "p",
    tr: (s) => s,
    esc,
    editable: true,
    current: () => true,
    read: async () => record,
    write: async (packet) => {
      calls.push(packet);
      if (opts.conflict)
        throw Object.assign(Error("conflict"), { status: 409 });
      record = { ...packet, revision: packet.revision + 1 };
      return { revision: record.revision };
    },
    ...opts,
  });
  const q = (s) => host.querySelector(s),
    click = (s) => {
      assert.ok(q(s), s);
      q(s).click();
    };
  const wait = async (predicate) => {
    for (let i = 0; i < 200 && !predicate(); i++)
      await new Promise((r) => setTimeout(r, 2));
    assert.ok(predicate());
  };
  return {
    win,
    host,
    cleanup,
    q,
    click,
    wait,
    calls,
    get record() {
      return record;
    },
  };
}
async function create(x) {
  await x.wait(() => x.q('[data-asp="create"]'));
  x.click('[data-asp="create"]');
  await x.wait(() => x.q(".asp-code"));
  const code = x.q(".asp-code").value;
  const checkbox = x.q(".asp-confirm");
  checkbox.checked = true;
  checkbox.dispatchEvent(new x.win.Event("input", { bubbles: true }));
  x.click('[data-asp="confirm"]');
  return code;
}
function input(x, selector, value) {
  const el = x.q(selector);
  if (selector === ".asp-title") el.value = value;
  else el.innerHTML = value;
  el.dispatchEvent(new x.win.Event("input", { bubbles: true }));
}

test(
  "encrypts title and sanitized content, locks, rejects wrong key and checks AAD",
  options,
  async (t) => {
    const x = setup(t);
    const code = await create(x);
    assert.match(code, /^[A-Za-z0-9+/]{43}=$/);
    assert.equal(x.q(".asp-code"), null);
    input(x, ".asp-title", "secret title");
    input(
      x,
      ".asp-editor",
      '<p onclick="x()">Hello <b>secret</b><img src="https://invalid.test/a"><script>bad()</script><a href="https://invalid.test">link</a></p>',
    );
    assert.equal(x.cleanup.dirty(), true);
    x.click('[data-asp="save"]');
    await x.wait(() => x.calls.length === 1 && !x.cleanup.dirty());
    const record = x.record;
    assert.equal(record.revision, 1);
    assert.equal(Buffer.from(record.nonce, "base64").length, 12);
    assert.ok(
      !JSON.stringify(x.calls).includes("secret") &&
        !JSON.stringify(x.calls).includes(code),
    );
    x.click('[data-asp="lock"]');
    x.q(".asp-key").value = "A".repeat(43) + "=";
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-status").textContent.includes("incorrecte"));
    assert.equal(x.q(".asp-editor"), null);
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-title").value, "secret title");
    assert.equal(
      x.q(".asp-editor").innerHTML,
      "<p>Hello <strong>secret</strong>link</p>",
    );
    const y = setup(t, record, { pageId: "another" });
    await y.wait(() => y.q(".asp-key"));
    y.q(".asp-key").value = code;
    y.click('[data-asp="unlock"]');
    await y.wait(() => y.q(".asp-status").textContent.includes("incorrecte"));
    x.cleanup();
    assert.equal(x.host.textContent, "");
  },
);

test(
  "background encrypts unsaved draft, clears view and restores only with key",
  options,
  async (t) => {
    const x = setup(t);
    const code = await create(x);
    input(x, ".asp-title", "unsaved title");
    input(x, ".asp-editor", "unsaved body");
    Object.defineProperty(x.win.document, "hidden", {
      configurable: true,
      value: true,
    });
    x.win.document.dispatchEvent(new x.win.Event("visibilitychange"));
    assert.equal(x.q(".asp-editor"), null);
    assert.ok(!x.host.textContent.includes("unsaved"));
    assert.equal(x.cleanup.dirty(), true);
    assert.equal(x.calls.length, 0);
    delete x.win.document.hidden;
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-title").value, "unsaved title");
    assert.equal(x.q(".asp-editor").textContent, "unsaved body");
    x.cleanup();
  },
);

test(
  "conflicts retain unsaved state and read-only users cannot create",
  options,
  async (t) => {
    const x = setup(t, { revision: 0 }, { conflict: true });
    await create(x);
    input(x, ".asp-editor", "draft");
    x.click('[data-asp="save"]');
    await x.wait(() => x.q(".asp-status").textContent.includes("Conflit"));
    assert.equal(x.cleanup.dirty(), true);
    assert.equal(x.q(".asp-editor").textContent, "draft");
    const y = setup(t, { revision: 0 }, { editable: false });
    await y.wait(() => y.q(".asp-gate"));
    assert.equal(y.q('[data-asp="create"]'), null);
  },
);

test("fresh nonces, size limits and sanitized paste", options, async (t) => {
  const x = setup(t);
  await create(x);
  input(x, ".asp-editor", "first");
  x.click('[data-asp="save"]');
  await x.wait(() => x.calls.length === 1 && !x.cleanup.dirty());
  const first = x.record.nonce;
  input(x, ".asp-editor", "second");
  x.click('[data-asp="save"]');
  await x.wait(() => x.calls.length === 2 && !x.cleanup.dirty());
  assert.notEqual(x.record.nonce, first);
  assert.deepEqual(
    x.calls.map((c) => c.revision),
    [0, 1],
  );
  let inserted;
  x.win.document.execCommand = (command, _ui, html) => {
    assert.equal(command, "insertHTML");
    inserted = html;
    return true;
  };
  const paste = new x.win.Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(paste, "clipboardData", {
    value: {
      getData: (type) =>
        type === "text/html"
          ? '<p onclick="x">ok<script>x</script><img src="https://invalid.test/"><i>safe</i></p>'
          : "",
    },
  });
  x.q(".asp-editor").dispatchEvent(paste);
  assert.equal(paste.defaultPrevented, true);
  assert.equal(inserted, "<p>ok<em>safe</em></p>");
  input(x, ".asp-editor", "x".repeat(512 * 1024));
  x.click('[data-asp="save"]');
  await x.wait(() => x.q(".asp-status").textContent.includes("volumineuse"));
  assert.equal(x.calls.length, 2);
  assert.equal(x.cleanup.dirty(), true);
});

test(
  "unlock checks current access before revealing a draft, and locked discard works",
  options,
  async (t) => {
    let allowed = true,
      reads = 0;
    const x = setup(
      t,
      { revision: 0 },
      {
        read: async () => {
          reads++;
          if (!allowed) throw Error("revoked");
          return { revision: 0 };
        },
      },
    );
    const code = await create(x);
    input(x, ".asp-editor", "private unsaved text");
    x.click('[data-asp="lock"]');
    allowed = false;
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-status").textContent.includes("vérifier"));
    assert.equal(reads, 3);
    assert.equal(x.q(".asp-editor"), null);
    assert.equal(x.q(".asp-key").value, "");
    allowed = true;
    x.win.confirm = () => true;
    x.click('[data-asp="discard-locked"]');
    await x.wait(() => !x.cleanup.dirty());
    assert.ok(x.q('[data-asp="reset-setup"]'));
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-editor").textContent, "");
  },
);

test(
  "background clears the editor even if the draft cannot be sanitized",
  options,
  async (t) => {
    const x = setup(t);
    await create(x);
    input(x, ".asp-editor", "<p>".repeat(105) + "secret" + "</p>".repeat(105));
    // Build genuinely deep nesting: HTML parsing automatically closes nested p tags.
    const editor = x.q(".asp-editor");
    editor.replaceChildren();
    let node = editor;
    for (let i = 0; i < 105; i++) {
      const child = x.win.document.createElement("div");
      node.append(child);
      node = child;
    }
    node.textContent = "secret";
    Object.defineProperty(x.win.document, "hidden", {
      configurable: true,
      value: true,
    });
    x.win.document.dispatchEvent(new x.win.Event("visibilitychange"));
    assert.equal(x.q(".asp-editor"), null);
    assert.ok(!x.host.textContent.includes("secret"));
    assert.ok(x.q(".asp-status").textContent.includes("brouillon"));
    assert.ok(x.q('[data-asp="discard-locked"]'));
  },
);

test(
  "clear unlocked material on an explicit save denial",
  options,
  async (t) => {
    const x = setup(t, undefined, {
      write: async () => {
        throw Object.assign(new Error(), { status: 403 });
      },
    });
    await create(x);
    input(x, ".asp-editor", "fictional draft");
    assert.ok(x.cleanup.unlocked());
    x.click('[data-asp="save"]');
    await x.wait(() => x.q('[role="alert"]'));
    assert.equal(x.q(".asp-editor"), null);
    assert.equal(x.cleanup.unlocked(), false);
    assert.equal(x.cleanup.dirty(), false);
  },
);
test("clear a pasted key on pagehide before unlock", options, async (t) => {
  const x = setup(t, { revision: 1 });
  await x.wait(() => x.q(".asp-key"));
  x.q(".asp-key").value = "test input";
  x.win.dispatchEvent(new x.win.Event("pagehide"));
  assert.equal(x.q(".asp-key").value, "");
});

test(
  "setup survives backgrounding, rejects wrong key and resets or cancels",
  options,
  async (t) => {
    const x = setup(t);
    await x.wait(() => x.q('[data-asp="create"]'));
    x.click('[data-asp="create"]');
    await x.wait(() => x.q(".asp-code"));
    const code = x.q(".asp-code").value;
    x.win.dispatchEvent(new x.win.Event("pagehide"));
    assert.equal(x.q(".asp-code"), null);
    assert.ok(x.q('[data-asp="reset-setup"]'));
    x.q(".asp-key").value = "A".repeat(43) + "=";
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-status").textContent.includes("incorrecte"));
    assert.equal(x.q(".asp-editor"), null);
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-editor").textContent, "");
    x.click('[data-asp="lock"]');
    x.win.confirm = () => false;
    x.click('[data-asp="reset-setup"]');
    assert.ok(x.q(".asp-key"));
    x.win.confirm = () => true;
    x.click('[data-asp="reset-setup"]');
    await x.wait(() => x.q('[data-asp="create"]'));
    x.click('[data-asp="create"]');
    await x.wait(() => x.q(".asp-code"));
    x.click('[data-asp="cancel-setup"]');
    assert.ok(x.q('[data-asp="create"]'));
  },
);

test(
  "discard on a new page clears old draft and retains the key across another lock",
  options,
  async (t) => {
    const x = setup(t);
    const code = await create(x);
    input(x, ".asp-editor", "old private draft");
    x.click('[data-asp="lock"]');
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    x.win.confirm = () => true;
    x.click('[data-asp="discard"]');
    await x.wait(() => !x.cleanup.dirty());
    assert.equal(x.q(".asp-editor").textContent, "");
    x.win.dispatchEvent(new x.win.Event("pagehide"));
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-editor").textContent, "");
    input(x, ".asp-editor", "new content");
    x.click('[data-asp="save"]');
    await x.wait(() => x.calls.length === 1 && !x.cleanup.dirty());
    x.click('[data-asp="lock"]');
    x.q(".asp-key").value = code;
    x.click('[data-asp="unlock"]');
    await x.wait(() => x.q(".asp-editor"));
    assert.equal(x.q(".asp-editor").textContent, "new content");
  },
);

test("reset detects a page created elsewhere", options, async (t) => {
  let revision = 0;
  const x = setup(t, undefined, { read: async () => ({ revision }) });
  await x.wait(() => x.q('[data-asp="create"]'));
  x.click('[data-asp="create"]');
  await x.wait(() => x.q(".asp-code"));
  x.win.dispatchEvent(new x.win.Event("pagehide"));
  revision = 1;
  x.win.confirm = () => true;
  x.click('[data-asp="reset-setup"]');
  await x.wait(() => x.q(".asp-status").textContent.includes("déjà"));
  assert.ok(x.q(".asp-key"));
  assert.equal(x.q('[data-asp="reset-setup"]'), null);
});
