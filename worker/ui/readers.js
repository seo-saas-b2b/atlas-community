(() => {
  "use strict";
  const t = (key, ...args) => window.AtlasI18n.t(key, ...args);
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (label, svg, handler) => {
    const b = el("button", "ar-action");
    b.type = "button";
    b.setAttribute("aria-label", label);
    b.title = label;
    b.innerHTML = svg;
    b.onclick = handler;
    return b;
  };
  const relative = (ts, now) => {
    const elapsed = Math.max(0, now - ts);
    if (elapsed < 60000) return t("À l’instant");
    const unit =
      elapsed < 3600000 ? "minute" : elapsed < 86400000 ? "hour" : "day";
    const scale = { minute: 60000, hour: 3600000, day: 86400000 }[unit];
    return new Intl.RelativeTimeFormat(window.AtlasI18n.locale, {
      numeric: "auto",
    }).format(-Math.floor(elapsed / scale), unit);
  };
  function timestamp(ts) {
    const date = new Date(ts);
    const node = el(
      "time",
      "",
      date.toLocaleString(window.AtlasI18n.locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }),
    );
    node.dateTime = date.toISOString();
    node.title = date.toLocaleString(window.AtlasI18n.locale, {
      dateStyle: "full",
      timeStyle: "long",
    });
    return node;
  }
  const visits = (count) =>
    count === 1 ? t("1 visite") : t("{0} visites", count);
  const viewers = (count) =>
    count === 1 ? t("1 lecteur") : t("{0} lecteurs", count);
  const fullName = (r) => r.name || t("Lecteur");
  function avatar(r) {
    const name = fullName(r);
    const initials = name
      .split(/\s+/)
      .slice(0, 2)
      .map((s) => Array.from(s)[0])
      .join("")
      .toUpperCase();
    const x = el("span", "ar-avatar", initials || "?");
    const tone = Array.from(r.id || name).reduce(
      (a, c) => (a * 31 + c.codePointAt(0)) % 360,
      111,
    );
    x.style.backgroundColor = "hsl(" + tone + " 38% 40%)";
    x.setAttribute("aria-hidden", "true");
    return x;
  }
  function attach({ host, pageId, rowId, workspace, api, ico }) {
    const target = { id: workspace.id, pageId, ...(rowId ? { rowId } : {}) };
    const title = t(
      rowId ? "Consultations de la fiche" : "Consultations de la page",
    );
    const eye = ico("eye", 17);
    const trigger = button(t("Historique des consultations"), eye, open);
    trigger.className = "ar-seen";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    host.insertBefore(
      trigger,
      host.querySelector(
        ".rc-nav, .atlas-version + button, [data-a=share], [data-a=discussion], [data-a=more]",
      ) || null,
    );
    const life = new AbortController();
    const valid = () => !life.signal.aborted && trigger.isConnected;
    let timer,
      dialog,
      body,
      data,
      loading = false,
      marked = false,
      attempts = 0,
      error = false;
    function badge() {
      if (!data?.readers.length) {
        trigger.innerHTML = eye;
        trigger.title = t("Historique des consultations");
        return;
      }
      trigger.replaceChildren(...data.readers.slice(0, 2).map(avatar));
      if (data.total > 2)
        trigger.append(el("span", "ar-more", "+" + (data.total - 2)));
      trigger.title =
        title +
        "\n" +
        data.readers
          .slice(0, 3)
          .map((r) => fullName(r) + " · " + timestamp(r.last).textContent)
          .join("\n");
    }
    function reader(r) {
      const row = el("details", "ar-row");
      const summary = el("summary");
      const info = el("span", "ar-name");
      info.append(el("strong", "", fullName(r)), timestamp(r.last));
      summary.append(
        avatar(r),
        info,
        el("small", "ar-rel", relative(r.last, data.now)),
      );
      const more = el("div", "ar-extra");
      more.append(
        el("span", "", t("Première consultation")),
        timestamp(r.first),
        el("span", "", t("Dernière consultation")),
        timestamp(r.last),
        el("strong", "", visits(r.count)),
      );
      row.append(summary, more);
      return row;
    }
    function paint() {
      if (!dialog?.open) return;
      const scroll = body.scrollTop;
      body.replaceChildren();
      body.setAttribute("aria-busy", String(loading));
      if (error) {
        body.append(el("p", "ar-note", t("Consultations indisponibles.")));
        const retry = button(t("Actualiser"), "", () => load());
        retry.textContent = t("Actualiser");
        body.append(retry);
        return;
      }
      if (!data) {
        body.append(el("p", "ar-note", t("Chargement des consultations…")));
        return;
      }
      const caption = el("div", "ar-count");
      caption.append(
        el("strong", "", viewers(data.total)),
        el("span", "", visits(data.views)),
      );
      if (data.canList) body.append(caption);
      else
        body.append(
          el(
            "p",
            "ar-note",
            t("Vous ne voyez ici que vos propres consultations."),
          ),
        );
      if (data.readers.length) body.append(...data.readers.map(reader));
      else
        body.append(el("p", "ar-note", t("Aucune consultation enregistrée.")));
      if (data.nextOffset != null) {
        const more = button(t("Afficher les lecteurs suivants"), "", () =>
          load(data.nextOffset),
        );
        more.textContent = more.title;
        body.append(more);
      }
      body.append(
        el(
          "p",
          "ar-note",
          t("Les visites à moins de 30 min d’intervalle sont regroupées."),
        ),
      );
      const prefs = el("div", "ar-foot");
      const label = el("label", "", t("Enregistrer mes consultations"));
      const input = el("input");
      input.type = "checkbox";
      input.checked = data.tracking;
      input.disabled = loading;
      input.onchange = async () => {
        if (
          !input.checked &&
          !window.confirm(
            t(
              "Désactiver et effacer toutes vos consultations dans cet espace ?",
            ),
          )
        ) {
          input.checked = true;
          return;
        }
        input.disabled = true;
        loading = true;
        try {
          await api("readerPrivacy", {
            id: workspace.id,
            tracking: input.checked,
          });
          if (!valid()) return;
          marked = !input.checked;
          window.dispatchEvent(
            new CustomEvent("atlas-privacy", {
              detail: { workspace: workspace.id, trigger },
            }),
          );
          loading = false;
          await load();
        } catch {
          loading = false;
          error = true;
          paint();
        }
      };
      label.append(input);
      prefs.append(
        label,
        el(
          "small",
          "",
          t("Visible par les membres ayant un accès complet à cette page."),
        ),
      );
      body.append(prefs);
      body.scrollTop = scroll;
    }
    async function load(offset = 0) {
      if (!valid() || loading) return;
      clearTimeout(timer);
      error = false;
      loading = true;
      const mark = !marked && !document.hidden;
      if (dialog?.open && !data) paint();
      try {
        const result = await api(mark ? "seen" : "readers", {
          ...target,
          offset,
          limit: dialog?.open ? 50 : 3,
        });
        if (!valid()) return;
        if (!result || !Array.isArray(result.readers)) throw Error();
        if (mark) marked = true;
        if (offset && data) {
          result.readers = [
            ...new Map(
              [...data.readers, ...result.readers].map((r) => [r.id, r]),
            ).values(),
          ];
        }
        data = result;
        badge();
      } catch {
        error = true;
        data = null;
        badge();
        if (valid() && !marked && ++attempts < 3 && !dialog?.open)
          timer = setTimeout(() => load(), 1600 * attempts);
      } finally {
        loading = false;
        if (valid()) {
          paint();
          place();
        }
      }
    }
    function close() {
      if (dialog?.open) dialog.close();
      dialog?.remove();
      dialog = null;
      trigger.setAttribute("aria-expanded", "false");
    }
    function place() {
      if (dialog?.open && trigger.isConnected) {
        window.AtlasDropdown.position(dialog, trigger, {
          alignRight: true,
          gap: 6,
          maxHeight: 610,
        });
      }
    }
    for (const viewport of [window, window.visualViewport])
      viewport?.addEventListener("resize", place, { signal: life.signal });
    window.visualViewport?.addEventListener("scroll", place, {
      signal: life.signal,
    });
    function open() {
      if (!valid() || dialog?.open) return;
      dialog = el("dialog", "ar-panel");
      dialog.setAttribute("aria-label", title);
      const head = el("div", "ar-head");
      head.append(
        el("strong", "", title),
        button(t("Actualiser les consultations"), ico("refresh", 16), () =>
          load(),
        ),
        button(t("Fermer l’historique"), ico("close", 16), close),
      );
      body = el("div", "ar-body");
      dialog.append(head, body);
      document.body.append(dialog);
      dialog.oncancel = (e) => {
        e.preventDefault();
        close();
      };
      dialog.onclick = (e) => {
        if (e.target === dialog) close();
      };
      dialog.onkeydown = (e) => e.stopPropagation();
      trigger.setAttribute("aria-expanded", "true");
      dialog.showModal();
      paint();
      place();
      load();
    }
    function schedule() {
      clearTimeout(timer);
      if (!document.hidden && !marked) timer = setTimeout(() => load(), 520);
    }
    document.addEventListener("visibilitychange", schedule, {
      signal: life.signal,
    });
    window.addEventListener(
      "atlas-privacy",
      (e) => {
        if (
          e.detail.workspace === workspace.id &&
          e.detail.trigger !== trigger &&
          valid()
        ) {
          data = null;
          badge();
          marked = true;
          load();
        }
      },
      { signal: life.signal },
    );
    schedule();
    return () => {
      life.abort();
      clearTimeout(timer);
      close();
      trigger.remove();
    };
  }
  window.AtlasReaders = { attach };
})();
