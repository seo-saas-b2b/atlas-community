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
    let generation = 0,
      channel,
      title;
    const listeners = new AbortController();
    const { signal } = listeners;
    // Keep late workspace refreshes from putting page names back in the
    // tab strip while the editor is covered or waiting for the network.
    const concealTitle = () => {
      if (document.title !== "Atlas") {
        title = document.title;
        document.title = "Atlas";
      }
    };
    const observer = new MutationObserver(concealTitle);
    function hide() {
      if (signal.aborted) return;
      generation++;
      html.setAttribute("data-atlas-covered", "");
      concealTitle();
      observer.observe(document.head, {
        childList: true,
        subtree: true,
        characterData: true,
      });
      if (!cover.isConnected) document.body.append(cover);
      if (!cover.open) cover.showModal();
    }
    async function resume(background = false) {
      if (signal.aborted || (document.hidden && !background) || !cover.open)
        return;
      const attempt = ++generation;
      retry.hidden = true;
      try {
        const current = await validate();
        if (generation !== attempt) return;
        if (!current || current !== identity) return exit();
        if (document.hidden) return;
        observer.disconnect();
        if (title !== undefined && document.title === "Atlas")
          document.title = title;
        title = undefined;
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
    retry.onclick = () => resume();
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) hide();
        else resume();
      },
      { signal },
    );
    window.addEventListener("online", () => resume(), { signal });
    window.addEventListener("pagehide", hide, { signal });
    window.addEventListener(
      "pageshow",
      (e) => {
        if (e.persisted) {
          hide();
          resume();
        }
      },
      { signal },
    );
    // This is a hint, never a source of identity. Another signed-in tab can
    // notify us without sending any user data or access credentials.
    try {
      channel = new BroadcastChannel("atlas-session");
      channel.onmessage = ({ data }) => {
        if (data !== "recheck" || signal.aborted) return;
        hide();
        resume(true);
      };
    } catch {} // Normal session checks still run without BroadcastChannel.
    if (document.hidden) hide();
    return {
      notify() {
        try {
          channel?.postMessage("recheck");
        } catch {}
      },
      stop() {
        generation++;
        listeners.abort();
        channel?.close();
        observer.disconnect();
        title = undefined;
      },
    };
  };
})();
