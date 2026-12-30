import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

// A DOM-independent harness exercises the exact event handlers used by the
// table. It also exercises selection beyond the first batch of mounted rows.
const source = readFileSync(
  new URL("./ui/row-selection.js", import.meta.url),
  "utf8",
);
function setup({ ro = false, schemaLocked = false } = {}) {
  const changes = [],
    events = {},
    fields = {
      price: "number",
      checked: "checkbox",
      tags: "multi_select",
      status: "status",
      due: "date",
      title: "text",
      id: "text",
      notesHTML: "text",
    };
  const db = {
    rows: Array.from({ length: 110 }, (_, i) => ({
      id: "r" + i,
      title: "Item " + i,
      price: i,
      checked: true,
      tags: [i % 2 ? "B" : "A"],
    })),
  };
  const visible = db.rows.filter((_, i) => i % 3 !== 0).reverse();
  const apply = { disabled: true },
    input = { validity: { valid: true }, value: "" };
  const empty = {
    setAttribute() {},
    getAttribute() {},
    querySelector: () => ({}),
  };
  const pop = {
    querySelector(q) {
      return q === ".ars-input" || q === "input"
        ? input
        : q === "[data-ars-apply]"
          ? apply
          : empty;
    },
    querySelectorAll() {
      return [];
    },
    matches() {
      return false;
    },
  };
  let dock,
    action,
    menu = "",
    chosen,
    copied;
  const el = {
    classList: { toggle() {}, remove() {} },
    addEventListener(name, fn, { signal }) {
      events[name] = fn;
      signal.addEventListener("abort", () => delete events[name]);
    },
    querySelectorAll() {
      return [];
    },
    append(x) {
      dock = x;
    },
  };
  const context = {
    window: {
      AtlasPicker: {
        open(props) {
          chosen = props;
          return () => {};
        },
        display: () => "",
      },
    },
    document: {
      createElement() {
        return {
          querySelector: () => empty,
          remove() {
            dock = null;
          },
        };
      },
    },
    navigator: {
      clipboard: {
        writeText: async (text) => {
          copied = text;
        },
      },
    },
    AbortController,
  };
  runInNewContext(source, context);
  const selection = context.window.AtlasSelection.create({
    db,
    el,
    pop,
    ro,
    schemaLocked,
    columns: () => Object.keys(fields),
    fieldType: (k) => fields[k],
    field: (k) => ({ type: fields[k], name: k, required: k === "status" }),
    fieldName: (k) => k,
    typeIcon: () => "",
    svg: () => "",
    iconButton: (attr) => attr,
    esc: (s) => String(s).replaceAll("<", "&lt;"),
    back: () => "",
    divider: "",
    display: (s) => s,
    tr: (s, n) => s.replace("{0}", n),
    splitValues: (v) => v || [],
    filled: (v) =>
      Array.isArray(v) ? !!v.length : v !== undefined && v !== "",
    notify: () => changes.push("save"),
    draw: () => {
      changes.push("draw");
      selection.cleanup();
    },
    popup() {},
    paintMenu(html, parent, cb) {
      menu = html;
      action = cb;
      apply.disabled = true;
    },
    closeMenu() {
      menu = "";
      action = null;
    },
  });
  selection.attach(visible);
  function click(dataset, shiftKey = false) {
    const button = { dataset };
    events.click({
      target: { closest: () => button },
      shiftKey,
      preventDefault() {},
      stopPropagation() {},
    });
  }
  function pick(d) {
    action(d, { focus() {} });
  }
  function change(key) {
    click({ arsEdit: "" });
    pick({ arsKey: key });
  }
  function choose(val) {
    pick({ arsValue: "" });
    assert.equal(chosen.onOptions, undefined);
    chosen.onChange(val);
  }
  return {
    db,
    visible,
    selection,
    click,
    change,
    choose,
    pick,
    input,
    apply,
    changes,
    events,
    get menu() {
      return menu;
    },
    get dock() {
      return dock;
    },
    get copied() {
      return copied;
    },
  };
}
test("Shift covers filtered order, not source indices. Select all includes unmounted rows", () => {
  const h = setup();
  h.click({ arsRow: h.visible[4].id });
  h.click({ arsRow: h.visible[1].id }, true);
  h.click({ arsCopy: "" });
  assert.equal(
    h.copied,
    h.visible
      .slice(1, 5)
      .map((r) => r.title)
      .join("\n"),
  );
  h.click({ arsAll: "" });
  assert.match(h.selection.slot(h.visible.at(-1)), /aria-checked="true"/);
  assert.match(h.selection.slot(h.db.rows[0]), /aria-checked="false"/);
  h.click({ arsClear: "" });
  assert.equal(h.dock, null);
  assert.equal(h.changes.length, 0);
  h.selection.cleanup();
  assert.deepEqual(h.events, {});
});
test("cell writes are staged, typed and grouped into one save", () => {
  const h = setup({ schemaLocked: true });
  h.click({ arsRow: "r1" });
  h.click({ arsAll: "" });
  assert.doesNotMatch(h.dock.innerHTML, /data-ars-delete/);
  h.click({ arsEdit: "" });
  assert.doesNotMatch(h.menu, /data-ars-key="(title|id|notesHTML)"/);
  h.pick({ arsKey: "price" });
  h.input.value = "0";
  h.input.valueAsNumber = 0;
  h.input.oninput();
  assert.equal(h.apply.disabled, false);
  assert.equal(h.db.rows[1].price, 1);
  h.pick({ arsApply: "" });
  assert.deepEqual(h.changes, ["save", "draw"]);
  assert.ok(h.visible.every((r) => r.price === 0));
  assert.equal(h.db.rows[3].price, 3);
});
test("unchecked is a valid explicit bulk value", () => {
  const h = setup();
  h.click({ arsRow: "r1" });
  h.change("checked");
  h.pick({ arsBool: "0" });
  h.pick({ arsApply: "" });
  assert.equal(h.db.rows[1].checked, false);
  assert.equal(h.db.rows[2].checked, true);
});
test("dates and required statuses use a picker draft without changing options", () => {
  const h = setup();
  h.click({ arsRow: "r1" });
  h.change("status");
  h.choose("");
  assert.equal(h.apply.disabled, true);
  h.choose("Done");
  assert.equal(h.db.rows[1].status, undefined);
  h.change("due");
  h.choose("2027-01-03T11:00");
  h.pick({ arsApply: "" });
  assert.equal(h.db.rows[1].due, "2027-01-03T11:00");
  assert.equal(h.db.rows[1].status, undefined);
});
test("multi-select add, remove, replace and explicit clearing retain independent arrays", () => {
  for (const [mode, expected] of [
    ["add", ["A", "B"]],
    ["remove", ["A"]],
    ["set", ["B"]],
    ["clear", []],
  ]) {
    const h = setup();
    h.click({ arsRow: "r2" });
    h.click({ arsRow: "r4" });
    h.change("tags");
    if (mode === "clear") h.pick({ arsEmpty: "" });
    else {
      h.pick({ arsMode: mode });
      h.choose([]);
      assert.equal(h.apply.disabled, true);
      h.choose(["B"]);
    }
    h.pick({ arsApply: "" });
    assert.deepEqual([...h.db.rows[2].tags], expected);
    assert.notEqual(h.db.rows[2].tags, h.db.rows[4].tags);
  }
});
test("only unrestricted editors can delete, and only after explicit confirmation", () => {
  for (const options of [{ ro: true }, { schemaLocked: true }]) {
    const h = setup(options);
    h.click({ arsRow: "r1" });
    h.click({ arsDelete: "" });
    if (options.ro) {
      h.click({ arsEdit: "" });
      assert.doesNotMatch(h.dock.innerHTML, /data-ars-edit/);
    }
    assert.equal(h.menu, "");
    assert.equal(h.changes.length, 0);
  }
  const h = setup();
  h.click({ arsRow: "r1" });
  h.click({ arsRow: "r2" });
  h.click({ arsDelete: "" });
  assert.match(h.menu, /2 fiches/);
  h.pick({ arsCancel: "" });
  assert.equal(h.db.rows.length, 110);
  h.click({ arsDelete: "" });
  h.pick({ arsConfirm: "" });
  assert.equal(h.db.rows.length, 108);
  assert.deepEqual(
    h.db.rows.slice(0, 2).map((r) => r.id),
    ["r0", "r3"],
  );
  assert.deepEqual(h.changes, ["save", "draw"]);
});
test("stale selections do not mutate replacement records", () => {
  const h = setup();
  h.click({ arsRow: "r1" });
  h.click({ arsDelete: "" });
  h.db.rows[1] = { ...h.db.rows[1], title: "Replacement" };
  h.pick({ arsConfirm: "" });
  assert.equal(h.changes.length, 0);
  assert.equal(h.db.rows[1].title, "Replacement");
});
