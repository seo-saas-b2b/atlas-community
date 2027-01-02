(() => {
  "use strict";
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
  // All coordinates use the layout viewport, including while the on-screen
  // keyboard is open or the user is zoomed in. The menu scrolls within the
  // available space instead of moving its first action past the trigger.
  function position(
    surface,
    anchor,
    { alignRight = false, point = null, gap = 5, maxHeight = Infinity } = {},
  ) {
    const rect = anchor.getBoundingClientRect?.() || anchor;
    const vv = window.visualViewport;
    const x = vv?.offsetLeft || 0,
      y = vv?.offsetTop || 0;
    const w = vv?.width || window.innerWidth;
    const h = vv?.height || window.innerHeight;
    const edge = 8;
    const width = Math.max(0, w - edge * 2);
    const height = Math.max(0, h - edge * 2);
    const left = x + edge,
      top = y + edge,
      end = top + height;
    const lower = clamp(point?.y ?? rect.bottom + gap, top, end);
    const upper = clamp((point?.y ?? rect.top) - gap, top, end);
    const below = end - lower;
    const above = upper - top;
    const style = surface.style;
    style.margin = "0";
    style.right = style.bottom = "auto";
    style.maxWidth = width + "px";
    style.setProperty("--atlas-menu-width", width + "px");
    // Compact menus open below even near the middle of the screen. Larger
    // menus prefer a usable list below, then flip when the top has more room.
    const flip =
      above > below &&
      below < Math.min(256, maxHeight) &&
      Math.max(surface.scrollHeight, surface.offsetHeight) > below;
    const room = flip ? above : below;
    // A very tall trigger or a short keyboard viewport can cover both sides.
    // In that case preserve enough room for at least two touch controls.
    // Keep some of the page visible behind a long list on a phone.
    const limit = Math.max(320, Math.floor(h * 0.75));
    style.maxHeight = Math.min(height, maxHeight, limit, Math.max(96, room)) + "px";
    const sw = surface.offsetWidth,
      sh = surface.offsetHeight;
    const preferred = point?.x ?? (alignRight ? rect.right - sw : rect.left);
    style.left = clamp(preferred, left, left + width - sw) + "px";
    style.top = clamp(flip ? upper - sh : lower, top, end - sh) + "px";
    return flip ? "above" : "below";
  }
  window.AtlasDropdown = Object.freeze({ position });
})();
