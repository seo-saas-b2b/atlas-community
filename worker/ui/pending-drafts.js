// Session-only. Read the current projection on demand, never persist a workspace
// or a draft key in local storage. The existing encrypted note reader can open
// a copy on another device without applying a patch to a newer workspace.
(() => {
  "use strict";
  const t = window.AtlasI18n.t;
  window.AtlasI18n.register({
    "Réessayer l’enregistrement": ["Retry save", "Reintentar guardado"],
    "Copie chiffrée": ["Encrypted copy", "Copia cifrada"],
    "Aucune page en attente": ["No pending pages", "No hay páginas pendientes"],
    "Fiches modifiées uniquement": [
      "Changed records only",
      "Solo registros modificados",
    ],
    "Page entière": ["Whole page", "Página completa"],
    "Base entière": ["Whole database", "Base completa"],
    "La copie contient le texte et un fichier JSON. Les médias restent sur le serveur.":
      [
        "Each copy includes text and a JSON file. Media stays on the server.",
        "Cada copia incluye texto y un archivo JSON. Los medios quedan en el servidor.",
      ],
    "Conservez la clé séparément. Dans le coffre chiffré, importez la copie avec sa clé pour récupérer le texte sans remplacer la page.":
      [
        "Keep the key separate. In Encrypted vault, import the copy with its key to recover your text without replacing the page.",
        "Guarda la clave por separado. Importa la copia con su clave en Bóveda cifrada para recuperar el texto sin reemplazar la página.",
      ],
    "Clé de cette copie": ["One-copy key", "Clave de esta copia"],
    "Afficher la clé": ["Show key", "Mostrar clave"],
    "Masquer la clé": ["Hide key", "Ocultar clave"],
    "Télécharger la copie chiffrée": [
      "Download encrypted copy",
      "Descargar copia cifrada",
    ],
    "Copie trop grande pour le coffre (1 Mio). Gardez cette page ouverte et réessayez l’enregistrement.":
      [
        "This copy exceeds the vault limit (1 MiB). Keep this page open and retry saving.",
        "Esta copia supera el límite de la bóveda (1 MiB). Mantén la página abierta y reintenta guardar.",
      ],
    "Chiffrement indisponible. Gardez cette page ouverte.": [
      "Encryption unavailable. Keep this page open.",
      "Cifrado no disponible. Mantén la página abierta.",
    ],
  });
  // Do not copy unchanged database rows when the only changes are in records.
  function entries(pages, baseline) {
    const items = [];
    for (const page of pages) {
      const previous = baseline.get(page.id);
      if (JSON.stringify(page) === previous) continue;
      const label = page.title || t("Sans titre");
      const rows = page.db?.rows;
      if (previous && Array.isArray(rows)) {
        const before = JSON.parse(previous);
        const old = before.db?.rows;
        const shell = (p) =>
          JSON.stringify({ ...p, db: { ...p.db, rows: [] } });
        if (
          Array.isArray(old) &&
          old.length === rows.length &&
          rows.every((row, i) => row.id && row.id === old[i].id) &&
          shell(before) === shell(page)
        ) {
          const changed = rows.filter(
            (r, i) => JSON.stringify(r) !== JSON.stringify(old[i]),
          );
          if (changed.length) {
            items.push({
              label,
              kind: "Fiches modifiées uniquement",
              data: { pageId: page.id, rows: changed },
            });
            continue;
          }
        }
      }
      items.push({
        label,
        kind: page.db ? "Base entière" : "Page entière",
        data: { page },
      });
    }
    return items;
  }
  async function pack(item) {
    const cryptoBox = window.AtlasVaultCrypto;
    const json = JSON.stringify(item.data);
    if (json.length > cryptoBox.limit) throw Error("size");
    const bytes = new TextEncoder().encode(json);
    if (bytes.length > 786432) throw Error("size");
    const data = cryptoBox.encode(bytes);
    const page = item.data.page;
    const rows = item.data.rows || page?.db?.rows || [];
    const body = [
      page?.desc,
      page?.html ? window.rowContentText(page.html, true) : page?.sourceText,
    ];
    for (const r of rows)
      body.push(
        r.title,
        r.notesHTML ? window.rowContentText(r.notesHTML, true) : r.notes,
      );
    return cryptoBox.pack({
      title: item.label.slice(0, 200),
      body: body.filter(Boolean).join("\n\n"),
      files: [{ name: "atlas-draft.json", data }],
    });
  }
  function open({ pages, baseline, box, modal, esc, retry }) {
    const items = entries(pages, baseline);
    const title = t("Modifications en attente");
    box(
      title,
      `<section class="draft-panel">
      <button class="act blue" type="button" data-retry>${t("Réessayer l’enregistrement")}</button>
      <p>${t(items.length ? "La copie contient le texte et un fichier JSON. Les médias restent sur le serveur." : "Aucune page en attente")}</p>
      ${items
        .map(
          (
            item,
            i,
          ) => `<div class="line"><div><strong>${esc(item.label)}</strong><small>${t(item.kind)}</small></div>
      <button class="act" type="button" data-draft="${i}">${t("Copie chiffrée")}</button></div>`,
        )
        .join("")}
      <p class="error" role="alert"></p></section>`,
    );
    const root = modal.querySelector(".draft-panel");
    const active = () => root.isConnected && modal.open;
    root.querySelector("[data-retry]").onclick = async (e) => {
      const button = e.currentTarget;
      button.disabled = true;
      try {
        if ((await retry()) && active()) modal.close();
      } finally {
        button.disabled = false;
      }
    };
    for (const button of root.querySelectorAll("[data-draft]")) {
      button.onclick = async () => {
        button.disabled = true;
        try {
          const copy = await pack(items[Number(button.dataset.draft)]);
          if (!active() || document.hidden) return;
          box(
            t("Copie chiffrée"),
            `<section class="draft-panel">
            <p>${t("Conservez la clé séparément. Dans le coffre chiffré, importez la copie avec sa clé pour récupérer le texte sans remplacer la page.")}</p>
            <button class="act" type="button" data-reveal aria-expanded="false">${t("Afficher la clé")}</button>
            <input aria-label="${t("Clé de cette copie")}" hidden readonly autocomplete="off" spellcheck="false" id="draft-key">
            <button class="act blue" type="button" data-download>${t("Télécharger la copie chiffrée")}</button></section>`,
          );
          const field = modal.querySelector("#draft-key");
          const download = modal.querySelector("[data-download]");
          const reveal = modal.querySelector("[data-reveal]");
          const lifecycle = new AbortController();
          let timer;
          function show(visible) {
            clearTimeout(timer);
            field.value = visible ? copy.code : "";
            field.hidden = !visible;
            reveal.textContent = t(
              visible ? "Masquer la clé" : "Afficher la clé",
            );
            reveal.setAttribute("aria-expanded", String(visible));
            if (visible) timer = setTimeout(() => show(false), 30000);
          }
          reveal.onclick = () => show(field.hidden);
          document.addEventListener(
            "visibilitychange",
            () => {
              if (document.hidden) show(false);
            },
            { signal: lifecycle.signal },
          );
          field.onclick = () => field.select();
          download.onclick = () => {
            const link = document.createElement("a");
            link.download = "atlas-draft.atlas-note";
            const url = URL.createObjectURL(
              new Blob([copy.packet], { type: "application/octet-stream" }),
            );
            link.href = url;
            link.click();
            setTimeout(() => URL.revokeObjectURL(url), 30000);
          };
          const discard = () => {
            show(false);
            copy.code = copy.packet = "";
            reveal.onclick = null;
            download.onclick = null;
            download.disabled = true;
            observer.disconnect();
            lifecycle.abort();
          };
          const observer = new MutationObserver(() => {
            if (!field.isConnected || !modal.open) discard();
          });
          observer.observe(modal, {
            childList: true,
            attributes: true,
            attributeFilter: ["open"],
          });
          for (const event of ["pagehide", "atlas-session-end"])
            window.addEventListener(event, discard, {
              signal: lifecycle.signal,
            });
        } catch (error) {
          if (active())
            root.querySelector(".error").textContent = t(
              error.message === "size"
                ? "Copie trop grande pour le coffre (1 Mio). Gardez cette page ouverte et réessayez l’enregistrement."
                : "Chiffrement indisponible. Gardez cette page ouverte.",
            );
        } finally {
          button.disabled = false;
        }
      };
    }
  }
  window.AtlasDrafts = { entries, pack, open };
})();
