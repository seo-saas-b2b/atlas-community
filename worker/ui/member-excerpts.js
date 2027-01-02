"use strict";
window.AtlasExcerpts = {
  open({ api, box, modal, esc, tr, wid, current }) {
    box(tr("Colonnes partagées"), '<section class="excerpts"></section>');
    const host = modal.querySelector(".excerpts");
    const names = {
      title: "Titre",
      status: "Statut",
      priority: "Priorité",
      assignee: "Responsable",
      due: "Échéance",
    };
    const display = (value) =>
      esc(Array.isArray(value) ? value.join(", ") : (value ?? ""));
    const button = (attr, label) =>
      '<button type="button" ' + attr + ">" + esc(label) + "</button>";
    const back = button("data-excerpt-back", tr("Retour"));
    let turn = 0,
      active = null,
      offset = 0,
      timer,
      lastOutput = "";
    const alive = () => modal.open && host.isConnected && current();
    const dispose = () => {
      ++turn;
      clearTimeout(timer);
      active = null;
      lastOutput = "";
      host.replaceChildren();
      host.onclick = null;
      document.removeEventListener("visibilitychange", onHide);
      window.removeEventListener("pagehide", dispose);
      modal.removeEventListener("close", dispose);
      observer.disconnect();
    };
    const onHide = () => {
      if (document.hidden) {
        if (host.isConnected && modal.open) modal.close();
        dispose();
      }
    };
    const observer = new MutationObserver(() => {
      if (!host.isConnected) dispose();
    });
    observer.observe(modal, { childList: true });
    document.addEventListener("visibilitychange", onHide);
    window.addEventListener("pagehide", dispose);
    modal.addEventListener("close", dispose);
    async function load(hash = null, start = 0, refresh = false) {
      if (!alive()) return dispose();
      const request = ++turn;
      active = hash;
      offset = start;
      clearTimeout(timer);
      if (!refresh)
        host.innerHTML = '<p role="status">' + esc(tr("Chargement…")) + "</p>";
      try {
        const result = hash
          ? await api("columnMemberRead", { id: wid, hash, offset: start })
          : await api("columnMemberList", { id: wid });
        if (request !== turn) return;
        if (!alive()) return dispose();
        if (!hash) {
          host.innerHTML =
            result.items
              .map((item) =>
                button(
                  'data-excerpt-id="' + esc(item.hash) + '"',
                  item.title || tr("Sans titre"),
                ),
              )
              .join("") ||
            "<p>" + esc(tr("Aucune colonne partagée avec vous.")) + "</p>";
          return;
        }
        const title = esc(result.title || tr("Sans titre"));
        const headers = result.fields
          .map(
            (f) =>
              '<th scope="col">' +
              esc(
                Object.hasOwn(names, f.id) ? tr(names[f.id]) : f.name || f.id,
              ) +
              "</th>",
          )
          .join("");
        const rows = result.rows
          .map(
            (row) =>
              "<tr>" +
              row.map((value) => "<td>" + display(value) + "</td>").join("") +
              "</tr>",
          )
          .join("");
        const output =
          "<header>" +
          back +
          "<strong>" +
          title +
          "</strong><small>" +
          esc(tr("Lecture seule")) +
          "</small></header>" +
          (rows
            ? '<div class="excerpt-scroll" tabindex="0"><table class="excerpt-table" aria-label="' +
              title +
              '"><thead><tr>' +
              headers +
              "</tr></thead><tbody>" +
              rows +
              "</tbody></table></div>"
            : "<p>" + esc(tr("Aucune ligne active.")) + "</p>") +
          "<footer>" +
          (start ? button("data-excerpt-prev", tr("Lignes précédentes")) : "") +
          (result.more
            ? button("data-excerpt-next", tr("Lignes suivantes"))
            : "") +
          "</footer>";
        if (!refresh || lastOutput !== output) {
          lastOutput = output;
          const old = refresh && host.querySelector(".excerpt-scroll");
          const x = old?.scrollLeft,
            y = old?.scrollTop;
          host.innerHTML = output;
          if (old) host.querySelector(".excerpt-scroll")?.scrollTo(x, y);
        }
        timer = setTimeout(
          () => load(hash, start, true),
          Math.min(60000, Math.max(1000, result.expires - Date.now())),
        );
      } catch {
        if (request !== turn) return;
        if (!alive()) return dispose();
        lastOutput = "";
        host.innerHTML =
          back + '<p role="alert">' + esc(tr("Extrait indisponible.")) + "</p>";
      }
    }
    host.onclick = (e) => {
      const btn = e.target.closest("button");
      if (!btn) return;
      if (btn.hasAttribute("data-excerpt-id"))
        return load(btn.dataset.excerptId);
      if (btn.hasAttribute("data-excerpt-next"))
        return load(active, offset + 25);
      if (btn.hasAttribute("data-excerpt-prev"))
        return load(active, Math.max(0, offset - 25));
      if (btn.hasAttribute("data-excerpt-back")) return load();
    };
    return load();
  },
};
