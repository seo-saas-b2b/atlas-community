// English is the product default, independent of browser language.
// The server's account preference wins over the cached language on sign-in.
(() => {
  "use strict";
  const languages = Object.freeze({
    en: "English",
    fr: "Français",
    es: "Español",
  });
  const locales = { en: "en-GB", fr: "fr-FR", es: "es-ES" };
  const messages = new Map();
  let active = "en";
  const valid = (code) =>
    typeof code === "string" && Object.hasOwn(languages, code);
  function use(code, cache = true) {
    active = valid(code) ? code : "en";
    document.documentElement.lang = active;
    if (cache)
      try {
        localStorage.setItem("atlas.language", active);
      } catch {}
  }
  try {
    use(localStorage.getItem("atlas.language"), false);
  } catch {
    use("en", false);
  }
  function register(entries) {
    for (const [key, translations] of Object.entries(entries))
      messages.set(key, translations);
  }
  function t(key, ...args) {
    if (typeof key !== "string") return key;
    const pair = active === "fr" ? undefined : messages.get(key);
    const value = pair?.[active === "es" ? 1 : 0] ?? key;
    return args.length
      ? value.replace(/\{(\d+)\}/g, (token, index) => args[index] ?? token)
      : value;
  }
  // The defaults are stored as historical IDs. Never translate a user-created
  // option or the actual choices in a Notion catalog.
  const aliases = {
    status: {
      "À faire": ["To do", "Por hacer"],
      "En cours": ["In progress", "En curso"],
      "En revue": ["In review", "En revisión"],
      Terminé: ["Done", "Completado"],
      "Sans statut": ["No status", "Sin estado"],
    },
    priority: {
      Haute: ["High", "Alta"],
      Moyenne: ["Medium", "Media"],
      Basse: ["Low", "Baja"],
      "Non définie": ["No priority", "Sin prioridad"],
    },
  };
  function label(db, key, value) {
    if (
      active === "fr" ||
      !Object.hasOwn(aliases, key) ||
      !Object.hasOwn(aliases[key], value)
    )
      return value;
    if (
      db?.fieldAliases?.[key] &&
      value !== "Sans statut" &&
      value !== "Non définie"
    )
      return value;
    return aliases[key][value][active === "es" ? 1 : 0];
  }
  function error(message) {
    if (message === "Failed to fetch" || message === "Load failed")
      return t(
        "Impossible de se connecter. Vérifiez votre connexion Internet.",
      );
    if (/^Gemini indisponible \(\d+\)$/.test(message))
      return t("Gemini indisponible ({0})", message.match(/\d+/)[0]);
    return t(message || "Service indisponible");
  }
  window.AtlasI18n = Object.freeze({
    languages,
    valid,
    use,
    register,
    t,
    label,
    error,
    get lang() {
      return active;
    },
    get locale() {
      return locales[active];
    },
  });
})();
