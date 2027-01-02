import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const js = readFileSync(new URL("./ui/dropdown.js", import.meta.url), "utf8");

function setup({ width = 336, height = 800, viewport } = {}) {
  const window = {
    innerWidth: 1024,
    innerHeight: 768,
    visualViewport: viewport,
  };
  runInNewContext(js, { window });
  const style = {
    setProperty(name, value) {
      this[name] = value;
    },
  };
  const surface = {
    style,
    get offsetWidth() {
      return Math.min(parseFloat(style.maxWidth), width);
    },
    get offsetHeight() {
      return Math.min(parseFloat(style.maxHeight) || Infinity, height);
    },
    scrollHeight: height,
  };
  return {
    style,
    surface,
    window,
    place: (rect, options) =>
      window.AtlasDropdown.position(surface, rect, options),
  };
}
const header = { top: 10, bottom: 42, left: 954, right: 986 };
test("Page menu stays just below its launcher, aligned to the trailing edge", () => {
  const { style, place } = setup();
  assert.equal(
    place({ getBoundingClientRect: () => header }, { alignRight: true }),
    "below",
  );
  assert.equal(style.left, "650px");
  assert.equal(style.top, "47px");
  assert.equal(style.maxHeight, "576px");
  assert.equal(style.bottom, "auto");
});
test("A long list scrolls in the space below the button instead of covering it", () => {
  const { style, place } = setup({ viewport: { width: 320, height: 640 } });
  assert.equal(place({ left: 12, right: 132, top: 210, bottom: 256 }), "below");
  assert.equal(style.left, "8px");
  assert.equal(style.maxWidth, "304px");
  assert.equal(style.top, "261px");
  assert.equal(style.maxHeight, "371px");
});
test("Short lists still open below. Near the bottom only a larger list flips above", () => {
  const button = { left: 16, right: 48, top: 540, bottom: 582 };
  const small = setup({ height: 145 });
  assert.equal(small.place(button), "below");
  assert.equal(small.style.top, "587px");
  const long = setup({ height: 780 });
  assert.equal(long.place(button, { maxHeight: 440 }), "above");
  assert.equal(long.style.top, "95px");
  assert.equal(long.style.maxHeight, "440px");
});
test("Dropdown follows a zoomed and offset visual viewport as the keyboard opens", () => {
  const viewport = { offsetLeft: 22, offsetTop: 140, width: 312, height: 390 };
  const { style, place } = setup({ viewport });
  const rect = { left: 80, right: 150, top: 238, bottom: 280 };
  assert.equal(place(rect), "below");
  assert.equal(style.left, "30px");
  assert.equal(style.top, "285px");
  Object.assign(viewport, { height: 168, offsetTop: 124 });
  assert.equal(place(rect), "above");
  assert.equal(style.top, "132px");
  assert.equal(style.maxHeight, "101px");
});
test("A right-click menu respects the pointer and the viewport", () => {
  const { style, place } = setup({ width: 230, height: 145 });
  assert.equal(place(header, { point: { x: 930, y: 720 } }), "above");
  assert.equal(style.top, "570px");
  assert.equal(style.left, "786px");
});
