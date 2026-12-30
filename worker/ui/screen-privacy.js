// Cover already-loaded content while the document is hidden. Recheck the
// authenticated account before revealing a restored page. Preserve drafts on
// connection failure and let the user retry from the same document.
(() => {
  "use strict";
  window.AtlasScreenPrivacy = ({ identity, validate, exit }) => {
    const html = document.documentElement;
    const cover = document.createElement("dialog");
    cover.id = "atlas-privacy-cover";
    cover.setAttribute("aria-label", "Atlas");
    const logo = document.createElement("strong");
    logo.textContent = "Atlas";
    const retry = document.createElement("button");
    retry.className = "act";
    retry.type = "button";
    retry.hidden = true;
    cover.append(logo, retry);
    cover.addEventListener("cancel", (e) => e.preventDefault());
    cover.addEventListener("keydown", (e) => e.stopPropagation());
    let generation = 0;
    function hide() {
      generation++;
      html.setAttribute("data-atlas-covered", "");
      if (!cover.isConnected) document.body.append(cover);
      if (!cover.open) cover.showModal();
    }
    async function resume() {
      if (document.hidden || !cover.open) return;
      const attempt = ++generation;
      retry.hidden = true;
      try {
        const current = await validate();
        if (document.hidden || generation !== attempt) return;
        if (!current || current !== identity) return exit();
        cover.close();
        html.removeAttribute("data-atlas-covered");
      } catch {
        if (generation !== attempt || !cover.isConnected) return;
        retry.textContent =
          {
            fr: "Vérifier la connexion et réessayer",
            es: "Comprobar conexión y reintentar",
          }[html.lang] || "Check connection and retry";
        retry.hidden = false;
      }
    }
    retry.onclick = resume;
    document.addEventListener("visibilitychange", () =>
      document.hidden ? hide() : resume(),
    );
    window.addEventListener("online", resume);
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", (e) => {
      if (e.persisted) {
        hide();
        resume();
      }
    });
    if (document.hidden) hide();
  };
})();
