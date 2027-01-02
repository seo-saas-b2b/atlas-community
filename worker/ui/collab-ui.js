function canAdmin() {
  return !shared && ["owner", "admin"].includes(w?.role);
}
function pageRole(page = p) {
  if (shared) return "viewer";
  if (!page) return w?.role;
  if (w.roles && Object.hasOwn(w.roles, page.id)) return w.roles[page.id];
  if (page.parent && find(page.parent)) return pageRole(find(page.parent));
  return w.role;
}
function canEdit(page = p) {
  return ["editor", "full", "admin", "owner"].includes(pageRole(page));
}
function canComment(page = p) {
  return canEdit(page) || ["content", "commenter"].includes(pageRole(page));
}
function canManage(page = p) {
  return canAdmin() || pageRole(page) === "full";
}
function canChangeRecords(page) {
  return canEdit(page) || pageRole(page) === "content";
}
function canCreate() {
  return canAdmin() || (!shared && w?.role === "editor");
}
function canContain(k) {
  if (!k) return canCreate();
  const target = find(k);
  return !!target && target.atlasSealed !== 1 && canEdit(target);
}
function discussionButton() {
  if (shared) return "";
  const count = w.commentCounts?.[p.id] || 0;
  return mini(
    "discuss",
    "chat",
    tr("Commentaires") + (count ? " · " + count : ""),
  ).replace("act small", "act small" + (count ? " has-comments" : ""));
}
function workspaceTree(row) {
  const teams = w.teams || [],
    teamRoots = new Set(Object.values(w.teamPages || {}).flat()),
    limited = new Set(w.restrictedRoots || []);
  const roots = pages.filter(
    (x) => !x.deleted && !x.parent && !teamRoots.has(x.id),
  );
  const personal = roots.filter((x) => limited.has(x.id)),
    other = roots.filter((x) => !limited.has(x.id));
  const heading = (name, action = "") =>
    `<div class="line group"><h5>${esc(name)}</h5>${action}</div>`;
  const tree = (ids) => ids.map((x) => row(x)).join("");
  const teamTree = teams
    .map((t) => {
      const teamList = (w.teamPages[t.id] || [])
        .map(find)
        .filter((x) => x && !x.deleted);
      const mine = t.members.find((x) => x.userId === me.user.id);
      if (!teamList.length && !mine && !canAdmin()) return "";
      const k = "team:" + t.id;
      const expanded = !collapsed.has(k);
      return `<div class="team-line">${teamList.length ? mini("fold", expanded ? "down" : "right", tr(expanded ? "Réduire" : "Déplier"), k) : ""}${btn("teams", t.icon, t.name, t.id, "team-name")}${canCreate() && (canAdmin() || mine?.role === "manager") ? mini("restricted", "plus", tr("Créer dans cette équipe"), t.id) : ""}${mini("teams", "more", tr("Gérer l’équipe"), t.id)}</div>${expanded ? teamList.map((x) => row(x, 1)).join("") : ""}`;
    })
    .join("");
  return (
    (w.role !== "guest" || teams.length
      ? heading(
          tr("Espaces d’équipe"),
          !teams.length && canAdmin()
            ? mini("create-team", "plus", tr("Nouvelle équipe"))
            : teams.length
              ? mini("teams", "more", tr("Parcourir les équipes"))
              : "",
        ) +
        (teamTree ||
          btn("teams", "team", tr("Parcourir les équipes"), "", "browse-teams"))
      : "") +
    (personal.length || canCreate()
      ? heading(
          tr("Accès restreint"),
          canCreate()
            ? mini("restricted", "plus", tr("Créer en accès restreint"))
            : "",
        ) + tree(personal)
      : "") +
    (other.length || canCreate()
      ? heading(
          w.role === "guest" ? tr("Partagé avec moi") : tr("Pages de l’espace"),
          canCreate() ? mini("new", "plus", tr("Créer")) : "",
        ) + tree(other)
      : "")
  );
}
function restrictedChoices(teamId, show = box) {
  const team = w.teams?.find((x) => x.id === teamId);
  show(
    team ? team.name : tr("Accès restreint"),
    "<p>" +
      esc(
        team
          ? tr(
              "Les membres de {0} pourront modifier le contenu. Les administrateurs gardent l’accès.",
              team.name,
            ) +
              (team.visibility === "open"
                ? " " +
                  tr(
                    "Tous les membres de l’espace pourront consulter cette page et rejoindre cette équipe.",
                  )
                : "")
          : tr(
              "Seuls vous et les administrateurs aurez accès à cette page. Vous pourrez ensuite la partager.",
            ),
      ) +
      "</p>" +
      btn("make-restricted", "page", tr("Page"), teamId) +
      btn("database-restricted", "table", tr("Base de données"), teamId) +
      (team ? "" : btn("make-sealed", "lock", tr("Page chiffrée"))),
  );
}
let accessPending = false;
async function refreshAccess() {
  const current = w,
    k = p?.id,
    top = $("main")?.scrollTop || 0;
  const fresh = await api("load", { id: w.id });
  if (w !== current) return;
  validate(fresh.data);
  $("#body")?._editorCleanup?.();
  $("#body")?._dbCleanup?.();
  titleObserver?.disconnect();
  w = fresh;
  adoptData();
  p =
    pages.find((x) => x.id === k && !x.deleted) ||
    pages.find((x) => !x.deleted);
  ro = !canEdit();
  nav();
  content();
  if (p?.id === k) $("main").scrollTop = top;
  else if (!modal.open) openPage(p?.id);
}
async function accessChange(action, body = {}, retry = true) {
  if ((typeof sealedPending === "function" && sealedPending()) || accessPending || !(await flush()))
    throw Error(tr("Réessayez dans un instant."));
  const current = w;
  accessPending = true;
  try {
    const result = await api(action, {
      ...body,
      id: current.id,
      accessVersion: current.accessVersion,
    });
    if (w !== current) return result;
    if (action === "revoke") w.accessVersion = result.accessVersion;
    else await refreshAccess();
    return result;
  } catch (e) {
    if (e.status === 409 && w === current && !dirty && !saving) {
      await refreshAccess();
      if (action === "newSealed" && canCreate() && retry && w.id === current.id) {
        accessPending = false;
        return await accessChange(action, { version: w.version }, false);
      }
      if (action === "teamSave" && !body.teamId && canAdmin() && retry) {
        accessPending = false;
        return await accessChange(action, body, false);
      }
      if (action !== "teamSave") modal.close();
    }
    throw e;
  } finally {
    accessPending = false;
  }
}
function displayTimestamp(n) {
  return new Date(n).toLocaleString(i18n.locale, {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}
async function accessHistory() {
  const current = w;
  const { events } = await api("accessHistory", { id: w.id });
  if (w !== current) return;
  const labels = {
    requestApproved: "Accès accordé",
    requestDenied: "Demande refusée",
    member: "Rôle modifié",
    teamSave: "Équipe modifiée",
    teamCreate: "Équipe créée",
    teamDelete: "Équipe supprimée",
    teamJoin: "Équipe rejointe",
    teamLeave: "Départ de l’équipe",
    pageAccess: "Partage modifié",
    join: "Invitation acceptée",
    invite: "Invitation créée",
    share: "Lien créé",
    revokeLink: "Lien révoqué",
    revoke: "Liens révoqués",
  };
  const detail = {
    viewer: "Lecture",
    editor: "Édition",
    content: "Édition des fiches",
    commenter: "Commentaires autorisés",
    admin: "Administrateur",
    guest: "Invité",
    full: "Accès complet",
    remove: "Retiré",
    inherit: "Héritage",
    workspace: "Espace",
    restricted: "Accès restreint",
  };
  box(
    tr("Historique des accès"),
    events
      .map(
        (x) =>
          `<div class="notice-row">${ico("clock")}<div><b>${esc(tr(labels[x.action] || x.action))}</b><small>${esc(x.actor)} · ${displayTimestamp(x.created)}</small>${esc(
            x.detail
              .split(" · ")
              .map((v, i, a) =>
                i && Object.hasOwn(detail, v) ? tr(detail[v]) : v,
              )
              .join(" · "),
          )}</div></div>`,
      )
      .join("") || "<p>" + tr("Aucune modification des accès.") + "</p>",
  );
}
async function inboxPanel() {
  const current = w;
  const { items } = await api("inbox", { id: w.id });
  if (w !== current) return;
  box(
    tr("Boîte de réception"),
    items
      .map((n) => {
        const page = find(n.pageId);
        if (!page) return "";
        const record = page.db?.rows.find((x) => x.id === n.rowId);
        return `<button type="button" class="act notice-row" data-a="open-thread" data-v="${esc(JSON.stringify([page.id, n.rowId, n.id]))}">${ico("chat")}<div><b>${esc(n.author)} · ${tr(n.reply ? "Réponse" : "Mention")}</b><small>${esc(record?.title || page.title || tr("Sans titre"))} · ${displayTimestamp(n.updated)}</small>${esc(n.body)}</div></button>`;
      })
      .join("") ||
      "<p>" +
        tr(
          "Les réponses à vos commentaires et les mentions apparaîtront ici.",
        ) +
        "</p>",
  );
}
async function pollUpdates() {
  if (polling || accessPending || !w || document.hidden) return;
  const current = w;
  polling = true;
  try {
    const next = await api("version", { id: w.id });
    if (w !== current || accessPending) return;
    const policy =
      next.role !== w.role || next.accessVersion !== w.accessVersion;
    if (!policy && next.version === w.version && !awaitingMergedView) return;
    const busy = () =>
      (typeof sealedCleanup !== "undefined" && (sealedCleanup?.dirty() || sealedCleanup?.unlocked?.())) ||
      dirty ||
      saving ||
      modal.open ||
      appMenus.length > 0 ||
      document.querySelector(
        ".ndb-overlay,dialog[open],.ndb-toolbar [aria-expanded=true],.ap-picker,.ndb-pop:popover-open",
      ) ||
      document.activeElement?.matches("input,textarea,[contenteditable=true]");
    if (!policy && busy()) {
      if (!awaitingMergedView) state(tr("Mise à jour disponible"));
      return;
    }
    const fresh = await api("load", { id: w.id });
    if (w !== current || accessPending) return;
    if (policy) {
      // Token creation or a new team does not invalidate the user's current draft.
      const permissionsChanged =
        fresh.role !== w.role ||
        Object.keys(w.roles || {}).some((k) => fresh.roles[k] !== w.roles[k]);
      if (permissionsChanged) {
        if (p?.atlasSealed === 1 && typeof clearSealedView === "function") {
          if (fresh.roles?.[p.id] === w.roles?.[p.id] && busy()) return;
          clearSealedView();
        }
        if (dirty || saving) {
          // Keep a draft only for a page the user still has access to.
          if (
            p &&
            fresh.roles[p.id] &&
            fresh.roles[p.id] === w.roles[p.id] &&
            fresh.version === w.version &&
            !awaitingMergedView &&
            !saving
          ) {
            const edited = pages.filter(
              (x) =>
                fresh.roles[x.id] === w.roles[x.id] &&
                JSON.stringify(x) !== baseline.get(x.id),
            );
            const original = new Map(
              fresh.data.pages.map((x) => [x.id, JSON.stringify(x)]),
            );
            fresh.data.pages = fresh.data.pages.map(
              (x) => edited.find((y) => x.id === y.id) || x,
            );
            clearTimeout(timer);
            dirty = false;
            w = fresh;
            adoptData();
            baseline = original;
            openPage(p.id);
            save();
            return;
          }
        }
        location.reload();
        return;
      }
      // When a person receives additional page access, the projection grows
      // even though the workspace document version itself has not changed.
      if (
        fresh.version === w.version &&
        Object.keys(fresh.roles).length === Object.keys(w.roles).length
      ) {
        const { data, ...info } = fresh;
        Object.assign(w, info);
        nav();
        return;
      }
    }
    if (busy()) {
      state(tr("Mise à jour disponible"));
      return;
    }
    validate(fresh.data);
    const top = $("main").scrollTop,
      k = p?.id;
    w = fresh;
    adoptData();
    openPage(k);
    $("main").scrollTop = top;
  } catch (e) {
    if (w !== current || sessionEnded) return;
    if ([401, 403, 404].includes(e.status)) {
      if (typeof clearSealedView === "function") clearSealedView();
      if (shared) {
        root.textContent = i18n.error(e.message);
        modal.close();
        w = null;
        document.title = "Atlas";
        return;
      }
      location.reload();
    } else state(tr("Synchronisation interrompue"));
  } finally {
    polling = false;
  }
}

function requestScreen() {
  hideAppMenus();
  w = null;
  pages = [];
  p = null;
  document.title = tr("Page non disponible dans cet espace.") + " · Atlas";
  root.innerHTML = `<section class="auth">${landscape()}<div class="signin"><h1>Atlas</h1>
 <p>${tr("Page non disponible dans cet espace.")}</p>
 <a class="act blue" href="${esc(location.pathname)}">${tr("Retour à l’accueil")}</a></div></section>`;
}
