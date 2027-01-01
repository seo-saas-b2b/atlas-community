// Keep invitation codes and passwords out of saved modal history and URLs.
(() => {
  "use strict";
  const messages = {
    mfa: [
      "Two-step verification",
      "Validation en deux étapes",
      "Verificación en dos pasos",
    ],
    mfaSetup: [
      "Connect an authenticator app",
      "Connecter une application d’authentification",
      "Conectar una aplicación de autenticación",
    ],
    mfaSetupHint: [
      "After setup, sign in with your password and a six-digit code. Your other sessions will end.",
      "Après la configuration, saisissez votre mot de passe et un code à six chiffres pour vous connecter. Les autres sessions seront fermées.",
      "Tras configurarla, inicia sesión con tu contraseña y un código de seis dígitos. Se cerrarán tus otras sesiones.",
    ],
    emergency: [
      "Keep a secure backup of your authenticator. If you lose it, the owner must remove you from every workspace and invite you again.",
      "Conservez une sauvegarde sécurisée de votre application. En cas de perte, le propriétaire devra vous retirer de tous les espaces et vous réinviter.",
      "Guarda una copia segura de tu aplicación. Si la pierdes, el propietario deberá eliminarte de todos los espacios y volver a invitarte.",
    ],
    otp: [
      "Authenticator code",
      "Code d’authentification",
      "Código de autenticación",
    ],
    scan: [
      "Scan with your authenticator app or enter the setup key manually. Confirm with the six-digit code.",
      "Scannez avec votre application ou saisissez la clé manuellement. Confirmez avec le code à six chiffres.",
      "Escanea con tu aplicación o introduce la clave manualmente. Confirma con el código de seis dígitos.",
    ],
    setupKey: [
      "Manual setup key",
      "Clé de configuration manuelle",
      "Clave de configuración manual",
    ],
    enabled: [
      "Two-step verification is on.",
      "Validation en deux étapes activée.",
      "Verificación en dos pasos activada.",
    ],
    disabled: [
      "Two-step verification is off.",
      "Validation en deux étapes désactivée.",
      "Verificación en dos pasos desactivada.",
    ],
    start: ["Set up", "Configurer", "Configurar"],
    enable: [
      "Enable verification",
      "Activer la validation",
      "Activar verificación",
    ],
    disable: [
      "Turn off verification",
      "Désactiver la validation",
      "Desactivar verificación",
    ],
    disableHint: [
      "Turning this off ends your other sessions. Future sign-ins will only require your password.",
      "La désactivation ferme vos autres sessions. Votre mot de passe suffira ensuite pour vous connecter.",
      "Al desactivarla se cerrarán tus otras sesiones. Solo necesitarás la contraseña para iniciar sesión.",
    ],
    expired: [
      "Your settings changed or setup expired. Reopen this menu.",
      "Vos paramètres ont changé ou le délai a expiré. Rouvrez ce menu.",
      "La configuración ha cambiado o ha caducado. Vuelve a abrir este menú.",
    ],
    badOtp: [
      "Check your current password and use the next code from your authenticator.",
      "Vérifiez votre mot de passe et utilisez le prochain code de l’application.",
      "Comprueba la contraseña actual y usa el siguiente código de tu aplicación.",
    ],
    invite: ["Invite", "Inviter", "Invitar"],
    inviteTitle: [
      "Invite a member",
      "Inviter un membre",
      "Invitar a un miembro",
    ],
    access: [
      "Only members with access can open internal links.",
      "Seuls les membres autorisés peuvent ouvrir les liens internes.",
      "Solo los miembros autorizados pueden abrir enlaces internos.",
    ],
    disabledLink: [
      "This link is unavailable. Use an invitation code on the sign-in screen.",
      "Ce lien est indisponible. Utilisez un code d’invitation sur l’écran de connexion.",
      "Este enlace no está disponible. Usa un código de invitación en la pantalla de inicio de sesión.",
    ],
    email: ["Email address", "Adresse e-mail", "Correo electrónico"],
    roleWarning: [
      "Changing access signs this member out on all devices.",
      "Modifier les accès déconnecte ce membre sur tous ses appareils.",
      "Cambiar el acceso cerrará las sesiones de este miembro en todos sus dispositivos.",
    ],
    role: ["Workspace role", "Rôle dans l’espace", "Rol en el espacio"],
    viewer: ["Viewer", "Lecteur", "Lector"],
    commenter: ["Commenter", "Commentateur", "Comentarista"],
    editor: ["Editor", "Éditeur", "Editor"],
    viewerHint: [
      "Read workspace pages.",
      "Consulter les pages de l’espace.",
      "Leer las páginas del espacio.",
    ],
    commenterHint: [
      "Read and comment on workspace pages.",
      "Consulter et commenter les pages de l’espace.",
      "Leer y comentar las páginas del espacio.",
    ],
    editorHint: [
      "Create and edit workspace pages.",
      "Créer et modifier les pages de l’espace.",
      "Crear y editar las páginas del espacio.",
    ],
    scope: [
      "This grants workspace access. Restricted pages keep their permissions.",
      "L’accès concerne tout l’espace. Les pages restreintes conservent leurs autorisations.",
      "El acceso cubre todo el espacio. Las páginas restringidas conservan sus permisos.",
    ],
    privacy: [
      "Atlas does not send email. Share the one-time code privately with the intended recipient. Anyone with the code and email can claim a new account.",
      "Atlas n’envoie aucun e-mail. Transmettez ce code à usage unique en privé. Toute personne ayant le code et l’e-mail peut activer un nouveau compte.",
      "Atlas no envía correos. Comparte el código de un solo uso en privado. Cualquiera que tenga el código y el correo puede activar una cuenta nueva.",
    ],
    create: [
      "Create invitation code",
      "Créer un code d’invitation",
      "Crear código de invitación",
    ],
    codeTitle: ["Invitation code", "Code d’invitation", "Código de invitación"],
    instructions: [
      "At the sign-in screen, choose Member → Use an invitation code.",
      "Sur l’écran de connexion, choisissez Membre → Utiliser un code d’invitation.",
      "En el inicio de sesión, elige Miembro → Usar un código de invitación.",
    ],
    existing: [
      "Use the existing member password to accept.",
      "Utilisez le mot de passe membre existant pour accepter.",
      "Usa la contraseña de miembro existente para aceptar.",
    ],
    expires: ["Expires", "Expire le", "Caduca el"],
    pending: [
      "Pending invitations",
      "Invitations en attente",
      "Invitaciones pendientes",
    ],
    none: [
      "No pending invitations",
      "Aucune invitation en attente",
      "No hay invitaciones pendientes",
    ],
    revoke: ["Revoke", "Révoquer", "Revocar"],
    revoked: [
      "Invitation revoked.",
      "Invitation révoquée.",
      "Invitación revocada.",
    ],
    revokeConfirm: [
      "Revoke this invitation?",
      "Révoquer cette invitation ?",
      "¿Revocar esta invitación?",
    ],
    refresh: ["Refresh", "Actualiser", "Actualizar"],
    close: ["Close", "Fermer", "Cerrar"],
    back: ["Back", "Retour", "Volver"],
    copy: ["Copy code", "Copier le code", "Copiar código"],
    copied: [
      "Code copied. Clear your clipboard after sharing.",
      "Code copié. Videz le presse-papiers après le partage.",
      "Código copiado. Borra el portapapeles después de compartirlo.",
    ],
    manual: [
      "Select Show to copy the code manually.",
      "Sélectionnez Afficher pour copier le code manuellement.",
      "Elige Mostrar para copiar el código manualmente.",
    ],
    reveal: ["Show", "Afficher", "Mostrar"],
    conceal: ["Hide", "Masquer", "Ocultar"],
    done: ["Done", "Terminé", "Listo"],
    leave: [
      "Close this window? You cannot view this code again.",
      "Fermer cette fenêtre ? Ce code ne pourra plus être affiché.",
      "¿Cerrar la ventana? No podrás volver a ver este código.",
    ],
    password: [
      "Change password",
      "Modifier le mot de passe",
      "Cambiar contraseña",
    ],
    passwordNote: [
      "This applies to all your workspaces here and signs you out on all devices.",
      "Ce changement s’applique à tous vos espaces ici et vous déconnecte sur tous vos appareils.",
      "Este cambio se aplica a todos tus espacios aquí y cerrará la sesión en todos tus dispositivos.",
    ],
    current: ["Current password", "Mot de passe actuel", "Contraseña actual"],
    next: ["New password", "Nouveau mot de passe", "Nueva contraseña"],
    repeat: [
      "Confirm new password",
      "Confirmer le nouveau mot de passe",
      "Confirmar nueva contraseña",
    ],
    hint: [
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
    noAccess: [
      "No workspace access",
      "Aucun espace accessible",
      "Sin acceso a espacios",
    ],
    checkAccess: [
      "Ask the owner for access. Sign out to accept a new invitation.",
      "Demandez l’accès au propriétaire. Déconnectez-vous pour accepter une nouvelle invitation.",
      "Pide acceso al propietario. Cierra la sesión para aceptar una nueva invitación.",
    ],
    conflict: [
      "Check existing members and refresh pending invitations.",
      "Vérifiez les membres et actualisez les invitations.",
      "Comprueba los miembros y actualiza las invitaciones.",
    ],
    replace: [
      "Replace the previous invitation for this email?",
      "Remplacer l’invitation précédente pour cette adresse ?",
      "¿Reemplazar la invitación anterior para este correo?",
    ],
    auth: [
      "Check your current password or sign in again.",
      "Vérifiez votre mot de passe actuel ou reconnectez-vous.",
      "Comprueba la contraseña actual o vuelve a iniciar sesión.",
    ],
    limit: [
      "Too many attempts. Try again later.",
      "Trop de tentatives. Réessayez plus tard.",
      "Demasiados intentos. Inténtalo más tarde.",
    ],
    failed: [
      "Unable to save. Check your access and try again.",
      "Enregistrement impossible. Vérifiez vos accès et réessayez.",
      "No se pudo guardar. Comprueba tu acceso e inténtalo de nuevo.",
    ],
    waiting: ["Please wait…", "Un instant…", "Un momento…"],
  };
  const t = (id) =>
    messages[id]?.[{ en: 0, fr: 1, es: 2 }[window.AtlasI18n?.lang] ?? 0] || "";
  const roles = ["viewer", "commenter", "editor"];
  async function derive(password, profile) {
    if (!/^[A-Za-z0-9_+/=-]{16,128}$/.test(profile.salt) || !profile.email)
      throw Error();
    const encoder = new TextEncoder();
    const salt = encoder.encode(
      `${profile.salt}:collaborator:${profile.email.trim().toLowerCase()}`,
    );
    const key = await crypto.subtle.importKey(
      "raw",
      encoder.encode(password),
      "PBKDF2",
      false,
      ["deriveBits"],
    );
    const bits = await crypto.subtle.deriveBits(
      { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
      key,
      256,
    );
    return Array.from(new Uint8Array(bits), (b) =>
      b.toString(16).padStart(2, "0"),
    ).join("");
  }
  function open({
    workspace,
    member,
    factor = false,
    icon,
    esc,
    onSignOut,
    onClose,
  }) {
    if (document.getElementById("atlas-members")) return;
    const trigger = document.activeElement;
    const id = workspace.id;
    const dialog = document.createElement("dialog");
    dialog.id = "atlas-members";
    dialog.setAttribute("aria-labelledby", "members-title");
    const q = (sel) => dialog.querySelector(sel);
    const button = (cmd, label = cmd, cls = "") =>
      `<button type="button" class="${cls}" data-member="${cmd}">${esc(t(label))}</button>`;
    const mini = (cmd, glyph) =>
      `<button type="button" class="am-mini" data-member="${cmd}" title="${esc(t(cmd))}" aria-label="${esc(t(cmd))}">${icon(glyph, 17)}</button>`;
    dialog.innerHTML = `<div class="am-head">${mini("back", "right")}<h2 tabindex="-1" id="members-title"></h2>${mini("close", "close")}</div><div class="am-body"></div><div class="am-status" role="status" aria-live="polite"></div>`;
    document.body.append(dialog);
    const body = q(".am-body"),
      message = q(".am-status");
    let busy = false,
      closed = false,
      inviteCode,
      revealTimer,
      profile = null,
      enrollPassword = null,
      expiryTimer,
      invites = [];
    const status = (key, err = false) => {
      message.setAttribute("role", err ? "alert" : "status");
      message.textContent = t(key);
    };
    const reset = () => {
      clearTimeout(expiryTimer);
      clearTimeout(revealTimer);
      inviteCode = undefined;
      enrollPassword = null;
      const secret = q("#member-secret");
      if (secret) secret.textContent = "";
      const canvas = q("#member-qr");
      if (canvas) canvas.width = 0;
      for (const field of body.querySelectorAll("input")) field.value = "";
      body.replaceChildren();
    };
    function frame(heading, html) {
      reset();
      status("");
      q("h2").textContent = t(heading);
      body.innerHTML = html;
      body.scrollTop = 0;
      q("h2").focus({ preventScroll: true });
    }
    function showInvitation(show) {
      clearTimeout(revealTimer);
      const field = q("#member-code");
      if (!field || !inviteCode) return;
      field.type = show ? "text" : "password";
      field.value = show ? inviteCode : "";
      q("[data-member=reveal]").textContent = t(show ? "conceal" : "reveal");
      if (show) {
        field.select();
        revealTimer = setTimeout(() => showInvitation(false), 30000);
      }
    }
    function conceal() {
      if (!document.hidden) return;
      showInvitation(false);
      if (q("details")) q("details").open = false;
    }
    function dispose() {
      if (closed) return;
      closed = true;
      reset();
      invites = [];
      removeEventListener("pagehide", dispose);
      removeEventListener("atlas-session-end", dispose);
      document.removeEventListener("visibilitychange", conceal);
      if (dialog.open) dialog.close();
      dialog.remove();
    }
    function leave(exit = false) {
      if (busy || closed) return;
      if (inviteCode && !confirm(t("leave"))) return;
      dispose();
      if (exit) onClose();
      else if (trigger?.isConnected) trigger.focus({ preventScroll: true });
    }
    async function post(action, data = {}) {
      if (closed) throw Error();
      const response = await fetch("/_atlas/member-" + action, {
        method: "POST",
        mode: "same-origin",
        referrerPolicy: "origin",
        credentials: "same-origin",
        redirect: "error",
        cache: "no-store",
        headers: {
          ...window.AtlasDocumentHeaders,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout?.(20000),
      });
      if (!response.ok)
        throw Object.assign(Error(), { status: response.status });
      const result = await response.json();
      if (!result.ok || closed) throw Error();
      return result;
    }
    async function run(work) {
      if (busy || closed) return;
      busy = true;
      dialog.setAttribute("aria-busy", "true");
      body.inert = true;
      status("waiting");
      try {
        await work();
        if (message.textContent === t("waiting")) status("");
      } catch (e) {
        if (!closed)
          status(
            e.status === 429
              ? "limit"
              : e.status === 409
                ? member
                  ? "expired"
                  : "conflict"
                : e.status === 401
                  ? q("#member-otp")
                    ? "badOtp"
                    : "auth"
                  : "failed",
            true,
          );
      } finally {
        busy = false;
        dialog.removeAttribute("aria-busy");
        body.inert = false;
      }
    }
    const expiry = (ms) =>
      esc(
        t("expires") +
          " " +
          new Date(ms).toLocaleString(window.AtlasI18n?.locale || "en-GB", {
            dateStyle: "medium",
            timeStyle: "short",
          }),
      );
    function inviteForm() {
      frame(
        "inviteTitle",
        `<form>
        <strong>${esc(workspace.name)}</strong><small>${esc(t("scope"))}</small>
        <label for="member-email">${esc(t("email"))}</label>
        <input id="member-email" type="email" required maxlength="254" autocomplete="off" spellcheck="false" autocapitalize="off">
        <label for="member-role">${esc(t("role"))}</label>
        <select id="member-role" aria-describedby="member-scope">${roles.map((role) => `<option value="${role}">${esc(t(role))}</option>`).join("")}</select>
        <small id="member-scope">${esc(t("viewerHint"))}</small>
        <p>${esc(t("privacy"))}</p>
        <button type="submit" class="am-primary">${esc(t("create"))}</button>
      </form>
      <section><div class="am-head"><h3>${esc(t("pending"))}</h3>${mini("refresh", "refresh")}</div><div class="am-pending"></div></section>`,
      );
      q("#member-role").onchange = (e) =>
        (q("#member-scope").textContent = t(e.target.value + "Hint"));
    }
    async function refresh() {
      const result = await post("list", { id });
      invites = result.invites;
      q(".am-pending").innerHTML = invites.length
        ? `<ul>${invites.map((item, i) => `<li><div><strong>${esc(item.email)}</strong><small>${esc(t(item.role))} · ${expiry(item.expires)}</small></div><button type="button" data-member="revoke" data-index="${i}">${esc(t("revoke"))}</button></li>`).join("")}</ul>`
        : `<small>${esc(t("none"))}</small>`;
    }
    function showCode(result, email, role) {
      if (
        typeof result.code !== "string" ||
        !/^[a-f0-9]{64}$/.test(result.code)
      )
        throw Error();
      frame(
        "codeTitle",
        `<strong>${esc(email)}</strong><small>${esc(workspace.name)} · ${esc(t(role))}</small>
      <p>${esc(t("privacy"))}</p>
      <label for="member-code">${expiry(result.expires)}</label>
      <input id="member-code" placeholder="••••••••••••" type="password" readonly autocomplete="off" spellcheck="false">
      <div class="am-actions">${button("reveal")}${button("copy")}${button("done", "done", "am-primary")}</div>
      <p>${esc(t("instructions"))} ${result.existing ? esc(t("existing")) : ""}</p>
      <small>${esc(location.origin)}</small>`,
      );
      inviteCode = result.code;
    }
    const otpField = () =>
      `<label for="member-otp">${esc(t("otp"))}</label><input id="member-otp" autocomplete="one-time-code" inputmode="numeric" pattern="[0-9]{6}" maxlength="6" required>`;
    function factorForm() {
      const active = !!profile.mfaEnabled;
      frame(
        "mfa",
        `<form>
        <strong>${esc(t(active ? "enabled" : "mfaSetup"))}</strong>
        <p>${esc(t(active ? "disableHint" : "mfaSetupHint"))}</p>
        ${active ? "" : `<small>${esc(t("emergency"))}</small>`}
        <label for="member-current">${esc(t("current"))}</label>
        <input id="member-current" autocomplete="current-password" type="password" required>
        ${active ? otpField() : ""}
        <div class="am-actions"><button type="submit" class="${active ? "am-danger" : "am-primary"}">${esc(t(active ? "disable" : "start"))}</button></div>
      </form>`,
      );
    }
    async function enroll(reply, password) {
      if (
        !/^[A-Z2-7]{32}$/.test(reply.secret) ||
        !reply.uri?.startsWith("otpauth://totp/") ||
        !Number.isFinite(reply.expires)
      )
        throw Error();
      frame(
        "mfaSetup",
        `<form><p>${esc(t("scan"))}</p>
      <canvas id="member-qr" aria-hidden="true"></canvas>
      <details><summary>${esc(t("setupKey"))}</summary><code id="member-secret"></code></details>
      <small>${expiry(reply.expires)}</small>
      ${otpField()}<div class="am-actions"><button class="am-primary" type="submit">${esc(t("enable"))}</button></div></form>`,
      );
      enrollPassword = password;
      q("#member-secret").textContent = reply.secret;
      const canvas = q("#member-qr");
      try {
        await window.AtlasQR(canvas, reply.uri);
      } catch {
        canvas.remove();
        if (!closed) q("details").open = true;
      }
      if (closed) return;
      const expire = () => {
        if (closed || !enrollPassword) return;
        if (busy) {
          expiryTimer = setTimeout(expire, 1000);
          return;
        }
        factorForm();
        status("expired", true);
      };
      expiryTimer = setTimeout(
        expire,
        Math.min(600000, Math.max(1, reply.expires - Date.now())),
      );
    }
    function passwordForm() {
      const field = (key, label) =>
        `<label for="member-${key}">${esc(t(label))}</label><input id="member-${key}" type="password" autocomplete="${key === "current" ? "current" : "new"}-password" required>`;
      frame(
        "password",
        `<form>
        <p>${esc(t("passwordNote"))}</p>
        ${field("current", "current")}${field("new", "next")}<small>${esc(t("hint"))}</small>${field("repeat", "repeat")}${profile.mfaEnabled ? otpField() : ""}
        <div class="am-actions"><button class="am-primary" type="submit">${esc(t("password"))}</button></div>
      </form>`,
      );
    }
    dialog.addEventListener("submit", (e) => {
      e.preventDefault();
      if (busy || closed) return;
      if (factor) {
        return run(async () => {
          const otp = q("#member-otp")?.value;
          if (otp) q("#member-otp").value = "";
          const current = q("#member-current");
          const pending = enrollPassword || derive(current.value, profile);
          if (current) current.value = "";
          const password = await pending;
          const action = enrollPassword
            ? "mfa-enable"
            : profile.mfaEnabled
              ? "mfa-disable"
              : "mfa-start";
          const reply = await post(action, { password, otp });
          if (action === "mfa-start") return enroll(reply, password);
          profile.mfaEnabled = action === "mfa-enable";
          frame(
            "mfa",
            `<p>${esc(t(profile.mfaEnabled ? "enabled" : "disabled"))}</p><div class="am-actions">${button("back", "done", "am-primary")}</div>`,
          );
        });
      }
      if (member) {
        const current = q("#member-current"),
          next = q("#member-new"),
          repeat = q("#member-repeat");
        if (Array.from(next.value).length < 12) {
          status("hint", true);
          return next.focus();
        }
        if (next.value !== repeat.value) {
          status("mismatch", true);
          return repeat.focus();
        }
        if (next.value === current.value) {
          status("duplicate", true);
          return next.focus();
        }
        run(async () => {
          const otp = q("#member-otp")?.value;
          if (otp) q("#member-otp").value = "";
          const pending = Promise.all([
            derive(current.value, profile),
            derive(next.value, profile),
          ]);
          current.value = next.value = repeat.value = "";
          const [password, newPassword] = await pending;
          await post("password", { password, newPassword, otp });
          dispose();
          onSignOut();
        });
      } else {
        const email = q("#member-email").value.trim(),
          role = q("#member-role").value;
        if (
          invites.some(
            (row) => row.email.toLowerCase() === email.toLowerCase(),
          ) &&
          !confirm(t("replace"))
        )
          return;
        run(async () =>
          showCode(await post("invite", { id, email, role }), email, role),
        );
      }
    });
    dialog.addEventListener("click", async (e) => {
      const control = e.target.closest("[data-member]");
      if (!control || busy || closed) return;
      switch (control.dataset.member) {
        case "close":
          return leave(true);
        case "back":
          return leave();
        case "refresh":
          return run(refresh);
        case "revoke": {
          const item = invites[Number(control.dataset.index)];
          if (!item || !confirm(t("revokeConfirm") + " " + item.email)) return;
          return run(async () => {
            await post("revoke", { id, inviteId: item.inviteId });
            await refresh();
            status("revoked");
          });
        }
        case "reveal":
          return showInvitation(q("#member-code").type === "password");
        case "copy": {
          const field = q("#member-code");
          showInvitation(false);
          try {
            await navigator.clipboard.writeText(inviteCode);
            if (field.isConnected) status("copied");
          } catch {
            if (field.isConnected) status("manual");
          }
          return;
        }
        case "done":
          inviteForm();
          return run(refresh);
      }
    });
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      leave();
    });
    dialog.addEventListener("close", dispose);
    addEventListener("pagehide", dispose, { once: true });
    addEventListener("atlas-session-end", dispose, { once: true });
    document.addEventListener("visibilitychange", conceal);
    dialog.showModal();
    if (member) {
      frame(factor ? "mfa" : "password", "");
      run(async () => {
        profile = await post("profile");
        if (factor) factorForm();
        else passwordForm();
      }).then(() => q("#member-current")?.focus());
    } else {
      inviteForm();
      run(refresh);
    }
  }
  window.AtlasMembers = Object.freeze({ open, t });
})();
