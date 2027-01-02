// Client templates contain placeholders only. No generated credential enters
// a URL, a stored preference, an HTML attribute or a configuration file.
(() => {
  "use strict";
  const protocol = "2026-07-28";
  const t = window.AtlasI18n.t;
  window.AtlasI18n.register({
    "Limiter les champs lisibles": ["Restrict readable fields", "Restringir campos legibles"],
    "Champs lisibles : {0}": ["Readable fields: {0}", "Campos legibles: {0}"],
    "Choisissez au moins un champ lisible. Pour un jeton d’édition, choisissez aussi des champs modifiables parmi ces champs.": ["Select at least one readable field. For an edit token, also select writable fields from those fields.", "Selecciona al menos un campo legible. Para un token de edición, selecciona también campos editables entre ellos."],
    "Le nom de la base, les identifiants, la version et le nombre de fiches restent visibles. Notes, pièces jointes, vues enregistrées et formules sont exclues.": ["The database name, IDs, version and record count remain visible. Notes, attachments, saved views and formulas are excluded.", "El nombre de la base, los identificadores, la versión y el número de registros siguen visibles. Se excluyen notas, archivos adjuntos, vistas guardadas y fórmulas."],
    "Ces limites concernent les jetons. Désactivez-les pour autoriser la lecture complète avec OAuth.": ["Column limits apply to tokens. Turn them off to approve full database reads with OAuth.", "Los límites se aplican a los tokens. Desactívalos para aprobar la lectura completa con OAuth."],
    "Limiter les champs modifiables": ["Restrict writable fields", "Restringir campos editables"],
    "Modifier les fiches existantes": ["Edit existing records", "Editar registros existentes"],
    "Autorisation invalide · révoquer": ["Invalid grant · revoke", "Permiso no válido · revocar"],
    "Lecture de toute la base. Seuls les champs sélectionnés sont modifiables.": ["Read the entire database. Only selected fields can be edited.", "Leer toda la base. Solo se pueden editar los campos seleccionados."],
    "Choisissez au moins un champ modifiable parmi les champs lisibles.": ["Select at least one writable field from the readable fields.", "Selecciona al menos un campo editable entre los campos legibles."],
    "Choisissez au moins un champ. La lecture reste inchangée.": ["Select at least one field. Read access stays the same.", "Selecciona al menos un campo. El acceso de lectura no cambia."],
    "Champs modifiables : {0}": ["Writable fields: {0}", "Campos editables: {0}"],
    "Tous les champs modifiables": ["All writable fields", "Todos los campos editables"],
    "La création de fiches nécessite le champ titre.": ["Adding records requires the title field.", "Para añadir registros se necesita el campo título."],
    "Notes": ["Notes", "Notas"],
    "Icône": ["Icon", "Icono"],
    "Arrière-plan": ["Background", "Fondo"],
    "Titre": ["Title", "Título"],
    "Statut": ["Status", "Estado"],
    "Priorité": ["Priority", "Prioridad"],
    "Échéance": ["Due date", "Fecha límite"],
    "Responsable": ["Assignee", "Responsable"],
    "Importer depuis Notion": ["Import from Notion", "Importar desde Notion"],
    Connexion: ["Connect", "Conectar"],
    "Accès actifs": ["Access", "Accesos"],
    Applications: ["Apps", "Aplicaciones"],
    "Client MCP": ["MCP client", "Cliente MCP"],
    "Autre client HTTP": ["Other HTTP client", "Otro cliente HTTP"],
    "Rechercher une page ou une base": [
      "Find a page or database",
      "Buscar página o base",
    ],
    "Plus de 80 résultats. Précisez la recherche.": [
      "Over 80 matches. Narrow your search.",
      "Más de 80 resultados. Afina la búsqueda.",
    ],
    "Portée de l’accès": ["Access scope", "Alcance del acceso"],
    "Une page ou base": ["One page or database", "Una página o base"],
    "Tout l’espace": ["Whole workspace", "Todo el espacio"],
    "Créer un jeton de lecture": [
      "Create read token",
      "Crear token de lectura",
    ],
    "Créer un jeton d’édition": ["Create edit token", "Crear token de edición"],
    "Choisissez une portée et une durée. Utilisez un jeton différent par agent.":
      [
        "Choose a scope and duration. Use one token per agent.",
        "Elige el acceso y la duración. Usa un token por agente.",
      ],
    "Copiez le jeton maintenant. Atlas ne le réaffichera pas.": [
      "Copy this token now. Atlas won’t show it again.",
      "Copia el token ahora. Atlas no volverá a mostrarlo.",
    ],
    "Afficher le jeton": ["Reveal token", "Mostrar token"],
    "Copie indisponible. Affichez le jeton pour le copier manuellement.": [
      "Copy unavailable. Reveal the token to copy it manually.",
      "No se puede copiar. Muestra el token para copiarlo manualmente.",
    ],
    "Masquer le jeton": ["Hide token", "Ocultar token"],
    "Configuration du client": ["Client setup", "Configuración del cliente"],
    "Ajoutez ce bloc à config.toml et définissez ATLAS_TOKEN dans l’environnement de Codex.":
      [
        "Add this block to config.toml and set ATLAS_TOKEN in the Codex environment.",
        "Añade este bloque a config.toml y define ATLAS_TOKEN en el entorno de Codex.",
      ],
    "Ajoutez cette configuration à mcp.json. Saisissez le jeton seul à l’invite.":
      [
        "Merge into mcp.json. Enter the raw token when prompted.",
        "Combina esta configuración en mcp.json. Introduce solo el token cuando se solicite.",
      ],
    "Exemple HTTP. Adaptez la référence à ATLAS_TOKEN au gestionnaire de secrets du client.":
      [
        "HTTP example. Adapt the ATLAS_TOKEN reference to your client’s secret store.",
        "Ejemplo HTTP. Adapta la referencia ATLAS_TOKEN al gestor de secretos de tu cliente.",
      ],
    "Utilisez le chemin absolu du dépôt local et fournissez ATLAS_TOKEN au processus Node.js.":
      [
        "Use the absolute path to the local repository and provide ATLAS_TOKEN to the Node.js process.",
        "Usa la ruta absoluta del repositorio local y proporciona ATLAS_TOKEN al proceso Node.js.",
      ],
    "Définissez ATLAS_TOKEN dans le terminal. Cette requête lit au plus cinq titres.":
      [
        "Set ATLAS_TOKEN in your shell. This request reads up to five titles.",
        "Define ATLAS_TOKEN en la terminal. Esta petición lee hasta cinco títulos.",
      ],
    Découverte: ["Discovery", "Detección"],
    Outils: ["Tools", "Herramientas"],
    Portée: ["Scope", "Alcance"],
    "Révoquer les {0} accès affichés": [
      "Revoke {0} listed connections",
      "Revocar las {0} conexiones mostradas",
    ],
    "Révoquer les {0} jetons affichés pour cet espace ? Les agents concernés devront se reconnecter.":
      [
        "Revoke the {0} listed tokens for this workspace? Those agents will need new tokens.",
        "¿Revocar los {0} tokens mostrados de este espacio? Esos agentes necesitarán nuevos tokens.",
      ],
    "Accès en écriture": ["Can write", "Puede escribir"],
    "Ajout et modification de fiches": [
      "Add and edit records",
      "Añadir y editar registros",
    ],
    "Lecture de cette base. Le jeton d’édition permet aussi d’ajouter et de modifier ses fiches. Schéma et sous-pages exclus de l’édition.":
      [
        "Read this database. An edit token can also add and update its records. It cannot edit properties or subpages.",
        "Lee esta base. Un token de edición también permite añadir y actualizar registros. No puede editar propiedades ni subpáginas.",
      ],
    "Dernière utilisation vers {0}": [
      "Last used around {0}",
      "Último uso hacia {0}",
    ],
    "Aucune utilisation enregistrée": [
      "No usage recorded",
      "Sin uso registrado",
    ],
    "Suivi indisponible": ["Usage unavailable", "Seguimiento no disponible"],
    "Expire sous 72 h": ["Expires within 72 hours", "Caduca en 72 h o menos"],
    "Autoriser un client OAuth": ["Approve an OAuth client", "Autorizar un cliente OAuth"],
    "Utilisez les identifiants fournis par votre fournisseur OAuth.": [
      "Use the client ID and subject from your OAuth provider.",
      "Usa el ID de cliente y el identificador de sujeto de tu proveedor OAuth.",
    ],
    "Émetteur OAuth": ["OAuth issuer", "Emisor OAuth"],
    "Ressource OAuth": ["OAuth resource", "Recurso OAuth"],
    "Identifiant du client": ["Client ID", "ID de cliente"],
    "Identifiant du sujet OAuth": ["OAuth subject ID", "ID de sujeto OAuth"],
    "Nom du client OAuth": ["OAuth client name", "Nombre del cliente OAuth"],
    "Choisissez une seule page ou base dans la portée ci-dessus.": [
      "Choose one page or database in the access scope above.",
      "Elige una sola página o base en el alcance de acceso de arriba.",
    ],
    "J’autorise ce client à consulter uniquement {0}.": [
      "I approve read-only access to {0} for this client.",
      "Autorizo a este cliente a consultar únicamente {0}.",
    ],
    "Autoriser l’accès en lecture": ["Approve read-only access", "Autorizar acceso de lectura"],
    "Autorisation en cours…": ["Approving access…", "Autorizando acceso…"],
    "Impossible de confirmer l’autorisation OAuth.": [
      "Could not confirm OAuth approval.",
      "No se pudo confirmar la autorización OAuth.",
    ],
    "Révoquez l’autorisation existante dans Accès avant de changer la portée de ce client.": [
      "Revoke the existing approval in Access before changing this client’s scope.",
      "Revoca la autorización existente en Accesos antes de cambiar el alcance de este cliente.",
    ],
    "OAuth en lecture seule": ["Read-only OAuth", "OAuth de solo lectura"],
    "Révoquer les {0} connexions affichées pour cet espace ? Les clients concernés devront être autorisés à nouveau.": [
      "Revoke the {0} listed connections for this workspace? These clients will need new approval.",
      "¿Revocar las {0} conexiones de este espacio? Estos clientes necesitarán una nueva autorización.",
    ],
    "Sans accès au coffre chiffré. L’import Notion utilise un jeton distinct.":
      [
        "No access to the encrypted vault. Notion import uses a separate token.",
        "Sin acceso a la bóveda cifrada. La importación de Notion usa otro token.",
      ],
  });

  function templates(origin) {
    const url = origin + "/v1/mcp";
    const json = (obj) => JSON.stringify(obj, null, 2);
    return {
      codex: [
        "Codex",
        "Ajoutez ce bloc à config.toml et définissez ATLAS_TOKEN dans l’environnement de Codex.",
        "[mcp_servers.atlas]\nurl = " +
          JSON.stringify(url) +
          '\nbearer_token_env_var = "ATLAS_TOKEN"',
      ],
      vscode: [
        "VS Code",
        "Ajoutez cette configuration à mcp.json. Saisissez le jeton seul à l’invite.",
        json({
          inputs: [
            {
              id: "atlas-token",
              type: "promptString",
              description: "Atlas token",
              password: true,
            },
          ],
          servers: {
            atlas: {
              type: "http",
              url,
              headers: { Authorization: "Bearer ${input:atlas-token}" },
            },
          },
        }),
      ],
      http: [
        t("Autre client HTTP"),
        "Exemple HTTP. Adaptez la référence à ATLAS_TOKEN au gestionnaire de secrets du client.",
        json({
          mcpServers: {
            atlas: {
              type: "http",
              url,
              headers: { Authorization: "Bearer ${ATLAS_TOKEN}" },
            },
          },
        }),
      ],
      stdio: [
        "MCP · stdio",
        "Utilisez le chemin absolu du dépôt local et fournissez ATLAS_TOKEN au processus Node.js.",
        json({
          mcpServers: {
            atlas: {
              command: "node",
              args: ["/path/to/atlas-community/scripts/mcp-stdio.mjs"],
              env: { ATLAS_URL: origin },
            },
          },
        }),
      ],
      rest: [
        "REST · curl",
        "Définissez ATLAS_TOKEN dans le terminal. Cette requête lit au plus cinq titres.",
        "printf 'Authorization: Bearer %s\\n' \"$ATLAS_TOKEN\" | \\\n  curl -fsS -H @- -H 'Content-Type: application/json' \\\n  --data '{\"limit\":5}' " +
          JSON.stringify(origin + "/v1/list_pages"),
      ],
    };
  }
  function settings(esc) {
    const options = templates(location.origin);
    return `<details class="agent-guide"><summary>${t("Configuration du client")}</summary>
      <label>${t("Client MCP")}<select id="agent-client" data-native>${Object.entries(
        options,
      )
        .map(([id, [name]]) => `<option value="${id}">${esc(name)}</option>`)
        .join("")}</select></label>
      <div class="agent-example"></div></details>`;
  }
  function attachSettings(root, esc, mini) {
    const select = root.querySelector("#agent-client");
    const options = templates(location.origin);
    const render = () => {
      const [, hint, config] = options[select.value];
      root.querySelector(".agent-example").innerHTML =
        `<div class="line"><small>${esc(t(hint))}</small>${mini("copy-url", "copy", t("Copier la configuration"), config)}</div><pre dir="ltr">${esc(config)}</pre>`;
    };
    select.onchange = render;
    render();
  }

  function accessChoices(w, pages) {
    const excluded = new Set([
      ...(w.restricted || []),
      ...(w.restrictedRoots || []),
      ...(w.privatePageIds || []),
    ]);
    const byId = new Map(pages.map((x) => [x.id, x]));
    const allowed = new Map();
    for (const page of pages) {
      let x = page;
      for (let depth = 0; depth <= 80; depth++) {
        if (!x || x.deleted || excluded.has(x.id)) break;
        if (!x.parent) {
          allowed.set(page.id, page);
          break;
        }
        x = byId.get(x.parent);
      }
    }
    return allowed;
  }

  const durations = [1, 7, 30, 90];
  const durationOptions = () =>
    durations
      .map((days) =>
        `<option value="${days}" ${days === 7 ? "selected" : ""}>${days === 1 ? t("1 jour") : t("{0} jours", days)}</option>`,
      )
      .join("");

  function oauthSetup(oauth, esc) {
    return `<details class="agent-guide agent-oauth"><summary>${t("Autoriser un client OAuth")}</summary>
      <small>${t("Utilisez les identifiants fournis par votre fournisseur OAuth.")}</small>
      <dl><dt>${t("Émetteur OAuth")}</dt><dd><code dir="ltr">${esc(oauth.issuer)}</code></dd>
      <dt>${t("Ressource OAuth")}</dt><dd><code dir="ltr">${esc(oauth.resource)}</code></dd></dl>
      <form autocomplete="off" aria-label="${esc(t("Autoriser un client OAuth"))}">
        <fieldset>
          <label>${t("Nom du client OAuth")}<input name="label" required maxlength="80" autocomplete="off"></label>
          <label>${t("Identifiant du client")}<input name="clientId" required maxlength="255" autocomplete="off" spellcheck="false"></label>
          <label>${t("Identifiant du sujet OAuth")}<input name="subject" required maxlength="255" autocomplete="off" spellcheck="false"></label>
          <label>${t("Durée de l’accès")}<select name="days" data-native>${durationOptions()}</select></label>
          <label class="agent-oauth-confirm"><input type="checkbox" name="confirmed" required><span></span></label>
          <button type="submit" class="act blue" disabled>${t("Autoriser l’accès en lecture")}</button>
        </fieldset>
        <small class="agent-oauth-status" role="status"></small>
      </form>
    </details>`;
  }

  function attachOAuth(form, scopeLabel, approve, onApproved) {
    const { label, clientId, subject, days, confirmed } = form.elements;
    const checkboxText = form.querySelector(".agent-oauth-confirm span");
    const fieldset = form.querySelector("fieldset");
    const submit = form.querySelector('button[type="submit"]');
    const status = form.querySelector(".agent-oauth-status");
    let selected;
    const valid = ({ value, maxLength }) =>
      value.trim().length > 0 && value.trim().length <= maxLength && !/[\x00-\x1f\x7f]/.test(value);
    const ready = () =>
      selected && confirmed.checked && [label, clientId, subject].every(valid) &&
      durations.includes(Number(days.value));
    const sync = () => {
      confirmed.disabled = !selected;
      checkboxText.textContent = selected
        ? t("J’autorise ce client à consulter uniquement {0}.", scopeLabel(selected))
        : t("Choisissez une seule page ou base dans la portée ci-dessus.");
      submit.disabled = fieldset.disabled || !ready();
    };
    form.oninput = (event) => {
      if (event.target !== confirmed) confirmed.checked = false;
      status.textContent = "";
      sync();
    };
    days.onchange = () => {
      confirmed.checked = false;
      sync();
    };
    form.onsubmit = async (event) => {
      event.preventDefault();
      if (fieldset.disabled || !ready() || !form.checkValidity()) return;
      const details = {
        clientId: clientId.value.trim(),
        subject: subject.value.trim(),
        pageId: selected.id,
        label: label.value.trim(),
        days: Number(days.value),
      };
      fieldset.disabled = true;
      sync();
      status.textContent = t("Autorisation en cours…");
      try {
        const keys = await approve(details);
        form.reset();
        status.textContent = "";
        onApproved(keys);
      } catch (error) {
        confirmed.checked = false;
        status.textContent = error?.status === 409
          ? t("Révoquez l’autorisation existante dans Accès avant de changer la portée de ce client.")
          : t("Impossible de confirmer l’autorisation OAuth.");
      } finally {
        fieldset.disabled = false;
        sync();
      }
    };
    return (page) => {
      if (selected?.id !== page?.id) confirmed.checked = false;
      selected = page;
      sync();
    };
  }

  function writableFields(page) {
    const builtins = [["title", "Titre"], ["status", "Statut"], ["priority", "Priorité"], ["due", "Échéance"], ["assignee", "Responsable"], ["notes", "Notes"], ["emoji", "Icône"], ["background", "Arrière-plan"]];
    const seen = new Set(builtins.map(([id]) => id));
    const reserved = new Set(["__proto__", "constructor", "prototype", "id", "deleted", "atlasArchived", "nextOffset", "notesHTML", "notionMedia", "recordSupplement", "comments", "attachments", "notes", "emoji", "icon", "cover", "coverPosition", "coverImage", "coverPhoto", "coverStyle", "cellStyles", "background"]);
    const fields = builtins.map(([id, name]) => ({ id, name: t(name) }));
    const aliases = new Set(
      Object.entries(page?.db?.fieldAliases || {})
        .filter(([id]) => ["status", "priority", "due", "assignee"].includes(id))
        .map(([, alias]) => alias),
    );
    const types = new Set(["text", "number", "select", "multi_select", "status", "date", "datetime", "person", "checkbox", "url", "email", "phone"]);
    const properties = Array.isArray(page?.db?.properties) ? page.db.properties : [];
    const counts = new Map();
    for (const field of properties) counts.set(field?.id, (counts.get(field?.id) || 0) + 1);
    for (const field of properties) {
      if (typeof field?.id !== "string" || seen.has(field.id) || reserved.has(field.id) || aliases.has(field.id) || counts.get(field.id) > 1 || !types.has(field.type)) continue;
      seen.add(field.id);
      fields.push({ id: field.id, name: field.name || field.id });
    }
    return fields;
  }
  function readableFields(page) {
    return writableFields(page).filter((field) => !["notes", "emoji", "background"].includes(field.id));
  }
  function readSummary(ids, page) {
    if (!Array.isArray(ids)) return "";
    if (!ids.length) return t("Autorisation invalide · révoquer");
    const names = new Map(readableFields(page).map((field) => [field.id, field.name]));
    return t("Champs lisibles : {0}", ids.map((id) => `${names.get(id) || id} (${id})`).join(", "));
  }
  function selectedReadFields(root) {
    const restrict = root.querySelector("#agent-read-restrict");
    if (!restrict || restrict.disabled || !restrict.checked) return undefined;
    return [...root.querySelectorAll("#agent-read-fields input:checked")].map((el) => el.value);
  }
  function fieldSummary(ids, page) {
    if (!Array.isArray(ids)) return t("Tous les champs modifiables");
    if (!ids.length) return t("Autorisation invalide · révoquer");
    const names = new Map(writableFields(page).map((field) => [field.id, field.name]));
    return t("Champs modifiables : {0}", ids.map((id) => `${names.get(id) || id} (${id})`).join(", "));
  }
  const recordActions = (ids) =>
    Array.isArray(ids) && !ids.includes("title")
      ? "Modifier les fiches existantes"
      : "Ajout et modification de fiches";
  function selectedFields(root) {
    const restrict = root.querySelector("#agent-restrict");
    if (!restrict || restrict.disabled || !restrict.checked) return undefined;
    return [...root.querySelectorAll("#agent-field-scope .agent-fields-list input:checked")].map((el) => el.value);
  }

  function connect({
    w,
    pages,
    p,
    keys,
    box,
    btn,
    mini,
    esc,
    me,
    modal,
    revoke,
    start,
    oauth,
    approveOAuth,
  }) {
    const eligible = accessChoices(w, pages);
    const everyone = t("Toutes les pages autorisées de cet espace");
    const titleOf = (x) =>
      x ? x.title || t("Sans titre") : t("Page indisponible");
    const origin = location.origin;
    const endpoint = (caption, path) =>
      `<div class="endpoint"><div><b>${caption}</b><code>${esc(origin + path)}</code></div>${mini("copy-url", "copy", t("Copier ") + caption, origin + path)}</div>`;
    const oauthEnabled = Boolean(oauth?.issuer && oauth?.resource && typeof approveOAuth === "function");
    const formatTime = new Intl.DateTimeFormat(window.AtlasI18n.locale, {
      dateStyle: "medium",
      timeStyle: "short",
    });
    const usage = (key) => {
      if (key.lastUsed === undefined) return t("Suivi indisponible");
      const last = key.lastUsed;
      return Number.isSafeInteger(last) && last > 0 && last <= 8640000000000000
        ? t("Dernière utilisation vers {0}", formatTime.format(last))
        : t("Aucune utilisation enregistrée");
    };
    const label = (x) => {
      const parent = eligible.get(x.parent);
      return (
        (parent ? titleOf(parent) + " / " : "") +
        titleOf(x) +
        " · " +
        x.id.slice(-6)
      );
    };
    const tabs = {
      connect: t("Connexion"),
      access: t("Accès actifs"),
      apps: t("Applications"),
    };
    box(
      t("Agents et applications"),
      `<div class="connection agent-hub">
      <div class="agent-tabs" role="group" aria-label="${esc(t("Agents et applications"))}">${Object.entries(
        tabs,
      )
        .map(
          ([id, caption]) =>
            `<button type="button" data-tab="${id}">${esc(caption)}</button>`,
        )
        .join("")}</div>
      <section data-pane="connect">
        ${endpoint(t("MCP par HTTP"), "/v1/mcp")}
        ${settings(esc)}
        <hr><strong>${t("Nouvelle connexion")}</strong> <span class="agent-space">${esc(w.name)}</span>
        <small>${t("Choisissez une portée et une durée. Utilisez un jeton différent par agent.")}</small>
        <label>${t("Application ou agent")}<input id="keylabel" maxlength="80" autocomplete="off" placeholder="${t("Nom, projet ou usage")}"></label>
        <label>${t("Portée de l’accès")}<select data-native id="agent-scope"><option value="one">${t("Une page ou base")}</option><option value="all">${t("Tout l’espace")}</option></select></label>
        <div id="agent-picker">
          ${eligible.size > 12 ? `<input type="search" autocomplete="off" aria-label="${t("Rechercher une page ou une base")}" placeholder="${t("Rechercher une page ou une base")}" id="agent-filter">` : ""}
          <select data-native aria-label="${t("Accès limité à")}" id="keyscope"></select>
          <small id="agent-limit" role="status"></small>
        </div>
        <small id="scope-note" aria-live="polite"></small>
        <div id="agent-read-scope" hidden>
          <label class="agent-field-option"><input id="agent-read-restrict" type="checkbox"><span>${t("Limiter les champs lisibles")}</span></label>
          <div id="agent-read-detail" hidden><small>${t("Choisissez au moins un champ lisible. Pour un jeton d’édition, choisissez aussi des champs modifiables parmi ces champs.")}</small>
          <fieldset id="agent-read-fields" class="agent-fields-list" aria-label="${esc(t("Champs lisibles : {0}", ""))}"></fieldset>
          <small>${t("Le nom de la base, les identifiants, la version et le nombre de fiches restent visibles. Notes, pièces jointes, vues enregistrées et formules sont exclues.")}</small>
          ${oauthEnabled ? `<small>${t("Ces limites concernent les jetons. Désactivez-les pour autoriser la lecture complète avec OAuth.")}</small>` : ""}</div>
        </div>
        <div id="agent-field-scope" hidden>
          <label class="agent-field-option"><input id="agent-restrict" type="checkbox"><span>${t("Limiter les champs modifiables")}</span></label>
          <div class="agent-field-detail" hidden><small id="agent-write-help">${t("Choisissez au moins un champ. La lecture reste inchangée.")}</small>
          <fieldset class="agent-fields-list" aria-label="${esc(t("Champs modifiables : {0}", ""))}"></fieldset>
          <small>${t("La création de fiches nécessite le champ titre.")}</small></div>
        </div>
        <label>${t("Durée de l’accès")}<select data-native id="keydays">${durationOptions()}</select></label>
        <div class="agent-buttons">${btn("key", "book", t("Créer un jeton de lecture"), "viewer", "blue")}${btn("key", "pen", t("Créer un jeton d’édition"), "editor")}</div>
        ${oauthEnabled ? oauthSetup(oauth, esc) : ""}
      </section>
      <section data-pane="access" hidden></section>
      <section data-pane="apps" hidden>
        ${btn("prefs", "bolt", me.gemini ? t("Gemini connecté") : t("Configurer Gemini"), "", "nest")}
        ${btn("unsplash-settings", "li:image", "Unsplash", "", "nest")}
        ${btn("notion-import", "book", t("Importer depuis Notion"), "", "nest")}
        <hr>${endpoint(t("API REST · POST"), "/v1/")}
        <a class="act" href="/openapi.json" target="_blank" rel="noopener noreferrer">${t("Spécification OpenAPI")}</a>
      </section>
      <small class="agent-boundary">${t("Sans accès au coffre chiffré. L’import Notion utilise un jeton distinct.")}</small>
    </div>`,
    );
    const root = modal.querySelector(".agent-hub");
    const get = (s) => root.querySelector(s);
    attachSettings(root, esc, mini);
    function open(id) {
      for (const pane of root.querySelectorAll("[data-pane]"))
        pane.hidden = pane.dataset.pane !== id;
      for (const tab of root.querySelectorAll("[data-tab]"))
        tab.setAttribute("aria-pressed", String(tab.dataset.tab === id));
      modal.scrollTop = 0;
    }
    for (const tab of root.querySelectorAll("[data-tab]"))
      tab.onclick = () => open(tab.dataset.tab);
    const accessTab = get('[data-tab="access"]');
    const accessPane = get('[data-pane="access"]');
    function renderAccess(grants) {
      accessTab.textContent = `${tabs.access} (${grants.length})`;
      const rows = [...grants].sort((a, b) => a.expires - b.expires).map((k) => {
        const writable = k.role === "editor" && k.oauth !== true;
        const mode = k.oauth === true
          ? t("OAuth en lecture seule")
          : writable
            ? k.scope === "database" ? t(recordActions(k.writeFields)) : t("Accès en écriture")
            : t("Lecture");
        return `<div class="line agent-token"><div><strong>${esc(k.label)}</strong><small>${esc(k.pid ? titleOf(eligible.get(k.pid)) : everyone)}</small>
          <small><span class="agent-role ${writable ? "write" : ""}">${mode}</span> · ${t("expire le")} ${esc(formatTime.format(k.expires))}</small>
          ${k.oauth !== true && Array.isArray(k.readFields) ? `<small>${esc(readSummary(k.readFields, eligible.get(k.pid)))}</small>` : ""}
          ${writable && k.scope === "database" ? `<small>${esc(fieldSummary(k.writeFields, eligible.get(k.pid)))}</small>` : ""}
          <small class="agent-last-used">${esc(usage(k))}</small>
          ${k.expiringSoon ? `<small class="agent-expiry">${t("Expire sous 72 h")}</small>` : ""}</div>
          ${mini("unkey", "trash", t("Révoquer") + " · " + k.label, k.hash)}</div>`;
      });
      accessPane.innerHTML = `<div class="conn-heading">${esc(w.name)}</div>
        ${rows.join("") || `<small>${t("Aucune connexion active")}</small>`}
        ${grants.length > 1 && grants.length <= 1000 ? `<button type="button" class="act agent-bulk">${t("Révoquer les {0} accès affichés", grants.length)}</button>` : ""}`;
      const bulk = get(".agent-bulk");
      if (bulk) bulk.onclick = async () => {
        const message = grants.some((k) => k.oauth === true)
          ? "Révoquer les {0} connexions affichées pour cet espace ? Les clients concernés devront être autorisés à nouveau."
          : "Révoquer les {0} jetons affichés pour cet espace ? Les agents concernés devront se reconnecter.";
        if (!confirm(t(message, grants.length))) return;
        bulk.disabled = true;
        try {
          await revoke(grants.map((k) => k.hash));
        } finally {
          bulk.disabled = false;
        }
      };
    }
    renderAccess(keys);
    open(start || "connect");
    const oauthForm = get(".agent-oauth form");
    const syncOAuth = oauthForm && attachOAuth(oauthForm, label, approveOAuth, (grants) => {
      if (!root.isConnected || !modal.open) return;
      if (Array.isArray(grants)) renderAccess(grants);
      open("access");
      accessTab.focus();
    });
    const type = get("#agent-scope"),
      scope = get("#keyscope"),
      filter = get("#agent-filter");
    let fieldPage;
    const restrict = get("#agent-restrict"), fieldScope = get("#agent-field-scope"), detail = get(".agent-field-detail"), fieldList = get("#agent-field-scope .agent-fields-list");
    const readRestrict = get("#agent-read-restrict"), readScope = get("#agent-read-scope"), readDetail = get("#agent-read-detail"), readList = get("#agent-read-fields");
    function syncFields(chosen, all) {
      const available = !all && !!chosen?.db;
      fieldScope.hidden = readScope.hidden = !available;
      readRestrict.disabled = !available;
      restrict.disabled = !available;
      if (fieldPage !== chosen?.id || !available) {
        restrict.checked = readRestrict.checked = false;
        readList.innerHTML = available
          ? readableFields(chosen)
              .map(
                (f) =>
                  `<label class="agent-field-option"><input type="checkbox" value="${esc(f.id)}"><span>${esc(f.name)} <small>(${esc(f.id)})</small></span></label>`,
              )
              .join("")
          : "";
        fieldPage = available ? chosen.id : undefined;
        fieldList.innerHTML = available
          ? writableFields(chosen)
              .map(
                (f) =>
                  `<label class="agent-field-option"><input type="checkbox" value="${esc(f.id)}"><span>${esc(f.name)} <small>(${esc(f.id)})</small></span></label>`,
              )
              .join("")
          : "";
      }
      detail.hidden = !available || !restrict.checked;
      readDetail.hidden = !available || !readRestrict.checked;
      get("#agent-write-help").textContent = t(
        readRestrict.checked
          ? "Choisissez au moins un champ modifiable parmi les champs lisibles."
          : "Choisissez au moins un champ. La lecture reste inchangée.",
      );
      const reads = selectedReadFields(root);
      const allowed = reads && new Set(reads);
      for (const input of fieldList.querySelectorAll("input")) {
        input.disabled = !!allowed && !allowed.has(input.value);
        if (input.disabled) input.checked = false;
      }
      const selected = selectedFields(root);
      get('[data-v="viewer"]').disabled =
        (!all && !chosen) || (Array.isArray(reads) && !reads.length);
      get('[data-v="editor"]').disabled =
        (!available && !all) ||
        (Array.isArray(selected) && !selected.length) ||
        (Array.isArray(reads) &&
          (!reads.length ||
            !Array.isArray(selected) ||
            !selected.length ||
            selected.some((id) => !reads.includes(id))));
    }
    readList.onchange = fieldList.onchange = () =>
      syncFields(eligible.get(scope.value), type.value === "all");
    const summary = () => {
      const editing = get('[data-v="editor"]');
      const all = type.value === "all";
      const chosen = eligible.get(scope.value);
      editing.disabled = editing.hidden = !all && !chosen?.db;
      get('[data-v="viewer"]').disabled = !all && !chosen;
      syncFields(chosen, all);
      // OAuth approvals currently cover a whole target. Never let a checked
      // column restriction look like it applies to an OAuth approval.
      const oauthPanel = get(".agent-oauth");
      if (oauthPanel) oauthPanel.hidden = readRestrict.checked;
      syncOAuth?.(all || readRestrict.checked ? undefined : chosen);
      get("#scope-note").textContent = all
        ? t("Les pages restreintes sont exclues.")
        : !chosen
          ? t("Choisir une page ou une base")
          : chosen.db && readRestrict.checked
            ? t(
                "Le nom de la base, les identifiants, la version et le nombre de fiches restent visibles. Notes, pièces jointes, vues enregistrées et formules sont exclues.",
              )
            : chosen.db && restrict.checked
              ? t(
                  "Lecture de toute la base. Seuls les champs sélectionnés sont modifiables.",
                )
              : chosen.db
                ? t(
                    "Lecture de cette base. Le jeton d’édition permet aussi d’ajouter et de modifier ses fiches. Schéma et sous-pages exclus de l’édition.",
                  )
                : t("Lecture de cette page uniquement, sans ses sous-pages.");
    };
    readRestrict.onchange = restrict.onchange = summary;
    function populate() {
      const all = type.value === "all";
      get("#agent-picker").hidden = all;
      if (all) scope.replaceChildren(new Option(everyone, ""));
      else {
        const q = filter?.value.trim().toLocaleLowerCase() || "";
        const current = !q && eligible.get(p?.id);
        const options = [];
        if (current) options.push(new Option(label(current), current.id));
        for (const x of eligible.values()) {
          if (current === x) continue;
          const name = label(x);
          if (!q || name.toLocaleLowerCase().includes(q))
            options.push(new Option(name, x.id));
          if (options.length > 80) break;
        }
        get("#agent-limit").textContent =
          options.length > 80
            ? t("Plus de 80 résultats. Précisez la recherche.")
            : "";
        if (!current) {
          const placeholder = new Option(
            options.length
              ? t("Choisir une page ou une base")
              : t("Aucun résultat"),
            "-",
          );
          placeholder.disabled = true;
          options.unshift(placeholder);
        }
        scope.replaceChildren(...options.slice(0, current ? 80 : 81));
        scope.selectedIndex = 0;
      }
      summary();
    }
    type.onchange = populate;
    scope.onchange = summary;
    if (filter) filter.oninput = populate;
    populate();
  }
  async function check(token, pageId, role, progress, signal, writeFields, readFields) {
    let n = 0;
    const prefix = "io.modelcontextprotocol/";
    async function call(method, params = {}) {
      const id = ++n;
      const response = await fetch("/v1/mcp", {
        method: "POST",
        mode: "same-origin",
        credentials: "omit",
        redirect: "error",
        cache: "no-store",
        referrerPolicy: "origin",
        signal,
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          Authorization: "Bearer " + token,
          "MCP-Protocol-Version": protocol,
          "Mcp-Method": method,
          ...(method === "tools/call" ? { "Mcp-Name": params.name } : {}),
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          params: {
            ...params,
            _meta: {
              [prefix + "protocolVersion"]: protocol,
              [prefix + "clientCapabilities"]: {},
            },
          },
        }),
      });
      if (!response.ok) throw Error();
      const reply = await response.json();
      const result = reply?.result;
      if (
        reply?.jsonrpc !== "2.0" ||
        reply.id !== id ||
        reply.error ||
        result?.resultType !== "complete" ||
        result.isError ||
        result._meta?.[prefix + "serverInfo"]?.name !== "atlas"
      )
        throw Error();
      return result;
    }
    const server = await call("server/discover");
    if (
      !server.supportedVersions?.includes(protocol) ||
      !server.capabilities?.tools
    )
      throw Error();
    progress(0, protocol);
    const { tools } = await call("tools/list");
    if (
      !Array.isArray(tools) ||
      !tools.some(
        (x) => x.name === "list_pages" && x.annotations?.readOnlyHint === true,
      ) ||
      !tools.every((x) => typeof x.annotations?.readOnlyHint === "boolean") ||
      tools.some((x) => !x.annotations.readOnlyHint) !== (role === "editor")
    )
      throw Error();
    if (pageId && role === "editor") {
      const writes = tools
        .filter((x) => !x.annotations.readOnlyHint)
        .map((x) => x.name);
      const creating = !Array.isArray(writeFields) || writeFields.includes("title");
      if (
        writes.length !== (creating ? 2 : 1) ||
        creating !== writes.includes("add_row") ||
        !writes.includes("update_row")
      )
        throw Error();
    }
    progress(1, tools.length);
    const { content } = await call("tools/call", {
      name: "list_pages",
      arguments: { limit: 2 },
    });
    const found = JSON.parse(content[0].text);
    if (
      !Array.isArray(found) ||
      (pageId && (found.length !== 1 || found[0].id !== pageId))
    )
      throw Error();
    if (pageId && (Array.isArray(readFields) || role === "editor" && Array.isArray(writeFields))) {
      const schema = await call("tools/call", {
        name: "get_schema",
        arguments: { id: pageId },
      });
      const actual = JSON.parse(schema.content[0].text);
      for (const [key, expected] of [["readFields", readFields], ["writeFields", writeFields]]) {
        if (Array.isArray(expected) && (!Array.isArray(actual[key]) || actual[key].length !== expected.length || !expected.every((id) => actual[key].includes(id)))) throw Error();
      }
    }
    progress(
      2,
      t(
        role === "editor"
          ? pageId
            ? recordActions(writeFields)
            : "Accès en écriture"
          : "Lecture",
      ),
    );
  }

  function showToken({ token, pageId, role, writeFields, readFields, page, box, esc, mini, ico, modal }) {
    const steps = ["Découverte", "Outils", "Portée"];
    box(
      t("Jeton d’accès"),
      `<div class="connection agent-hub" id="agent-secret">
      <p>${t("Copiez le jeton maintenant. Atlas ne le réaffichera pas.")}</p>
      ${Array.isArray(readFields) ? `<small>${esc(readSummary(readFields, page))}</small>` : ""}
      ${pageId && role === "editor" ? `<small>${esc(fieldSummary(writeFields, page))}</small>` : ""}
      <button type="button" class="act blue" id="token-only">${ico("copy")}${t("Copier le jeton seul")}</button>
      <button type="button" class="act" id="token-header">${ico("copy")}${t("Copier avec Bearer")}</button>
      <button type="button" class="act" aria-expanded="false" id="token-show">${t("Afficher le jeton")}</button>
      <input hidden readonly aria-label="${t("Jeton d’accès")}" autocomplete="off" spellcheck="false" id="link">
      <div role="status" id="agent-copy"></div>
      ${settings(esc)}
      <hr><button class="act" id="test-access">${ico("check")}${t("Vérifier en lecture")}</button>
      <ol class="agent-checks">${steps.map((step) => `<li>${t(step)} <strong>—</strong></li>`).join("")}</ol>
      <div id="token-result" role="status"></div>
    </div>`,
    );
    const pane = modal.querySelector("#agent-secret");
    attachSettings(pane, esc, mini);
    const get = (s) => pane.querySelector(s);
    const field = get("#link"),
      output = get("#token-result"),
      copyResult = get("#agent-copy");
    const toggle = get("#token-show");
    const controller = new AbortController();
    let timer;
    function display(visible) {
      clearTimeout(timer);
      field.value = visible ? "Bearer " + token : "";
      field.hidden = !visible;
      toggle.setAttribute("aria-expanded", String(visible));
      toggle.textContent = t(
        visible ? "Masquer le jeton" : "Afficher le jeton",
      );
      if (visible) timer = setTimeout(() => display(false), 30000);
    }
    toggle.onclick = () => {
      if (token) display(field.hidden);
    };
    document.addEventListener(
      "visibilitychange",
      () => {
        if (document.hidden) display(false);
      },
      { signal: controller.signal },
    );
    // Discard the credential synchronously on navigation or session end.
    // Back-forward cache restoration must not reactivate this panel.
    function discard() {
      token = "";
      display(false);
      controller.abort();
      removal.disconnect();
    }
    const removal = new MutationObserver(() => {
      if (!pane.isConnected || !modal.open) discard();
    });
    for (const event of ["pagehide", "atlas-session-end"])
      window.addEventListener(
        event,
        () => {
          discard();
          if (pane.isConnected && modal.open) modal.close();
        },
        { signal: controller.signal },
      );
    removal.observe(modal, {
      childList: true,
      attributes: true,
      attributeFilter: ["open"],
    });
    removal.observe(document.body, { childList: true });
    async function copy(header) {
      if (!token) return;
      display(false);
      try {
        await navigator.clipboard.writeText(header ? "Bearer " + token : token);
        if (token) copyResult.textContent = t("Jeton copié");
      } catch {
        if (!token) return;
        copyResult.textContent = t(
          "Copie indisponible. Affichez le jeton pour le copier manuellement.",
        );
      }
    }
    get("#token-only").onclick = () => copy(false);
    get("#token-header").onclick = () => copy(true);
    get("#test-access").onclick = async (e) => {
      const button = e.currentTarget;
      if (!token || button.disabled) return;
      button.disabled = true;
      const rows = pane.querySelectorAll("li strong");
      for (const row of rows) row.textContent = "—";
      let stage = 0;
      output.textContent = t("Vérification en cours…");
      const abort = new AbortController();
      const cancel = () => abort.abort();
      controller.signal.addEventListener("abort", cancel, { once: true });
      const timeout = setTimeout(cancel, 15000);
      try {
        await check(
          token,
          pageId,
          role,
          (step, value) => {
            rows[step].textContent = String(value);
            stage = step + 1;
          },
          abort.signal,
          writeFields,
          readFields,
        );
        output.textContent = t("Lecture MCP vérifiée");
      } catch {
        output.textContent =
          t(steps[stage]) +
          " · " +
          t("Lecture impossible. Vérifiez la portée et la validité du jeton.");
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        button.disabled = false;
      }
    };
  }
  window.AtlasAgentSetup = {
    connect,
    templates,
    showToken,
    check,
    accessChoices,
    writableFields, readableFields, fieldSummary, readSummary, selectedFields, selectedReadFields,
  };
})();
