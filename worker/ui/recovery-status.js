(() => {
  "use strict";
  const messages = {
    title: [
      "Backup and restore",
      "Sauvegarde et restauration",
      "Copia de seguridad y restauración",
    ],
    about: [
      "Record dates after you verify an external backup or complete an isolated restore drill. Atlas relies on your confirmation.",
      "Notez les dates après avoir vérifié une sauvegarde externe ou effectué un exercice de restauration en environnement isolé. Atlas se fie à votre confirmation.",
      "Registra las fechas tras verificar una copia externa o completar un simulacro de restauración en un entorno aislado. Atlas se basa en tu confirmación.",
    ],
    backup: [
      "Last verified external backup",
      "Dernière sauvegarde externe vérifiée",
      "Última copia externa verificada",
    ],
    drill: [
      "Last completed restore drill",
      "Dernier exercice de restauration terminé",
      "Último simulacro de restauración completado",
    ],
    interval: [
      "Every {days} days",
      "Tous les {days} jours",
      "Cada {days} días",
    ],
    missing: [
      "No date recorded",
      "Aucune date enregistrée",
      "Sin fecha registrada",
    ],
    overdue: ["Overdue", "En retard", "Vencido"],
    current: ["Up to date", "À jour", "Al día"],
    edit: ["Edit date", "Modifier la date", "Editar fecha"],
    record: ["Record date", "Ajouter la date", "Registrar fecha"],
    date: ["Completion date", "Date de réalisation", "Fecha de realización"],
    save: ["Save date", "Enregistrer la date", "Guardar fecha"],
    clear: ["Clear date", "Effacer la date", "Borrar fecha"],
    cleared: ["Date cleared.", "Date effacée.", "Fecha borrada."],
    saved: ["Date saved.", "Date enregistrée.", "Fecha guardada."],
    loading: ["Loading dates…", "Chargement des dates…", "Cargando fechas…"],
    retry: ["Retry", "Réessayer", "Reintentar"],
    unavailable: [
      "Could not load recovery dates.",
      "Impossible de charger les dates de suivi.",
      "No se pudieron cargar las fechas de recuperación.",
    ],
    error: [
      "Could not save the date. Check your connection and retry.",
      "Impossible d’enregistrer la date. Vérifiez votre connexion et réessayez.",
      "No se pudo guardar la fecha. Comprueba tu conexión y vuelve a intentarlo.",
    ],
    conflict: [
      "This date changed in another session. Check the latest date before editing again.",
      "Cette date a changé dans une autre session. Vérifiez la date actuelle avant de réessayer.",
      "La fecha cambió en otra sesión. Revisa la fecha actual antes de volver a editarla.",
    ],
    signIn: [
      "Sign in as the owner to manage recovery dates.",
      "Connectez-vous en tant que propriétaire pour gérer les dates de suivi.",
      "Inicia sesión como propietario para gestionar las fechas de recuperación.",
    ],
  };
  const t = (key) =>
    messages[key][{ en: 0, fr: 1, es: 2 }[window.AtlasI18n?.lang] ?? 0];
  const checks = ["backup", "drill"];

  function mount(section, { post, esc }) {
    const text = (key) => esc(t(key));
    const formatter = new Intl.DateTimeFormat(
      window.AtlasI18n?.locale || "en-GB",
      {
        dateStyle: "medium",
        timeZone: "UTC",
      },
    );
    section.innerHTML = `
      <h3 id="recovery-status-title">${text("title")}</h3>
      <p>${text("about")}</p>
      <div data-recovery-checks></div>
      <p role="status" data-recovery-message></p>
      <button type="button" data-recovery-retry hidden>${text("retry")}</button>`;
    section.setAttribute("aria-labelledby", "recovery-status-title");
    const entries = section.querySelector("[data-recovery-checks]");
    const message = section.querySelector("[data-recovery-message]");
    const retry = section.querySelector("[data-recovery-retry]");
    let data,
      busy = false;
    function announce(key, error = false) {
      message.setAttribute("role", error ? "alert" : "status");
      message.classList.toggle("as-error", error);
      message.textContent = key ? t(key) : "";
    }
    function render(result) {
      const date = /^\d{4}-\d{2}-\d{2}$/;
      if (!date.test(result.today)) throw Error();
      for (const kind of checks) {
        const item = result[kind];
        if (
          !item ||
          !["missing", "overdue", "current"].includes(item.status) ||
          !Number.isInteger(item.intervalDays) ||
          item.intervalDays <= 0 ||
          (item.checkedOn !== null && !date.test(item.checkedOn))
        )
          throw Error();
      }
      data = result;
      entries.innerHTML = checks
        .map((kind) => {
          const { checkedOn, status, intervalDays } = result[kind];
          const displayed = checkedOn
            ? formatter.format(new Date(checkedOn + "T00:00:00Z"))
            : "";
          const id = "recovery-status-" + kind;
          return `<div class="as-recovery-check" data-recovery-check="${kind}">
          <strong id="${id}-label">${text(kind)}</strong>
          <small data-recovery-status="${status}"${status === "current" ? "" : ' class="as-error"'}>${displayed ? esc(displayed) + " · " : ""}${text(status)}</small>
          <small>${esc(t("interval").replace("{days}", String(intervalDays)))}</small>
          <details name="atlas-recovery-check">
            <summary aria-labelledby="${id}-action ${id}-label" id="${id}-action">${text(checkedOn ? "edit" : "record")}</summary>
            <form data-recovery-kind="${kind}">
              <label for="${id}">${text("date")}</label>
              <input id="${id}" type="date" max="${result.today}" value="${checkedOn || ""}" aria-describedby="${id}-label" required>
              <div class="as-actions">
                ${checkedOn ? `<button type="button" class="as-plain" data-recovery-clear>${text("clear")}</button>` : ""}
                <button type="submit" class="as-primary">${text("save")}</button>
              </div>
            </form>
          </details>
        </div>`;
        })
        .join("");
    }
    async function load(conflict = false) {
      retry.hidden = true;
      announce("loading");
      try {
        const result = await post("recovery-status");
        if (!section.isConnected) return;
        render(result);
        announce(conflict ? "conflict" : "", conflict);
      } catch (error) {
        if (!section.isConnected) return;
        entries.replaceChildren();
        announce(error.status === 401 ? "signIn" : "unavailable", true);
        retry.hidden = false;
      }
    }
    async function save(form, date) {
      if (busy || !data) return;
      busy = true;
      const kind = form.dataset.recoveryKind;
      const controls = section.querySelectorAll("form button, form input");
      for (const control of controls) control.disabled = true;
      const moveFocus = () =>
        section
          .querySelector(`[data-recovery-check="${kind}"] summary`)
          ?.focus();
      announce("");
      try {
        const result = await post("recovery-status", {
          kind,
          date,
          previous: data[kind].checkedOn,
        });
        if (!section.isConnected) return;
        const hadFocus = form.contains(document.activeElement);
        render(result);
        if (hadFocus || document.activeElement === document.body) moveFocus();
        announce(date ? "saved" : "cleared");
      } catch (error) {
        if (!section.isConnected) return;
        if (error.status === 409) {
          await load(true);
          if (section.isConnected) moveFocus();
        } else {
          announce(error.status === 401 ? "signIn" : "error", true);
        }
      } finally {
        busy = false;
        for (const control of controls) control.disabled = false;
      }
    }
    entries.addEventListener("submit", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const form = event.target;
      if (form.reportValidity()) save(form, form.querySelector("input").value);
    });
    entries.addEventListener("click", (event) => {
      const clear = event.target.closest("[data-recovery-clear]");
      if (clear) save(clear.form, null);
    });
    retry.addEventListener("click", () => load());
    load();
  }

  window.AtlasRecoveryStatus = { mount };
})();
