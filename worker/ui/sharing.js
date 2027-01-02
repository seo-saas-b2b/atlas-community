// People, teamspaces and page permissions. Identity, access resolution and all
// mutations live on the server. This module owns only the current panel's draft.
(function () {
  "use strict";
  const privateNotice = () =>
    window.AtlasMembers?.t("access") ||
    tr("Seules les personnes autorisées peuvent ouvrir ce lien.");
  const inviteAction = () =>
    isOwner() && window.AtlasMembers
      ? `<button type="button" class="as-primary" data-a="invite-member">${symbol("addUser", 16)}${esc(window.AtlasMembers.t("invite"))}</button>`
      : "";
  const path = {
    lock: "M5 10h14v11H5zM8 10V7a4 4 0 0 1 8 0v3M12 14v3",
    link: "M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-2 2M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l2-2",
    mail: "M3 5h18v14H3zM3 5l9 8 9-8",
    eye: "M2 12q10-16 20 0-10 16-20 0M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
    user: "M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21q0-8 8-8t8 8",
    addUser:
      "M13 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20q0-7 7-7t7 7M19 8v7m-3.5-3.5h7",
    shield: "M12 2l8 3v6q0 7-8 11-8-4-8-11V5zM8 12l3 3 5-6",
    inherit: "M5 3v10q0 3 3 3h12m-5-5 5 5-5 5",
  };
  const symbol = (name, size = 17) =>
    Object.hasOwn(path, name)
      ? `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${path[name]}"/></svg>`
      : ico(name, size);
  const person = (uid) => w.members?.find((x) => x.id === uid);
  const team = (tid) => w.teams?.find((x) => x.id === tid);
  const page = (pid) => pages.find((x) => x.id === pid && !x.deleted);
  const label = (x) => x?.name || x?.email || tr("Membre");
  const title = (x) => x?.title || tr("Sans titre");
  const isOwner = () => w.role === "owner";
  const isManager = (t) =>
    canAdmin() ||
    (!me.user.isMember &&
      t.members?.some((m) => m.userId === me.user.id && m.role === "manager"));
  const roles = {
    owner: ["Propriétaire", "shield", "Gère l’espace et ses accès."],
    admin: [
      "Administrateur",
      "shield",
      "Gère les pages, les membres et les équipes.",
    ],
    full: ["Accès complet", "shield", "Peut modifier et partager la page."],
    editor: [
      "Peut modifier",
      "pen",
      "Peut modifier le contenu et la structure.",
    ],
    content: [
      "Contenu uniquement",
      "table",
      "Peut créer et modifier les fiches sans changer les propriétés ni les vues.",
    ],
    commenter: ["Peut commenter", "chat", "Peut lire et commenter."],
    viewer: [
      "Peut consulter",
      "eye",
      "Peut lire sans apporter de modifications.",
    ],
    guest: [
      "Invité",
      "user",
      "Accède uniquement aux pages et équipes partagées avec lui.",
    ],
    member: ["Membre", "user", "Accède aux pages partagées avec l’équipe."],
    manager: [
      "Responsable d’équipe",
      "team",
      "Peut ajouter et retirer les membres de cette équipe.",
    ],
    none: ["Aucun accès", "lock", ""],
  };
  const roleName = (r) => tr(roles[r]?.[0] || "Aucun accès");
  const pageRoles = (doc, subject) => [
    ...(subject.type === "team" || subject.id.startsWith("collab-")
      ? []
      : ["full"]),
    "editor",
    ...(doc.db ? ["content"] : []),
    "commenter",
    "viewer",
  ];
  const workspaceRoles = (member) =>
    member.id.startsWith("collab-")
      ? ["editor", "commenter", "viewer"]
      : [
          ...(isOwner() ? ["admin"] : []),
          "editor",
          "commenter",
          "viewer",
          "guest",
        ];
  const roleItems = (list) =>
    list.map((key) => [key, roleName(key), tr(roles[key][2]), roles[key][1]]);
  const visibility = () => [
    [
      "open",
      tr("Ouverte"),
      tr(
        "Les membres de l’espace peuvent lire les pages de l’équipe et la rejoindre.",
      ),
      "globe",
    ],
    [
      "closed",
      tr("Fermée"),
      tr(
        "L’équipe est visible dans l’annuaire. Une invitation est nécessaire pour la rejoindre.",
      ),
      "team",
    ],
    [
      "private",
      tr("Privée"),
      tr("Seuls les administrateurs et ses membres voient cette équipe."),
      "lock",
    ],
  ];
  const visTitle = (t) => visibility().find((v) => v[0] === t.visibility)?.[1];
  const managerRole = (t) =>
    t?.members?.find((x) => x.userId === me.user.id)?.role;
  const surname = (x) =>
    x?.id === me.user.id ? tr("{0} (vous)", label(x)) : label(x);
  const personEmail = (x) =>
    x.email && x.name && x.email !== x.name ? x.email : "";
  const fold = (v) =>
    String(v || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .trim()
      .toLowerCase();
  const count = (n, one, many) => tr(n === 1 ? one : many, n);
  const countMembers = (n) => count(n, "{0} membre", "{0} membres");
  const countPages = (n) => count(n, "{0} page", "{0} pages");
  const section = (text, action = "") =>
    `<div class="as-head"><div class="as-title">${esc(text)}</div>${action}</div>`;
  const list = (rows) => `<div class="as-list">${rows.join("")}</div>`;
  const divider = '<div class="as-rule"></div>';
  const actions = (...buttons) =>
    `<div class="as-actions">${buttons.join("")}</div>`;
  const hint = (text) => `<div class="as-note">${esc(text)}</div>`;
  const tip = (text, icon = "lock") =>
    `<div class="as-tip">${symbol(icon, 16)}<span>${esc(text)}</span></div>`;
  const empty = (icon, text, sub = "") =>
    `<div class="as-empty">${symbol(icon, 23)}<strong>${esc(text)}</strong>${esc(sub)}</div>`;
  const color = (value) =>
    ["blue", "purple", "green", "orange", "pink"][
      [...String(value || "")].reduce(
        (h, c) => (h * 31 + c.codePointAt(0)) % 5,
        0,
      )
    ];
  const badge = (x) =>
    `<span class="as-avatar" data-hue="${color(x.id)}" aria-hidden="true">${esc(
      label(x)
        .split(/[@\s.]+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((c) => Array.from(c)[0])
        .join("")
        .toUpperCase(),
    )}</span>`;
  const teamBadge = (t) =>
    `<span class="as-avatar as-team" data-hue="${color(t.id || t.name)}">${ico(t.icon || "team")}</span>`;
  const leading = (name) => `<span class="as-leading">${symbol(name)}</span>`;
  const tick = (selected) =>
    selected ? `<span class="as-tick">${ico("tick", 17)}</span>` : "";
  const arrow = () => ico("right", 15);
  const copy = (url, text = tr("Copier le lien")) =>
    `<button type="button" class="as-button as-copy" data-a="copy-url" data-v="${esc(url)}" aria-label="${esc(text)}" title="${esc(text)}">${symbol("link")}${esc(text)}</button>`;
  const filterBox = (text, value = "", type = "search") =>
    `<label class="as-search">${symbol(type, 16)}<input type="search" data-as-filter value="${esc(value)}" placeholder="${esc(text)}" aria-label="${esc(text)}" autocomplete="off"></label>`;
  const notFound = () =>
    `<div class="as-empty" data-as-none hidden>${esc(tr("Aucun résultat"))}</div>`;
  const roleSelect = (ui, role, fn, name) =>
    ui.button(
      `${esc(roleName(role))}${ico("down", 13)}`,
      fn,
      "as-role",
      tr("{0} · {1}", name, roleName(role)),
    );

  // Each frame keeps drafts, scroll position and a single delegated set of handlers.
  // The app's native stack owns Back, Escape, close and restoring focus.
  function panel(heading, draw, options = {}) {
    const wid = w.id,
      handlers = [];
    let serial = 0,
      pending = false;
    box(
      heading,
      '<section class="as-sheet"></section>',
      Boolean(options.popup),
      resume,
    );
    const root = modal.querySelector(".as-sheet");
    const active = () => root.isConnected && modal.open && wid === w.id;
    const ui = {
      root,
      active,
      render,
      resume,
      on(fn) {
        handlers.push(fn);
        return `data-as-act="${handlers.length - 1}"`;
      },
      button(html, fn, cls = "as-button", access = "", attrs = "") {
        return `<button type="button" class="${cls}" ${ui.on(fn)} ${access ? `title="${esc(access)}" aria-label="${esc(access)}"` : ""} ${attrs}>${html}</button>`;
      },
      cta(text, fn, icon = "", cls = "as-primary") {
        return ui.button((icon ? symbol(icon, 16) : "") + esc(text), fn, cls);
      },
      row(icon, main, sub = "", end = "", fn = null, attrs = "") {
        const inner = `${icon}<span class="as-cell"><b>${esc(main)}</b>${sub ? `<small>${esc(sub)}</small>` : ""}</span>${end ? `<span class="as-end">${end}</span>` : ""}`;
        return fn
          ? ui.button(inner, fn, "as-row", "", attrs)
          : `<div class="as-row" ${attrs}>${inner}</div>`;
      },
      message(msg, alert = false) {
        if (!active()) return;
        const area = root.querySelector(".as-message");
        if (!area) return;
        area.setAttribute("role", alert ? "alert" : "status");
        area.textContent = msg;
        area.scrollIntoView?.({ block: "nearest" });
      },
      async change(action, payload, done = returnPanel) {
        if (pending || !active()) return;
        pending = true;
        root.setAttribute("aria-busy", "true");
        try {
          const result = await accessChange(action, payload);
          if (active()) await done(result);
        } catch (e) {
          if (active()) ui.message(i18n.error(e.message), true);
          else toast(e.message);
        } finally {
          root.removeAttribute("aria-busy");
          pending = false;
        }
      },
    };
    function filter() {
      const input = root.querySelector("[data-as-filter]");
      if (!input) return;
      const val = fold(input.value);
      let n = 0;
      for (const node of root.querySelectorAll("[data-as-key]")) {
        node.hidden = !fold(node.dataset.asKey).includes(val);
        if (!node.hidden) n++;
      }
      for (const group of root.querySelectorAll("[data-as-group]"))
        group.hidden = !group.querySelector("[data-as-key]:not([hidden])");
      const msg = root.querySelector("[data-as-none]");
      if (msg) msg.hidden = n > 0;
      options.filter?.(input.value, n, ui);
    }
    function render() {
      if (!active()) return;
      const top = modal.scrollTop;
      const activeControl = root.contains(document.activeElement)
        ? document.activeElement
        : null;
      const selector = "input,button:not(:disabled)";
      const position = activeControl
        ? [...root.querySelectorAll(selector)].indexOf(activeControl)
        : -1;
      handlers.length = 0;
      const html = draw(ui);
      root.innerHTML =
        html +
        '<div class="as-message" role="status" aria-live="polite"></div>';
      const msg = root.lastElementChild;
      const footer = root.querySelector(".as-actions");
      if (footer) footer.before(msg);
      filter();
      if (position >= 0)
        root
          .querySelectorAll(selector)
          [position]?.focus({ preventScroll: true });
      modal.scrollTop = top;
    }
    async function resume() {
      if (!active()) return;
      const current = ++serial;
      if (options.load) {
        if (!root.childNodes.length) root.innerHTML = hint(tr("Chargement…"));
        try {
          await options.load();
        } catch (e) {
          if (!active() || current !== serial) return;
          handlers.length = 0;
          root.innerHTML =
            hint(i18n.error(e.message)) +
            ui.cta(tr("Réessayer"), resume, "clock", "as-soft");
          return;
        }
      }
      if (!active() || current !== serial) return;
      render();
    }
    root.addEventListener("click", (event) => {
      const hit = event.target.closest("[data-as-act]");
      if (!hit || !root.contains(hit) || pending) return;
      event.preventDefault();
      const fn = handlers[Number(hit.dataset.asAct)];
      if (fn)
        Promise.resolve()
          .then(() => fn(hit))
          .catch((e) => ui.message(i18n.error(e.message), true));
    });
    root.addEventListener("input", (e) => {
      if (e.target.matches("[data-as-filter]")) filter();
      options.input?.(e.target, ui);
    });
    root.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown" && e.target.matches("[data-as-filter]")) {
        const first = root.querySelector(
          "button[data-as-key]:not([hidden]),[data-as-key]:not([hidden]) button:not(:disabled)",
        );
        if (first) {
          e.preventDefault();
          first.focus();
        }
      }
      if (
        e.key === "Enter" &&
        !e.isComposing &&
        e.target.matches("input") &&
        !e.target.readOnly
      ) {
        const target = e.target.matches("[data-as-filter]")
          ? root.querySelector(
              "[data-as-key]:not([hidden]) button,button[data-as-key]:not([hidden])",
            )
          : root.querySelector("[data-as-submit]");
        if (target) {
          e.preventDefault();
          target.click();
        }
      }
    });
    resume();
    return ui;
  }
  const searchKey = (...parts) =>
    `data-as-key="${esc(parts.filter(Boolean).join(" "))}"`;
  function picker(heading, items, current, pick, extras = {}) {
    return panel(
      heading,
      (ui) =>
        list(
          items.map(([key, text, sub, icon]) =>
            ui.row(
              leading(icon),
              text,
              sub,
              tick(key === current),
              () => (key === current ? returnPanel() : pick(key, ui)),
              `aria-pressed="${key === current}"`,
            ),
          ),
        ) + (extras.tail?.(ui) || ""),
      { popup: extras.popup },
    );
  }
  function confirmChange(heading, note, cta, run, destructive = true) {
    panel(
      heading,
      (ui) =>
        tip(note, destructive ? "shield" : "team") +
        actions(
          ui.cta(tr("Annuler"), returnPanel, "", "as-button"),
          ui.cta(
            cta,
            () => run(ui),
            "",
            destructive ? "as-button as-danger as-soft" : "as-primary",
          ),
        ),
    );
  }
  function choice(ui, icon, label, summary, fn) {
    return ui.row(leading(icon), label, summary, arrow(), fn);
  }
  function pickLocal(heading, items, draft, key) {
    picker(heading, items, draft[key], (value) => {
      draft[key] = value;
      returnPanel();
    });
  }
  function memberPicker(member) {
    const self = member.id === me.user.id;
    const editable =
      !self &&
      canAdmin() &&
      member.role !== "owner" &&
      (!member.id.startsWith("collab-") || isOwner()) &&
      (member.role !== "admin" || isOwner());
    const teams = w.teams.filter((x) =>
      x.members?.some((m) => m.userId === member.id),
    );
    const details = (ui) =>
      list(
        teams.map((t) =>
          ui.row(teamBadge(t), t.name, visTitle(t), arrow(), () =>
            teamsPanel(t.id),
          ),
        ),
      );
    const header = (ui) =>
      ui.row(
        badge(member),
        surname(member),
        personEmail(member),
        esc(roleName(member.role)),
      ) +
      (editable && member.id.startsWith("collab-")
        ? tip(window.AtlasMembers.t("roleWarning"))
        : "") +
      divider;
    panel(tr("Accès du membre"), (ui) => {
      const level = editable
        ? section(tr("Rôle dans l’espace")) +
          list(
            roleItems(workspaceRoles(member)).map(([key, text, sub, icon]) =>
              ui.row(
                leading(icon),
                text,
                sub,
                tick(key === member.role),
                () => {
                  if (key === member.role) return;
                  const save = (dest, cb) =>
                    dest.change("member", { userId: member.id, role: key }, cb);
                  if (key === "guest" || key === "admin")
                    confirmChange(
                      tr("Modifier le rôle"),
                      tr("{0} · {1}", label(member), text) +
                        " — " +
                        (key === "guest"
                          ? tr(
                              "Cette personne quittera toutes les équipes. Ses accès directs aux pages seront conservés.",
                            )
                          : sub),
                      tr("Confirmer"),
                      (dest) => save(dest, popTwo),
                      key === "guest",
                    );
                  else save(ui, returnPanel);
                },
                `aria-pressed="${key === member.role}"`,
              ),
            ),
          )
        : "";
      const memberTeams = teams.length
        ? section(tr("Équipes")) + details(ui)
        : "";
      const remove = editable
        ? divider +
          ui.cta(
            tr("Retirer de l’espace"),
            () =>
              confirmChange(
                tr("Retirer ce membre ?"),
                tr(
                  "{0} perdra son accès à cet espace et à ses équipes.",
                  label(member),
                ),
                tr("Retirer"),
                (dest) =>
                  dest.change(
                    "member",
                    { userId: member.id, role: "remove" },
                    popTwo,
                  ),
              ),
            "trash",
            "as-button as-danger",
          )
        : "";
      return header(ui) + level + memberTeams + remove;
    });
  }
  function popTwo() {
    returnPanel();
    returnPanel();
  }
  function directory(tab = "members") {
    let query = "";
    panel(
      tr("Accès à l’espace"),
      (ui) => {
        const admin = canAdmin();
        const users = w.members || [],
          teams = w.teams || [],
          regular = users.filter((x) => x.role !== "guest"),
          guests = users.filter((x) => x.role === "guest");
        const options = [
          ["members", tr("Membres"), regular.length + guests.length],
          ["teams", tr("Équipes"), teams.length],
        ];
        const tabs = `<div class="as-tabs">${options
          .map(([key, text, total]) =>
            ui.button(
              esc(text) +
                (total == null ? "" : `<span class="as-count">${total}</span>`),
              () => {
                if (tab === key) return;
                tab = key;
                query = "";
                modal.scrollTop = 0;
                ui.resume();
              },
              "as-tab",
              text,
              `aria-pressed="${key === tab}"`,
            ),
          )
          .join(
            "",
          )}${admin ? mini("access-history", "clock", tr("Historique des accès")) : ""}</div>`;
        const create =
          admin && tab === "teams"
            ? ui.cta(tr("Créer"), () => editTeam(), "plus")
            : tab === "members"
              ? inviteAction()
              : "";
        const toolbar = `<div class="as-line">${filterBox(tab === "members" ? tr("Nom ou adresse e-mail…") : tr("Rechercher une équipe…"), query)}${create}</div>`;
        if (tab === "members") {
          const group = (heading, items) =>
            items.length
              ? `<div data-as-group>${section(heading)}${list(items.map((x) => ui.row(badge(x), surname(x), personEmail(x), esc(roleName(x.role)) + (admin && x.role !== "owner" && x.id !== me.user.id ? ico("down", 13) : ""), () => memberPicker(x), searchKey(x.name, x.email, roleName(x.role)))))}</div>`
              : "";
          return (
            tabs +
            tip(privateNotice()) +
            toolbar +
            group(tr("Membres"), regular) +
            group(tr("Invités"), guests) +
            notFound()
          );
        }
        return (
          tabs +
          toolbar +
          (teams.length
            ? list(
                teams.map((t) => {
                  const membership = managerRole(t);
                  const summary = [
                    visTitle(t),
                    membership ? roleName(membership) : "",
                    countPages((w.teamPages?.[t.id] || []).length),
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  return ui.row(
                    teamBadge(t),
                    t.name,
                    summary,
                    arrow(),
                    () => teamsPanel(t.id),
                    searchKey(t.name, summary),
                  );
                }),
              ) + notFound()
            : empty(
                "team",
                tr("Aucune équipe"),
                admin
                  ? tr(
                      "Créez une équipe pour partager des pages avec plusieurs personnes.",
                    )
                  : "",
              ))
        );
      },
      {
        filter: (v) => (query = v),
      },
    );
  }
  function teamsPanel(teamId) {
    if (!teamId) return directory("teams");
    const current = team(teamId);
    if (!current) return;
    panel(current.name, (ui) => {
      const t = team(teamId);
      if (!t) return hint(tr("Équipe introuvable"));
      const members = t.members || [],
        manager = isManager(t),
        joined = managerRole(t);
      const docs = (w.teamPages?.[teamId] || []).map(page).filter(Boolean);
      const edit = manager
        ? ui.button(
            ico("settings"),
            () => editTeam(t),
            "as-role",
            tr("Modifier l’équipe"),
          )
        : "";
      const membership =
        joined === "manager"
          ? ""
          : joined
            ? ui.cta(
                tr("Quitter"),
                () =>
                  confirmChange(
                    tr("Quitter cette équipe ?"),
                    tr("Vous perdrez les accès accordés par {0}.", t.name),
                    tr("Quitter"),
                    (dest) =>
                      dest.change("teamJoin", { teamId, join: false }, popTwo),
                  ),
                "",
                "as-button as-danger",
              )
            : t.visibility === "open" && w.role !== "guest"
              ? ui.cta(tr("Rejoindre"), () =>
                  ui.change("teamJoin", { teamId, join: true }, ui.render),
                )
              : "";
      const teamPages =
        section(
          tr("Pages de l’équipe"),
          pages.some((x) => !x.deleted && canSetAccess(x))
            ? ui.cta(
                tr("Ajouter"),
                () => addTeamPage(t),
                "plus",
                "as-button as-active",
              )
            : "",
        ) +
        (docs.length
          ? list(
              docs.map((x) =>
                ui.row(leading(x.icon), title(x), "", arrow(), () =>
                  openPage(x.id),
                ),
              ),
            )
          : hint(tr("Aucune page partagée avec cette équipe.")));
      return (
        ui.row(
          teamBadge(t),
          t.name,
          visTitle(t) +
            (members.length ? " · " + countMembers(members.length) : ""),
          membership + edit,
        ) +
        hint(visibility().find((v) => v[0] === t.visibility)?.[2]) +
        divider +
        teamPages +
        divider +
        section(
          tr("Membres"),
          manager
            ? ui.cta(
                tr("Gérer"),
                () => editTeam(t),
                "team",
                "as-button as-active",
              )
            : "",
        ) +
        (members.length
          ? list(
              members.map((m) => {
                const x = person(m.userId) || { id: m.userId };
                return ui.row(
                  badge(x),
                  surname(x),
                  personEmail(x),
                  esc(roleName(m.role)),
                );
              }),
            )
          : hint(tr("Aucun membre visible."))) +
        (canAdmin()
          ? divider +
            ui.cta(
              tr("Supprimer l’équipe"),
              () =>
                confirmChange(
                  tr("Supprimer l’équipe ?"),
                  tr(
                    "Les pages sont conservées. Les accès accordés par {0} seront retirés.",
                    t.name,
                  ),
                  tr("Supprimer"),
                  (dest) => dest.change("teamDelete", { teamId }, popTwo),
                ),
              "trash",
              "as-button as-danger",
            )
          : "")
      );
    });
  }
  function editTeam(t = null) {
    const admin = canAdmin(),
      query = { text: "" };
    if (!admin && (!t || !isManager(t))) return;
    const draft = {
      name: t?.name || "",
      visibility: t?.visibility || "private",
      icon: t?.icon || "team",
      members: (t?.members || []).map((m) => ({ ...m })),
    };
    const selected = new Set(draft.members.map((m) => m.userId));
    const users = (w.members || [])
      .slice()
      .sort((a, b) => Number(selected.has(b.id)) - Number(selected.has(a.id)));
    const items = [
      "team",
      "layers",
      "folder",
      "book",
      "flag",
      "star",
      "globe",
      "bolt",
      "calendar",
      "board",
    ];
    function toggle(userId, ui) {
      const found = draft.members.find((m) => m.userId === userId);
      if (found) {
        if (!admin && found.role === "manager") return;
        draft.members.splice(draft.members.indexOf(found), 1);
      } else draft.members.push({ userId, role: "member" });
      ui.render();
    }
    panel(
      t ? tr("Modifier l’équipe") : tr("Nouvelle équipe"),
      (ui) => {
        const save = () => {
          if (!draft.name.trim())
            return ui.root.querySelector("[data-as-name]")?.reportValidity();
          if (t && JSON.stringify(team(t.id)) !== JSON.stringify(t))
            return ui.message(
              tr("Les accès ont changé. Rouvrez ce menu."),
              true,
            );
          const data = {
            ...(t ? { teamId: t.id } : {}),
            ...draft,
            name: draft.name.trim(),
          };
          ui.change("teamSave", data, ({ teamId }) => {
            returnPanel();
            if (!t && teamId) teamsPanel(teamId);
          });
        };
        const head = admin
          ? `<label class="as-label">${esc(tr("Nom de l’équipe"))}<input data-as-name required pattern=".*\\S.*" type="text" autocomplete="off" maxlength="80" placeholder="${esc(tr("Ex. Marketing"))}" value="${esc(draft.name)}"></label>` +
            `<div class="as-icons">${items
              .map((name) =>
                ui.button(
                  ico(name, 18),
                  () => {
                    draft.icon = name;
                    ui.render();
                  },
                  "as-button",
                  tr(iconLabels[name]),
                  `aria-pressed="${name === draft.icon}"`,
                ),
              )
              .join("")}</div>` +
            choice(
              ui,
              visibility().find((v) => v[0] === draft.visibility)[3],
              tr("Visibilité"),
              visTitle(draft),
              () =>
                pickLocal(
                  tr("Visibilité de l’équipe"),
                  visibility(),
                  draft,
                  "visibility",
                ),
            )
          : ui.row(teamBadge(t), t.name, visTitle(t));
        const assigned = new Map(draft.members.map((m) => [m.userId, m]));
        const usersList = list(
          users.map((x) => {
            const m = assigned.get(x.id);
            const fixed = !admin && m?.role === "manager";
            const toggleBtn = ui.button(
              `<span class="as-check">${m ? symbol("tick", 14) : ""}</span>${badge(x)}<span class="as-cell"><b>${esc(surname(x))}</b><small>${esc(x.role === "guest" ? tr("Invité") : personEmail(x))}</small></span>`,
              () => toggle(x.id, ui),
              "as-pick",
              label(x),
              `role="checkbox" aria-checked="${!!m}" ${fixed ? "disabled" : ""}`,
            );
            return `<div class="as-person" ${searchKey(x.name, x.email)}>${toggleBtn}${m && admin && !x.id.startsWith("collab-") ? roleSelect(ui, m.role, () => pickLocal(tr("Rôle dans l’équipe"), roleItems(["manager", "member"]), m, "role"), label(x)) : fixed ? esc(roleName(m.role)) : ""}</div>`;
          }),
        );
        return (
          head +
          divider +
          section(countMembers(draft.members.length)) +
          (users.length > 4
            ? filterBox(tr("Nom ou adresse e-mail…"), query.text)
            : "") +
          usersList +
          notFound() +
          actions(
            ui.cta(tr("Annuler"), returnPanel, "", "as-button"),
            ui.button(
              esc(t ? tr("Enregistrer") : tr("Créer l’équipe")),
              save,
              "as-primary",
              "",
              "data-as-submit",
            ),
          )
        );
      },
      {
        input: (el) => {
          if (el.matches("[data-as-name]")) draft.name = el.value;
        },
        filter: (v) => (query.text = v),
      },
    );
  }
  function addTeamPage(t) {
    const available = pages.filter((x) => !x.deleted && canSetAccess(x));
    let query = "";
    panel(
      tr("Partager une page avec {0}", t.name),
      (ui) =>
        filterBox(tr("Rechercher une page…"), query) +
        list(
          available.map((x) => {
            const granted = w.teamPages?.[t.id]?.includes(x.id);
            return ui.row(
              leading(x.icon),
              title(x),
              granted ? tr("Déjà partagée") : "",
              arrow(),
              () => share(x.id, t.id),
              searchKey(title(x)),
            );
          }),
        ) +
        notFound(),
      { filter: (v) => (query = v) },
    );
  }

  function modes(info) {
    return [
      [
        "inherit",
        tr("Hériter des accès"),
        info.parentTitle
          ? tr("Mêmes accès que « {0} »", info.parentTitle)
          : tr("Rôles de l’espace ou de la page parente."),
        "inherit",
      ],
      [
        "workspace",
        tr("Tous les membres"),
        tr(
          "Chaque membre retrouve son rôle dans l’espace, même si la page parente est restreinte.",
        ),
        "team",
      ],
      [
        "restricted",
        tr("Accès restreint"),
        tr(
          "Uniquement les administrateurs, les personnes et les équipes ajoutées ici.",
        ),
        "lock",
      ],
    ];
  }
  function subject(g) {
    const data = g.type === "team" ? team(g.id) : person(g.id);
    const x = data || {
      id: g.id,
      name: g.type === "team" ? tr("Équipe privée") : tr("Membre"),
    };
    return g.type === "team"
      ? [teamBadge(x), x.name, visTitle(x) || tr("Équipe")]
      : [badge(x), surname(x), personEmail(x) || roleName(x.role)];
  }
  function policyEditor(doc, info) {
    const policy = info.policy,
      version = w.accessVersion;
    const grants = policy.grants;
    const save = (ui, next, done = returnPanel, mode = policy.mode) => {
      if (version !== w.accessVersion)
        return ui.message(tr("Les accès ont changé. Rouvrez ce menu."), true);
      const safe = [...next];
      if (
        mode !== policy.mode &&
        !canAdmin() &&
        !safe.some(
          (g) => g.type === "user" && g.id === me.user.id && g.role === "full",
        )
      ) {
        const idx = safe.findIndex(
          (g) => g.type === "user" && g.id === me.user.id,
        );
        if (idx >= 0) safe.splice(idx, 1);
        safe.push({ type: "user", id: me.user.id, role: "full" });
      }
      return ui.change(
        "pageAccess",
        { pageId: doc.id, mode, grants: safe },
        done,
      );
    };
    const edit = (g, added = false) => {
      const same = (x) => x.type === g.type && x.id === g.id;
      const existing = grants.find(same);
      const other = grants.filter((x) => !same(x));
      const [icon, name, caption] = subject(g);
      const items = roleItems(pageRoles(doc, g));
      const self = g.type === "user" && g.id === me.user.id && !canAdmin();
      panel(tr("Niveau d’accès"), (ui) => {
        const choose = (role) =>
          existing?.role === role
            ? returnPanel()
            : save(
                ui,
                [...other, { id: g.id, type: g.type, role }],
                added ? popTwo : returnPanel,
              );
        const remove =
          existing && !self
            ? divider +
              ui.cta(
                tr("Retirer l’accès"),
                () =>
                  confirmChange(
                    tr("Retirer l’accès direct ?"),
                    tr(
                      "{0} peut conserver un accès via l’espace, une équipe ou la page parente.",
                      name,
                    ),
                    tr("Retirer"),
                    (dest) => save(dest, other, popTwo),
                  ),
                "trash",
                "as-button as-danger",
              )
            : "";
        const note =
          g.type === "team" && team(g.id)?.visibility === "open"
            ? tip(
                tr(
                  "Une équipe ouverte autorise tous les membres de l’espace à lire cette page.",
                ),
                "globe",
              )
            : "";
        return (
          ui.row(icon, name, caption) +
          note +
          divider +
          list(
            items.map(([key, text, sub, kind]) =>
              ui.row(
                leading(kind),
                text,
                sub,
                tick(key === existing?.role),
                () => choose(key),
                `aria-pressed="${key === existing?.role}"`,
              ),
            ),
          ) +
          remove
        );
      });
    };
    const changeMode = () =>
      picker(tr("Accès général"), modes(info), policy.mode, (mode) => {
        const option = modes(info).find((m) => m[0] === mode);
        const keep = !canAdmin() ? tr("Vous garderez un accès complet.") : "";
        confirmChange(
          tr("Modifier l’accès général ?"),
          [option[2], tr("Les accès directs seront conservés."), keep]
            .filter(Boolean)
            .join(" "),
          tr("Confirmer"),
          (ui) => save(ui, grants, popTwo, mode),
          false,
        );
      });
    return { edit, changeMode };
  }
  function availableSubjects(grants) {
    return [
      ...(w.teams || []).map((x) => ({ type: "team", id: x.id })),
      ...(w.members || [])
        .filter(
          (x) => !["owner", "admin"].includes(x.role) && x.id !== me.user.id,
        )
        .map((x) => ({ type: "user", id: x.id })),
    ].filter((x) => !grants.some((g) => g.type === x.type && g.id === x.id));
  }
  function addSubject(doc, grants, editor) {
    let query = "";
    const choices = availableSubjects(grants);
    const ui = panel(
      tr("Ajouter un accès"),
      (ui) => {
        const group = (type, name) => {
          const items = choices.filter((x) => x.type === type);
          return items.length
            ? `<div data-as-group>${section(name)}${list(
                items.map((g) => {
                  const [icon, name, caption] = subject(g);
                  return ui.row(
                    icon,
                    name,
                    caption,
                    arrow(),
                    () => editor.edit(g, true),
                    searchKey(name, caption),
                  );
                }),
              )}</div>`
            : "";
        };
        return (
          filterBox(tr("Nom, équipe ou adresse e-mail…"), query) +
          tip(privateNotice()) +
          group("team", tr("Équipes")) +
          group("user", tr("Membres")) +
          notFound()
        );
      },
      {
        filter: (v) => (query = v),
      },
    );
    ui.root.querySelector("input")?.focus({ preventScroll: true });
  }
  function effectivePanel(info) {
    let query = "";
    const users = (info.effective || []).filter((m) => m.role !== "none");
    panel(
      tr("Personnes avec accès"),
      (ui) =>
        hint(
          tr(
            "Le niveau le plus élevé s’applique si une personne reçoit plusieurs accès.",
          ),
        ) +
        (users.length > 4
          ? filterBox(tr("Nom ou adresse e-mail…"), query)
          : "") +
        list(
          users.map((m) => {
            const [icon, name, caption] = subject({
              type: "user",
              id: m.userId,
            });
            return ui.row(
              icon,
              name,
              caption,
              esc(roleName(m.role)),
              null,
              searchKey(name, caption),
            );
          }),
        ) +
        notFound(),
      { filter: (v) => (query = v) },
    );
  }
  const canSetAccess = (doc) => !me.user.isMember && canManage(doc);
  function columnMemberPanel(pageId) {
    const doc = page(pageId);
    if (!doc?.db || !isOwner()) return;
    const builtins = [["title", "Titre"], ["status", "Statut"], ["priority", "Priorité"], ["due", "Échéance"], ["assignee", "Responsable"]];
    const reserved = new Set(["__proto__", "constructor", "prototype", "id", "deleted", "atlasArchived", "nextOffset", "notesHTML", "notionMedia", "recordSupplement", "comments", "attachments", "notes", "emoji", "icon", "cover", "coverPosition", "coverImage", "coverPhoto", "coverStyle", "cellStyles", "background", ...builtins.map(([id]) => id)]);
    const aliases = new Set(Object.entries(doc.db.fieldAliases || {}).filter(([id]) => ["status", "priority", "due", "assignee"].includes(id)).map(([, id]) => id));
    const types = new Set(["text", "number", "select", "multi_select", "status", "date", "datetime", "person", "checkbox", "url", "email", "phone"]);
    const properties = Array.isArray(doc.db.properties) ? doc.db.properties : [];
    const counts = new Map();
    for (const f of properties) counts.set(f?.id, (counts.get(f?.id) || 0) + 1);
    const fields = [...builtins.map(([id, name]) => ({ id, name: tr(name) })), ...properties.filter((f) => typeof f?.id === "string" && !reserved.has(f.id) && !aliases.has(f.id) && counts.get(f.id) === 1 && types.has(f.type)).map((f) => ({ id: f.id, name: f.name || f.id }))];
    const members = (w.members || []).filter((m) => m.id !== me.user.id);
    let grants = [];
    panel(tr("Lecture de colonnes"), (ui) => {
      const existing = grants.map((g) => ui.row(leading("user"), label(person(g.userId)) || g.userId,
        tr("Expire le {0}", new Date(g.expires).toLocaleDateString(i18n.locale)) + " · " + (g.readFields.join(", ") || tr("Autorisation invalide")),
        ui.button(esc(tr("Révoquer")), () => ui.change("columnMemberRevoke", { pageId, hash: g.hash }, () => columnMemberPanel(pageId)))));
      return tip(tr("Cette lecture séparée donne accès uniquement aux colonnes choisies pendant 30 jours. Elle ne modifie pas les accès existants. Une personne qui dispose déjà d’un accès plus large le conserve.")) +
        (existing.length ? section(tr("Accès actifs")) + list(existing) : "") +
        (members.length ? `<label class="as-label">${esc(tr("Membre"))}<select data-column-member>${members.map((m) => `<option value="${esc(m.id)}">${esc(label(m))}</option>`).join("")}</select></label><fieldset class="as-column-fields"><legend>${esc(tr("Colonnes lisibles"))}</legend>${fields.map((f) => `<label><input type="checkbox" value="${esc(f.id)}" data-column-field> ${esc(f.name)} (${esc(f.id)})</label>`).join("")}</fieldset>` +
        actions(ui.cta(tr("Autoriser la lecture"), () => {
          const userId = ui.root.querySelector("[data-column-member]")?.value;
          const readFields = [...ui.root.querySelectorAll("[data-column-field]:checked")].map((el) => el.value);
          if (!userId || !readFields.length) return ui.message(tr("Choisissez un membre et au moins une colonne."), true);
          return ui.change("columnMemberGrant", { pageId, userId, readFields }, () => columnMemberPanel(pageId));
        })) : hint(tr("Aucun autre membre.")));
    }, { popup: true, load: async () => { grants = (await api("columnMemberInfo", { id: w.id, pageId })).grants; } });
  }
  function share(pageId = p?.id, suggestedTeamId = "") {
    if (!page(pageId)) return;
    let info, version;
    panel(
      tr("Accès"),
      (ui) => {
        const doc = page(pageId);
        if (!doc) return hint(tr("Aucun accès"));
        const editor = canSetAccess(doc) ? policyEditor(doc, info) : null;
        const header = ui.row(
          leading(doc.icon),
          title(doc),
          tr("Votre accès · {0}", roleName(pageRole(doc))),
          canSetAccess(doc) && availableSubjects(info.policy.grants).length
            ? ui.cta(
                tr("Ajouter"),
                () => addSubject(doc, info.policy.grants, editor),
                "addUser",
              )
            : "",
        );
        const internal = copy(pageURL(doc), tr("Copier le lien interne"));
        const notice = tip(privateNotice());
        if (!canSetAccess(doc))
          return (
            header +
            notice +
            tip(tr("Seules les personnes autorisées peuvent ouvrir ce lien.")) +
            actions(internal)
          );
        const { mode, grants } = info.policy;
        const current = modes(info).find((x) => x[0] === mode);
        const suggestion = team(suggestedTeamId);
        const suggest =
          suggestion &&
          !grants.some((g) => g.type === "team" && g.id === suggestedTeamId)
            ? ui.row(
                teamBadge(suggestion),
                suggestion.name,
                tr("Partager avec cette équipe"),
                ico("plus"),
                () => editor.edit({ type: "team", id: suggestedTeamId }),
              )
            : "";
        const direct = grants.map((g) => {
          const [icon, name, caption] = subject(g);
          return ui.row(
            icon,
            name,
            caption,
            g.id === me.user.id && g.type === "user" && !canAdmin()
              ? esc(roleName(g.role))
              : roleSelect(ui, g.role, () => editor.edit(g), name),
          );
        });
        const total = info.effective?.filter((e) => e.role !== "none").length;
        const summary = total
          ? ui.row(
              leading("user"),
              tr("Personnes avec accès"),
              "",
              total + arrow(),
              () => effectivePanel(info),
            )
          : "";
        return (
          header +
          notice +
          suggest +
          divider +
          section(tr("Accès général")) +
          choice(ui, current[3], current[1], current[2], editor.changeMode) +
          (direct.length ? section(tr("Accès directs")) + list(direct) : "") +
          summary +
          (isOwner() && Array.isArray(doc.db?.rows) ? section(tr("Lecture de colonnes")) + ui.row(leading("table"), tr("Partager des colonnes"), tr("Lecture séparée pour un membre"), arrow(), () => columnMemberPanel(pageId)) : "") +
          actions(internal, inviteAction())
        );
      },
      {
        popup: !suggestedTeamId,
        load: async () => {
          const doc = page(pageId);
          if (
            !doc ||
            !canSetAccess(doc) ||
            (info && version === w.accessVersion)
          )
            return;
          const marker = w.accessVersion;
          info = await api("accessInfo", { id: w.id, pageId });
          version = marker;
        },
      },
    );
  }
  window.AtlasSharing = Object.freeze({
    newTeam: () => editTeam(),
    members: () => directory(),
    teams: teamsPanel,
    share,
  });
})();
