// Security settings live outside the normal modal history. Passwords and
// one-time recovery codes must never become part of a page or a saved panel.
(() => {
  "use strict";
  const messages = {
    idle: [
      "Sign out after inactivity",
      "Déconnexion après inactivité",
      "Cerrar sesión por inactividad",
    ],
    idleOff: ["Off", "Désactivée", "Desactivado"],
    idleMax: ["Admin limit", "Limite imposée", "Límite del administrador"],
    idleHint: [
      "Applies to this browser session only. Sign in again after 14 days at most.",
      "Uniquement pour cette session du navigateur. Reconnexion nécessaire après 14 jours au maximum.",
      "Solo para esta sesión del navegador. Tendrás que volver a iniciar sesión tras 14 días como máximo.",
    ],
    idleSaved: [
      "This session’s timeout was updated.",
      "Délai de déconnexion mis à jour pour cette session.",
      "Se actualizó el tiempo de inactividad de esta sesión.",
    ],
    mfa: [
      "Authenticator app",
      "Application d’authentification",
      "Aplicación de autenticación",
    ],
    active: ["Enabled", "Activée", "Activada"],
    setup: [
      "Set up authenticator",
      "Configurer l’application",
      "Configurar la aplicación",
    ],
    disable: [
      "Turn off two-step verification",
      "Désactiver la double authentification",
      "Desactivar la verificación en dos pasos",
    ],
    mfaIntro: [
      "Verify your password to get a private setup key. Then scan it with an authenticator app.",
      "Confirmez votre mot de passe pour obtenir une clé privée à scanner avec votre application.",
      "Confirma tu contraseña para obtener una clave privada y escanéala con la aplicación.",
    ],
    scan: [
      "Scan with your authenticator app or enter the setup key manually. This key expires in ten minutes. Keep it private.",
      "Scannez ce code ou saisissez la clé manuellement. Cette clé expire dans dix minutes. Gardez-la secrète.",
      "Escanea el código o introduce la clave manualmente. La clave caduca en diez minutos. Mantenla en secreto.",
    ],
    setupKey: [
      "Show manual setup key",
      "Afficher la clé de configuration",
      "Mostrar clave de configuración",
    ],
    enable: ["Verify and enable", "Vérifier et activer", "Verificar y activar"],
    otp: [
      "Six-digit app code",
      "Code à six chiffres",
      "Código de seis dígitos",
    ],
    activated: [
      "Two-step verification is on. Save your new recovery code. It replaces any previous code.",
      "La double authentification est activée. Enregistrez votre nouveau code de récupération. Il remplace l’ancien.",
      "Verificación en dos pasos activada. Guarda el nuevo código de recuperación. Sustituye al anterior.",
    ],
    deactivated: [
      "Two-step verification is off.",
      "Double authentification désactivée.",
      "Verificación en dos pasos desactivada.",
    ],
    disableWarning: [
      "Your password alone will allow sign-in. Other owner sessions will end.",
      "Votre mot de passe suffira pour vous connecter. Les autres sessions du propriétaire seront fermées.",
      "Bastará la contraseña para iniciar sesión. Se cerrarán las otras sesiones del propietario.",
    ],
    enableWarning: [
      "Enabling ends other owner sessions and replaces your recovery code.",
      "L’activation ferme vos autres sessions et remplace votre code de récupération.",
      "La activación cierra tus otras sesiones y sustituye tu código de recuperación.",
    ],
    checkOtp: [
      "Check your password and use a fresh six-digit code. Each code works once.",
      "Vérifiez votre mot de passe et utilisez un nouveau code à six chiffres. Chaque code est à usage unique.",
      "Revisa la contraseña y usa un nuevo código de seis dígitos. Cada código funciona una vez.",
    ],
    restart: [
      "Return to Security and refresh before trying again.",
      "Retournez dans Sécurité et actualisez avant de réessayer.",
      "Vuelve a Seguridad y actualiza antes de reintentar.",
    ],
    title: ["Security", "Sécurité", "Seguridad"],
    back: ["Back", "Retour", "Volver"],
    close: ["Close", "Fermer", "Cerrar"],
    cancel: ["Cancel", "Annuler", "Cancelar"],
    waiting: ["Please wait…", "Veuillez patienter…", "Espera…"],
    refresh: [
      "Refresh sessions",
      "Actualiser les sessions",
      "Actualizar sesiones",
    ],
    password: [
      "Change password",
      "Modifier le mot de passe",
      "Cambiar contraseña",
    ],
    passwordNote: [
      "Sign in again on all devices after changing your password. Any existing recovery code will stop working.",
      "La modification déconnectera tous les appareils et invalidera le code de récupération existant.",
      "El cambio cerrará todas las sesiones e invalidará el código de recuperación actual.",
    ],
    current: ["Current password", "Mot de passe actuel", "Contraseña actual"],
    next: ["New password", "Nouveau mot de passe", "Nueva contraseña"],
    again: [
      "Confirm new password",
      "Confirmer le nouveau mot de passe",
      "Confirmar nueva contraseña",
    ],
    length: [
      "Use at least 12 characters.",
      "Utilisez au moins 12 caractères.",
      "Usa al menos 12 caracteres.",
    ],
    mismatch: [
      "The passwords do not match.",
      "Les mots de passe ne correspondent pas.",
      "Las contraseñas no coinciden.",
    ],
    duplicate: [
      "Choose a different password.",
      "Choisissez un autre mot de passe.",
      "Elige otra contraseña.",
    ],
    recovery: [
      "Recovery code",
      "Code de récupération",
      "Código de recuperación",
    ],
    inactive: ["Not set up", "Non configuré", "Sin configurar"],
    newCode: [
      "Create recovery code",
      "Créer un code de récupération",
      "Crear código de recuperación",
    ],
    replaceCode: [
      "Replace recovery code",
      "Remplacer le code de récupération",
      "Reemplazar código de recuperación",
    ],
    revoke: [
      "Revoke recovery code",
      "Révoquer le code de récupération",
      "Revocar código de recuperación",
    ],
    revoked: [
      "Recovery code revoked.",
      "Code de récupération révoqué.",
      "Código de recuperación revocado.",
    ],
    purpose: [
      "If you forget your password, use this code once to reset it. Anyone with the code can take over your account.",
      "En cas d’oubli, ce code permet de réinitialiser votre mot de passe une seule fois. Toute personne ayant le code peut prendre le contrôle du compte.",
      "Si olvidas tu contraseña, este código permite restablecerla una sola vez. Quien tenga el código podrá tomar el control de tu cuenta.",
    ],
    previous: [
      "Replacing the code immediately disables the previous one.",
      "Le nouveau code remplacera immédiatement l’ancien.",
      "El nuevo código invalidará de inmediato el anterior.",
    ],
    revokeNote: [
      "This invalidates your code immediately. You will need your password to create another one.",
      "Le code sera immédiatement invalidé. Vous aurez besoin du mot de passe pour en créer un autre.",
      "El código dejará de funcionar de inmediato. Necesitarás tu contraseña para crear otro.",
    ],
    save: [
      "Save your recovery code",
      "Conservez votre code de récupération",
      "Guarda tu código de recuperación",
    ],
    once: [
      "Store it in a password manager or a secure offline location. You cannot view it again after leaving this screen.",
      "Conservez-le dans un gestionnaire de mots de passe ou en lieu sûr hors ligne. Il ne sera plus visible après la fermeture de cet écran.",
      "Guárdalo en un gestor de contraseñas o en un lugar seguro sin conexión. No podrás volver a verlo al salir de esta pantalla.",
    ],
    leave: [
      "Leave without saving? You cannot see this code again.",
      "Quitter sans enregistrer ? Le code ne sera plus visible.",
      "¿Salir sin guardar? No podrás volver a ver el código.",
    ],
    reveal: ["Show code", "Afficher le code", "Mostrar código"],
    conceal: ["Hide code", "Masquer le code", "Ocultar código"],
    copy: ["Copy", "Copier", "Copiar"],
    copied: [
      "Copied. Clear your clipboard after saving it.",
      "Copié. Videz le presse-papiers après l’enregistrement.",
      "Copiado. Borra el portapapeles después de guardarlo.",
    ],
    manual: [
      "Select Show code and copy it manually.",
      "Affichez le code et copiez-le manuellement.",
      "Muestra el código y cópialo manualmente.",
    ],
    download: ["Download .txt", "Télécharger le .txt", "Descargar .txt"],
    downloadNote: [
      "The file is unencrypted. Move it to secure storage and remove the download.",
      "Le fichier n’est pas chiffré. Conservez-le en lieu sûr et supprimez le téléchargement.",
      "El archivo no está cifrado. Guárdalo en un lugar seguro y borra la descarga.",
    ],
    done: [
      "I’ve saved my code",
      "J’ai enregistré le code",
      "Ya guardé el código",
    ],
    sessions: [
      "Browser sessions",
      "Sessions du navigateur",
      "Sesiones del navegador",
    ],
    yours: ["This browser", "Ce navigateur", "Este navegador"],
    other: ["Other session", "Autre session", "Otra sesión"],
    started: ["Signed in", "Connexion", "Inicio de sesión"],
    expires: ["Expires", "Expiration", "Vence"],
    others: [
      "Sign out other sessions",
      "Déconnecter les autres sessions",
      "Cerrar las demás sesiones",
    ],
    all: [
      "Sign out everywhere",
      "Déconnecter toutes les sessions",
      "Cerrar todas las sesiones",
    ],
    allNote: [
      "This includes your current browser. Unsaved edits on other devices may be lost.",
      "Votre navigateur sera aussi déconnecté. Les modifications non enregistrées ailleurs risquent d’être perdues.",
      "También se cerrará tu sesión actual. Podrías perder cambios sin guardar en otros dispositivos.",
    ],
    othersNote: [
      "Only this browser will stay signed in. Unsaved edits on other devices may be lost.",
      "Seul ce navigateur restera connecté. Les modifications non enregistrées ailleurs risquent d’être perdues.",
      "Solo este navegador seguirá conectado. Podrías perder cambios sin guardar en otros dispositivos.",
    ],
    agents: [
      "Manage agent access separately under Agents & apps.",
      "Gérez les accès des agents dans Agents et applications.",
      "Gestiona los accesos de agentes en Agentes y aplicaciones.",
    ],
    signedOut: [
      "Other sessions signed out.",
      "Autres sessions déconnectées.",
      "Se cerraron las demás sesiones.",
    ],
    credentials: [
      "Check your current password or sign in again.",
      "Vérifiez votre mot de passe ou reconnectez-vous.",
      "Comprueba tu contraseña o vuelve a iniciar sesión.",
    ],
    limit: [
      "Too many attempts. Try again later.",
      "Trop de tentatives. Réessayez plus tard.",
      "Demasiados intentos. Inténtalo más tarde.",
    ],
    error: [
      "Could not confirm this action. Check your connection and refresh.",
      "Action non confirmée. Vérifiez votre connexion et actualisez.",
      "No se pudo confirmar la acción. Comprueba tu conexión y actualiza.",
    ],
  };
  const t = (key) =>
    messages[key][{ en: 0, fr: 1, es: 2 }[window.AtlasI18n?.lang] ?? 0];

  async function derive(value, salt) {
    if (!/^[A-Za-z0-9_+/=-]{16,128}$/.test(salt)) throw Error();
    const utf8 = new TextEncoder();
    const key = await crypto.subtle.importKey(
      "raw",
      utf8.encode(value),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      {
        name: "PBKDF2",
        hash: "SHA-256",
        iterations: 600000,
        salt: utf8.encode(salt),
      },
      key,
      256,
    );
    return Array.from(new Uint8Array(bits), (x) =>
      x.toString(16).padStart(2, "0"),
    ).join("");
  }

  function open({ icon, esc, onClose, onSignOut, onMemberAction }) {
    if (document.getElementById("atlas-security")) return;
    const dialog = document.createElement("dialog");
    dialog.id = "atlas-security";
    dialog.setAttribute("aria-labelledby", "security-title");
    const trigger = document.activeElement;
    const $ = (selector) => dialog.querySelector(selector);
    const button = (cmd, label, cls = "", glyph = "") =>
      `<button type="button" class="${cls}" data-security="${cmd}">${glyph ? icon(glyph, 16) : ""}${esc(t(label))}</button>`;
    const mini = (cmd, glyph, label = cmd) =>
      `<button type="button" class="as-icon" data-security="${cmd}" title="${esc(t(label))}" aria-label="${esc(t(label))}">${icon(glyph, 18)}</button>`;
    dialog.innerHTML = `<div class="as-bar">${mini("back", "right")}<h2 tabindex="-1" id="security-title"></h2>${mini("close", "close")}</div><div class="as-body"></div><div class="as-message" role="status" aria-live="polite"></div>`;
    document.body.append(dialog);
    const body = $(".as-body"),
      message = $(".as-message"),
      title = $("#security-title");
    let screen = "home",
      summary,
      busy = false,
      closed = false;
    const date = (stamp) =>
      new Date(stamp).toLocaleString(window.AtlasI18n?.locale || "en-GB", {
        dateStyle: "medium",
        timeStyle: "short",
      });
    const expires = (stamp) => t("expires") + " " + date(stamp);
    const status = (key = "", err = false) => {
      message.setAttribute("role", err ? "alert" : "status");
      message.classList.toggle("as-error", err);
      message.textContent = key ? t(key) : "";
    };
    let expiryTimer, revealTimer, recoveryCode;
    const reset = () => {
      clearTimeout(expiryTimer);
      clearTimeout(revealTimer);
      recoveryCode = undefined;
      const secret = $("#security-key");
      if (secret) secret.textContent = "";
      const canvas = $("#security-qr");
      if (canvas) canvas.width = 0;
      for (const field of body.querySelectorAll("input")) field.value = "";
      body.replaceChildren();
    };
    function frame(id, heading, html) {
      reset();
      screen = id;
      title.textContent = t(heading);
      body.innerHTML = html;
      body.scrollTop = 0;
      status();
      title.focus({ preventScroll: true });
    }
    let setupPassword;
    function showRecovery(show) {
      clearTimeout(revealTimer);
      const code = $("#security-code");
      if (!code || !recoveryCode) return;
      code.type = show ? "text" : "password";
      code.value = show ? recoveryCode : "";
      $("[data-security=reveal]").textContent = t(show ? "conceal" : "reveal");
      if (show) {
        code.select();
        revealTimer = setTimeout(() => showRecovery(false), 30000);
      }
    }
    function conceal() {
      if (!document.hidden) return;
      showRecovery(false);
      if ($("details[open]")) $("details[open]").open = false;
    }
    function dispose() {
      setupPassword = undefined;
      if (closed) return;
      closed = true;
      reset();
      summary = null;
      removeEventListener("pagehide", dispose);
      removeEventListener("atlas-session-end", dispose);
      document.removeEventListener("visibilitychange", conceal);
      if (dialog.open) dialog.close();
      dialog.remove();
    }
    function leave(exit = false) {
      if (busy || closed) return;
      if (screen === "save" && !confirm(t("leave"))) return;
      setupPassword = undefined;
      if (!exit && screen !== "home") return home();
      dispose();
      if (exit) onClose();
      else if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }
    function signOut() {
      dispose();
      onSignOut();
    }
    async function post(path, payload = {}) {
      if (closed) throw Error();
      const response = await fetch("/_atlas/" + path, {
        method: "POST",
        mode: "same-origin",
        signal: AbortSignal.timeout?.(20000),
        credentials: "same-origin",
        redirect: "error",
        referrerPolicy: "origin",
        cache: "no-store",
        headers: {
          ...window.AtlasDocumentHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
      if (!response.ok)
        throw Object.assign(Error(), { status: response.status });
      const result = await response.json();
      if (!result.ok || closed) throw Error();
      return result;
    }
    async function perform(task) {
      if (busy || closed) return;
      busy = true;
      dialog.setAttribute("aria-busy", "true");
      const controls = dialog.querySelectorAll(
        "input:enabled,button:enabled,select:enabled",
      );
      for (const c of controls) c.disabled = true;
      status("waiting");
      try {
        await task();
        if (message.textContent === t("waiting")) status();
      } catch (e) {
        if (!closed) {
          if (!summary)
            body.innerHTML = button("refresh", "refresh", "", "refresh");
          status(
            e.status === 409
              ? "restart"
              : e.status === 401
                ? $("#security-otp")
                  ? "checkOtp"
                  : "credentials"
                : e.status === 429
                  ? "limit"
                  : "error",
            true,
          );
        }
      } finally {
        busy = false;
        for (const c of controls) c.disabled = false;
        dialog.removeAttribute("aria-busy");
      }
    }

    const idlePath = onMemberAction ? "member-idle" : "idle";
    async function refresh() {
      const current = await post(onMemberAction ? idlePath : "sessions");
      if (
        onMemberAction
          ? !current.idle
          : !Array.isArray(current.sessions) || typeof current.salt !== "string"
      )
        throw Error();
      summary = current;
      home();
    }
    function idleControl() {
      if (!summary.idle) return "";
      const { minutes, maximum } = summary.idle;
      const defaults = maximum
        ? t("idleMax") + " · " + maximum + " min"
        : t("idleOff");
      const choices = [
        ...new Set([1, 5, 15, 30, 60, 120, 240, 480, 1440, minutes]),
      ]
        .filter(
          (n) =>
            Number.isInteger(n) &&
            n > 0 &&
            (!maximum || n < maximum || n === minutes),
        )
        .sort((a, b) => a - b);
      return `<section class="as-idle"><label for="security-idle">${esc(t("idle"))}</label>
        <select id="security-idle" aria-describedby="security-idle-hint" ${choices.length ? "" : "disabled"}>
        <option value="0">${esc(defaults)}</option>${choices
          .map(
            (n) =>
              `<option value="${n}" ${n === minutes ? "selected" : ""}>${n % 60 === 0 ? n / 60 + " h" : n + " min"}</option>`,
          )
          .join("")}</select>
        <small id="security-idle-hint">${esc(t("idleHint"))}</small></section>`;
    }
    dialog.onchange = async (e) => {
      const select = e.target;
      if (select.id !== "security-idle" || busy || closed) return;
      const minutes = Number(select.value);
      await perform(async () => {
        const updated = await post(idlePath, { minutes });
        if (!updated.idle || !Number.isSafeInteger(updated.expires))
          throw Error();
        summary.idle = updated.idle;
        const current = summary.sessions?.find((s) => s.current);
        if (current) current.expires = updated.expires;
        home();
        status("idleSaved");
      });
      if (!closed) {
        const active = $("#security-idle");
        active.value = String(summary.idle.minutes);
        active.focus({ preventScroll: true });
      }
    };
    function home() {
      const option = (id, glyph, detail = "") =>
        `<button type="button" data-security="${id}" class="as-row">${icon(glyph, 19)}<span>${esc(t(id))}${detail ? `<small>${esc(detail)}</small>` : ""}</span>${icon("right", 16)}</button>`;
      if (onMemberAction)
        return frame(
          "home",
          "title",
          option("password", "lock") +
            option("mfa", "li:shield-check") +
            idleControl(),
        );
      const sessions = [...summary.sessions].sort(
        (a, b) =>
          Number(b.current) - Number(a.current) || b.created - a.created,
      );
      const others = sessions.some((s) => !s.current);
      const list = sessions
        .map(
          (s) =>
            `<li>${icon("system", 18)}<div><strong>${esc(t(s.current ? "yours" : "other"))}</strong>${s.created ? `<small>${esc(t("started") + " " + date(s.created))}</small>` : ""}<small>${esc(expires(s.expires))}</small></div>${s.current ? icon("tick", 16) : ""}</li>`,
        )
        .join("");
      frame(
        "home",
        "title",
        `
        ${option("password", "lock")}
        ${option("mfa", "li:shield-check", summary.mfaEnabled ? t("active") : t("inactive"))}
        ${option("recovery", "li:key-round", summary.recoveryExpires ? expires(summary.recoveryExpires) : t("inactive"))}
        ${window.AtlasRecoveryStatus ? "<section data-recovery-panel></section>" : ""}
        ${idleControl()}
        <section>
          <div class="as-heading"><h3>${esc(t("sessions"))} <span>${sessions.length}</span></h3>${mini("refresh", "refresh")}</div>
          <ul>${list}</ul>
          <div class="as-actions">${others ? button("others", "others") : ""}${button("all", "all", "as-danger")}</div>
          <small>${esc(t("agents"))}</small>
        </section>`,
      );
      if (window.AtlasRecoveryStatus)
        window.AtlasRecoveryStatus.mount($("[data-recovery-panel]"), { post, esc });
    }
    const otpField = () =>
      `<label for="security-otp">${esc(t("otp"))}</label><input id="security-otp" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required>`;
    function factorForm() {
      const enabled = summary.mfaEnabled,
        label = enabled ? "disable" : "setup";
      frame(
        enabled ? "mfa-disable" : "mfa-start",
        label,
        `<form>
        <p>${esc(t(enabled ? "disableWarning" : "mfaIntro"))}</p>
        <label for="security-current">${esc(t("current"))}</label>
        <input id="security-current" type="password" required autocomplete="current-password">
        ${enabled ? otpField() : ""}
        <div class="as-actions">${button("back", "cancel", "as-plain")}<button class="${enabled ? "as-danger" : "as-primary"}" type="submit">${esc(t(label))}</button></div></form>`,
      );
      $("#security-current").focus();
    }
    async function enroll(reply, password) {
      if (
        !/^[A-Z2-7]{32}$/.test(reply.secret) ||
        !reply.uri?.startsWith("otpauth://totp/Atlas:")
      )
        throw Error();
      setupPassword = password;
      frame(
        "mfa-enable",
        "setup",
        `<form>
        <p>${esc(t("scan"))}</p>
        <canvas id="security-qr" aria-hidden="true"></canvas>
        <details><summary>${esc(t("setupKey"))}</summary><code id="security-key"></code></details>
        ${otpField()}<small>${esc(t("enableWarning"))}</small>
        <div class="as-actions">${button("back", "cancel", "as-plain")}<button type="submit" class="as-primary">${esc(t("enable"))}</button></div></form>`,
      );
      $("#security-key").textContent = reply.secret;
      const canvas = $("#security-qr");
      try {
        await window.AtlasQR(canvas, reply.uri);
      } catch {
        canvas.remove();
        if (!closed) $("details").open = true;
      }
      if (!closed) {
        const expire = () => {
          if (closed || screen !== "mfa-enable") return;
          if (busy) {
            expiryTimer = setTimeout(expire, 1000);
            return;
          }
          setupPassword = undefined;
          home();
          status("restart", true);
        };
        expiryTimer = setTimeout(
          expire,
          Math.max(1, Math.min(600000, reply.expires - Date.now())),
        );
      }
    }
    function form(id) {
      const changing = id === "password",
        revoking = id === "revoke";
      const issued = !!summary.recoveryExpires;
      const label = changing
        ? "password"
        : revoking
          ? "revoke"
          : issued
            ? "replaceCode"
            : "newCode";
      const field = (key, caption) =>
        `<label for="security-${key}">${esc(t(caption))}</label><input id="security-${key}" type="password" required autocomplete="${key === "current" ? "current-password" : "new-password"}" ${key === "new" ? 'aria-describedby="security-length"' : ""}>`;
      frame(
        id,
        label,
        `<form>
        <p>${esc(t(changing ? "passwordNote" : revoking ? "revokeNote" : "purpose"))}</p>
        ${!changing && !revoking && issued ? `<p>${esc(t("previous"))}</p>` : ""}
        ${field("current", "current")}
        ${summary.mfaEnabled ? otpField() : ""}
        ${changing ? field("new", "next") + `<small id="security-length">${esc(t("length"))}</small>` + field("confirm", "again") : ""}
        <div class="as-actions">${button("back", "cancel", "as-plain")}<button class="${revoking ? "as-danger" : "as-primary"}" type="submit">${esc(t(label))}</button></div>
        ${!changing && !revoking && issued ? button("revoke", "revoke", "as-plain as-danger") : ""}
      </form>`,
      );
      $("#security-current").focus();
    }
    function displayCode(result, enabled = false) {
      if (
        typeof result.code !== "string" ||
        !/^[a-f0-9]{64}$/.test(result.code)
      )
        throw Error();
      summary.recoveryExpires = result.expires;
      frame(
        "save",
        "save",
        `
        <p>${esc(t(enabled ? "activated" : "once"))}</p>
        <label for="security-code">${esc(expires(result.expires))}</label>
        <input id="security-code" placeholder="••••••••••••" type="password" autocomplete="off" readonly spellcheck="false">
        <div class="as-actions">${button("reveal", "reveal")}${button("copy", "copy", "", "copy")}${button("download", "download", "", "download")}</div>
        <small>${esc(t("downloadNote"))}</small>
        <div class="as-actions">${button("done", "done", "as-primary", "tick")}</div>`,
      );
      recoveryCode = result.code;
    }
    function confirmation(scope) {
      frame(
        scope,
        scope,
        `<p>${esc(t(scope === "all" ? "allNote" : "othersNote"))}</p><small>${esc(t("agents"))}</small><div class="as-actions">${button("back", "cancel", "as-plain")}${button("confirm", scope, "as-danger")}</div>`,
      );
    }
    dialog.onsubmit = (e) => {
      e.preventDefault();
      if (busy || closed) return;
      const current = $("#security-current"),
        next = $("#security-new"),
        repeat = $("#security-confirm");
      const invalid = (msg, field) => {
        status(msg, true);
        field.focus();
      };
      if (next) {
        if (Array.from(next.value).length < 12) return invalid("length", next);
        if (next.value !== repeat.value) return invalid("mismatch", repeat);
        if (current.value === next.value) return invalid("duplicate", next);
      }
      perform(async () => {
        const otp = $("#security-otp")?.value;
        if ($("#security-otp")) $("#security-otp").value = "";
        if (screen.startsWith("mfa-")) {
          const pending = current
            ? derive(current.value, summary.salt)
            : setupPassword;
          if (current) current.value = "";
          const password = await pending;
          const result = await post(screen, { password, otp });
          if (screen === "mfa-start") return enroll(result, password);
          setupPassword = undefined;
          summary.mfaEnabled = screen === "mfa-enable";
          summary.sessions = summary.sessions.filter((s) => s.current);
          if (summary.mfaEnabled) return displayCode(result, true);
          home();
          return status("deactivated");
        }
        const path =
          screen === "password"
            ? "password"
            : screen === "revoke"
              ? "revoke-recovery"
              : "recovery-code";
        const pendingPassword = derive(current.value, summary.salt);
        const pendingNew = next ? derive(next.value, summary.salt) : null;
        current.value = "";
        if (next) next.value = repeat.value = "";
        const [password, newPassword] = await Promise.all([
          pendingPassword,
          pendingNew,
        ]);
        const reply = await post(
          path,
          newPassword ? { password, newPassword, otp } : { password, otp },
        );
        if (screen === "password") return signOut();
        if (screen === "revoke") {
          summary.recoveryExpires = null;
          home();
          return status("revoked");
        }
        displayCode(reply);
      });
    };
    dialog.onclick = (e) => {
      const control = e.target.closest("[data-security]");
      if (!control || closed || busy) return;
      const command = control.dataset.security;
      if (onMemberAction && ["password", "mfa"].includes(command)) {
        dispose();
        return onMemberAction(command);
      }
      switch (command) {
        case "close":
          return leave(true);
        case "back":
          return leave();
        case "refresh":
          return perform(refresh);
        case "mfa":
          return factorForm();
        case "password":
        case "recovery":
        case "revoke":
          return form(command);
        case "others":
        case "all":
          return confirmation(command);
        case "confirm":
          return perform(async () => {
            await post("revoke-sessions", { scope: screen });
            if (screen === "all") return signOut();
            await refresh();
            status("signedOut");
          });
        case "reveal":
          return showRecovery($("#security-code").type === "password");
        case "copy":
          showRecovery(false);
          return perform(async () => {
            try {
              await navigator.clipboard.writeText(recoveryCode);
              status("copied");
            } catch {
              status("manual", true);
            }
          });
        case "download": {
          showRecovery(false);
          const a = document.createElement("a");
          const url = URL.createObjectURL(
            new Blob([recoveryCode + "\n"], {
              type: "text/plain",
            }),
          );
          a.href = url;
          a.download = "atlas-recovery.txt";
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1000);
          return;
        }
        case "done":
          return home();
      }
    };
    dialog.oncancel = (e) => {
      e.preventDefault();
      leave();
    };
    dialog.onclose = dispose;
    addEventListener("pagehide", dispose, { once: true });
    addEventListener("atlas-session-end", dispose, { once: true });
    document.addEventListener("visibilitychange", conceal);
    dialog.showModal();
    frame("home", "title", "");
    perform(refresh);
  }
  window.AtlasSecurity = Object.freeze({
    open,
    get label() {
      return t("title");
    },
  });
})();
