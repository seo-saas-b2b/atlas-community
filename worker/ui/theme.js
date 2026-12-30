(() => {
  const preferred = matchMedia("(prefers-color-scheme: dark)");
  const root = document.documentElement;
  function apply(mode) {
    const next = ["light", "dark"].includes(mode) ? mode : "system";
    const palette =
      next === "system" ? (preferred.matches ? "dark" : "light") : next;
    root.dataset.appearance = next;
    root.dataset.theme = palette;
    root.style.colorScheme = palette;
    const meta = document.querySelector("meta[name=theme-color]");
    if (meta) meta.content = palette === "dark" ? "#191a1c" : "#ffffff";
  }
  window.chooseTheme = (mode) => {
    apply(mode);
    try {
      localStorage.setItem("atlas.appearance", root.dataset.appearance);
    } catch {}
  };
  let initial = "system";
  try {
    initial = localStorage.getItem("atlas.appearance") || initial;
  } catch {}
  apply(initial);
  preferred.addEventListener("change", () => apply(root.dataset.appearance));
  window.addEventListener("storage", (e) => {
    if (e.key === "atlas.appearance") apply(e.newValue);
  });
})();
