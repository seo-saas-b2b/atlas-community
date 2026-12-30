// Browse only the team's granted roots and their visible descendants. A
// separately restricted child is not part of its parent team's collection.
(() => {
  "use strict";
  const list = (items) => (Array.isArray(items) ? items : []);
  const fold = (value) =>
    String(value ?? "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .trim();
  const tone = (id) =>
    Array.from(String(id)).reduce((n, c) => (n * 31 + c.codePointAt(0)) % 6, 0);
  function directory(w, pages, userId, admin) {
    const teams = list(w.teams).filter((team) => {
      if (!team?.id) return false;
      const member =
        userId && list(team.members).some((m) => m.userId === userId);
      return (
        admin ||
        member ||
        (w.role !== "guest" && ["open", "closed"].includes(team.visibility))
      );
    });
    const byId = new Map(),
      children = new Map(),
      restricted = new Set(list(w.restricted));
    for (const page of list(pages)) {
      if (!page?.id || page.deleted || w.roles?.[page.id] === "none") continue;
      byId.set(page.id, page);
      if (!page.parent || restricted.has(page.id)) continue;
      if (!children.has(page.parent)) children.set(page.parent, []);
      children.get(page.parent).push(page.id);
    }
    const people = new Map(list(w.members).map((x) => [x.id, x]));
    const counts = new Map();
    function records(page) {
      if (!counts.has(page.id))
        counts.set(
          page.id,
          list(page.db?.rows).filter(
            (r) => r && !r.deleted && r.atlasArchived !== true,
          ).length,
        );
      return counts.get(page.id);
    }
    const summaries = new Map();
    function summary(team) {
      if (summaries.has(team.id)) return summaries.get(team.id);
      const members = list(team.members);
      const mine = userId && members.find((m) => m.userId === userId);
      const manager =
        admin || (mine?.role === "manager" && !userId?.startsWith("collab-"));
      const create = admin || (w.role === "editor" && manager);
      const roots = [
        ...new Set(list(w.teamPages?.[team.id]).filter((id) => byId.has(id))),
      ];
      const direct = new Set(roots);
      const pages = [];
      const stack = roots.map((id) => ({ id, depth: 0, parent: "" })).reverse();
      const seen = new Set();
      while (stack.length) {
        const { id, depth, parent } = stack.pop();
        if (seen.has(id)) continue;
        seen.add(id);
        const page = byId.get(id);
        const kids = (children.get(id) || []).filter((x) => !direct.has(x));
        pages.push({ page, depth, parent, hasKids: !!kids.length });
        for (let i = kids.length - 1; i >= 0; i--)
          stack.push({ id: kids[i], depth: depth + 1, parent: id });
      }
      // Counting rows can involve thousands of records. Defer that work
      // until the user actually opens the teamspace.
      const result = {
        team,
        members,
        mine,
        manager,
        create,
        pages,
        get total() {
          return pages.reduce((n, item) => n + records(item.page), 0);
        },
      };
      summaries.set(team.id, result);
      return result;
    }
    return { teams, people, byId, records, summary };
  }
  function open(ctx, teamId) {
    const { box, ico, esc, tr, openPage, action } = ctx;
    let selected = teamId,
      index,
      state,
      admin,
      userId,
      active;
    const directoryState = { tab: "all", term: "", limit: 60 };
    const detailState = { tab: "pages", term: "", limit: 60 };
    const expanded = new Set();
    function refresh() {
      const fresh = ctx.refresh?.() || ctx;
      const { w, me, pages } = { ...ctx, ...fresh };
      admin =
        typeof ctx.canAdmin === "function" ? ctx.canAdmin() : !!ctx.canAdmin;
      userId = me?.user?.id;
      index = directory(w, pages, userId, admin);
      active = selected && index.teams.find((t) => t.id === selected);
      if (!active) selected = null;
      state = active ? detailState : directoryState;
    }
    box(
      tr("Espaces d’équipe"),
      '<section class="ats-hub"></section>',
      false,
      () => {
        if (!host.isConnected) return;
        refresh();
        render();
      },
    );
    const host = document.querySelector("#modal .ats-hub");
    const q = (sel) => host.querySelector(sel);
    const label = (page) => page.title || tr("Sans titre");
    const countPages = (n) => tr(n === 1 ? "{0} page" : "{0} pages", n);
    const countRecords = (n) => tr(n === 1 ? "{0} fiche" : "{0} fiches", n);
    const countPeople = (n) => tr(n === 1 ? "{0} membre" : "{0} membres", n);
    const person = (m) => index.people.get(m.userId)?.name || tr("Membre");
    const role = (m) =>
      m.role === "manager" ? tr("Responsable d’équipe") : tr("Membre");
    const badge = (m) => {
      const name = person(m);
      const initials = name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((x) => Array.from(x)[0])
        .join("")
        .toUpperCase();
      return `<span class="ats-avatar ats-t${tone(m.userId)}" aria-hidden="true" title="${esc(name)}">${esc(initials)}</span>`;
    };
    const avatars = (members) =>
      `<span class="ats-stack">${members.slice(0, 4).map(badge).join("")}</span>`;
    const access = (t) => {
      const [icon, text] =
        t.visibility === "open"
          ? ["globe", tr("Ouverte")]
          : t.visibility === "closed"
            ? ["team", tr("Fermée")]
            : ["lock", tr("Privée")];
      return `<span class="ats-access">${ico(icon, 14)}${esc(text)}</span>`;
    };
    const button = (attr, icon, title, style = "") =>
      `<button type="button" class="ats-action ${style}" ${attr}>${ico(icon, 16)}<span>${esc(title)}</span></button>`;
    const empty = (text) =>
      `<div class="ats-empty" role="status">${esc(text)}</div>`;
    const more = () =>
      button("data-ts-more", "plus", tr("Afficher plus"), "ats-more");
    function header(t) {
      const { members, mine, manager, create, pages, total } = index.summary(t);
      const currentRole = mine ? role(mine) : admin ? tr("Administrateur") : "";
      const menu = manager ? tr("Gérer l’équipe") : tr("Accès et membres");
      return `<div class="ats-toolbar">
        ${button("data-ts-all", "right", tr("Tous les espaces d’équipe"), "ats-back")}
        ${button("data-ts-manage", manager ? "settings" : "team", menu)}
      </div>
      <div class="ats-banner ats-t${tone(t.id)}">
        <svg class="ats-art" viewBox="0 0 640 96" preserveAspectRatio="xMaxYMid slice" aria-hidden="true">
          <circle cx="508" cy="33" r="20" fill="currentColor" opacity=".22"/>
          <path d="M0 92Q64 54 148 66T308 54 469 64 640 17V96H0Z" fill="currentColor" opacity=".13"/>
          <path d="M0 60Q89 43 198 79T408 72 565 57 640 52V96H0Z" fill="currentColor" opacity=".24"/>
        </svg><span class="ats-symbol">${ico(t.icon || "team", 31)}</span>
      </div>
      <div class="ats-intro">
        <div><h2>${esc(t.name)}</h2>
          <div class="ats-meta">${access(t)}${currentRole ? `<span>${esc(currentRole)}</span>` : ""}</div>
        </div>
        ${create ? button(`data-ts-new aria-label="${esc(tr("Créer dans cette équipe"))}"`, "plus", tr("Nouveau"), "ats-primary") : ""}
      </div>
      <div class="ats-stats">
        <button type="button" data-ts-people>${avatars(members)}${esc(countPeople(members.length))}</button>
        <span>${esc(countPages(pages.length))}</span><span>${esc(countRecords(total))}</span>
      </div>`;
    }
    function teamRow(t) {
      const { members, pages, mine } = index.summary(t);
      return `<button class="ats-team" type="button" data-ts-open="${esc(t.id)}">
        <span class="ats-symbol ats-t${tone(t.id)}">${ico(t.icon || "team", 21)}</span>
        <span class="ats-text"><strong>${esc(t.name)}</strong>
          <small>${access(t)}<span>${esc(countPages(pages.length))}</span>${mine ? `<span>${esc(role(mine))}</span>` : ""}</small>
        </span>
        ${avatars(members)}${ico("right", 16)}
      </button>`;
    }
    function memberRow(m) {
      const name = person(m);
      return `<div class="ats-member">${badge(m)}<span class="ats-text"><strong>${esc(m.userId === userId ? tr("{0} (vous)", name) : name)}</strong></span><small>${esc(role(m))}</small></div>`;
    }
    function pageRow(item) {
      const { page, depth, parent, hasKids } = item;
      const flat = !!fold(state.term) || state.tab === "db";
      const indent = flat ? 0 : Math.min(5, depth);
      const open = expanded.has(page.id);
      const toggle =
        hasKids && !flat
          ? `<button type="button" data-ts-expand="${esc(page.id)}" aria-label="${esc(tr(open ? "Réduire" : "Déplier") + " · " + label(page))}" aria-expanded="${open}">${ico(open ? "down" : "right", 15)}</button>`
          : '<span class="ats-spacer"></span>';
      const parentText =
        flat && parent && index.byId.has(parent)
          ? `<small>${esc(label(index.byId.get(parent)))}</small>`
          : "";
      return `<div class="ats-row ats-level-${indent}">${toggle}
          <button type="button" data-ts-page="${esc(page.id)}">
            ${ico(ctx.pageIcon?.(page) || page.icon || (page.db ? "table" : "page"), 18)}
            <span class="ats-text"><strong>${esc(label(page))}</strong>${parentText}</span>
            ${page.db ? `<small>${esc(countRecords(index.records(page)))}</small>` : ""}
          </button>
        </div>`;
    }
    function results() {
      const term = fold(state.term),
        matches = (text) => !term || fold(text).includes(term);
      const { tab, limit } = state;
      const list = q(".ats-list");
      let items,
        item,
        none = tr("Aucun résultat");
      if (!active) {
        items = index.teams.filter(
          (t) => (tab !== "mine" || index.summary(t).mine) && matches(t.name),
        );
        item = teamRow;
        if (!term && tab === "all") none = tr("Aucune équipe");
      } else {
        const group = index.summary(active);
        if (tab === "people") {
          items = group.members.filter((m) => matches(person(m)));
          item = memberRow;
          if (!term) none = tr("Aucun membre visible.");
        } else {
          const visible = new Set();
          items = group.pages.filter(({ page, parent }) => {
            if (tab === "db" || term)
              return (tab !== "db" || page.db) && matches(label(page));
            if (parent && !(visible.has(parent) && expanded.has(parent)))
              return false;
            visible.add(page.id);
            return true;
          });
          item = pageRow;
          if (!term)
            none =
              tab === "db"
                ? tr("Aucune base dans cet espace d’équipe.")
                : tr("Aucune page partagée avec cette équipe.");
        }
      }
      list.innerHTML = items.length
        ? items.slice(0, limit).map(item).join("") +
          (items.length > limit ? more() : "")
        : empty(none);
    }
    function render() {
      const tabs = active
        ? [
            ["pages", tr("Pages")],
            ["db", tr("Bases de données")],
            ["people", tr("Membres")],
          ]
        : [
            ["all", tr("Tous")],
            ["mine", tr("Mes espaces d’équipe")],
          ];
      const placeholder = !active
        ? tr("Rechercher une équipe…")
        : state.tab === "people"
          ? tr("Rechercher un membre…")
          : tr("Rechercher une page…");
      const actions =
        !active && admin
          ? button(
              "data-ts-create",
              "plus",
              tr("Nouvel espace d’équipe"),
              "ats-primary",
            )
          : "";
      host.innerHTML =
        (active ? header(active) : "") +
        `
        <div class="ats-toolbar ats-tabs">
          <div role="group" aria-label="${esc(tr("Espaces d’équipe"))}">${tabs.map(([id, text]) => `<button type="button" data-ts-tab="${id}" aria-pressed="${id === state.tab}">${esc(text)}</button>`).join("")}</div>
          ${actions}
        </div>
        <label class="ats-search">${ico("search", 16)}
          <input type="search" data-ts-search aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}" value="${esc(state.term)}">
        </label>
        <div class="ats-list"></div>`;
      results();
      q("[data-ts-search]").oninput = (e) => {
        state.term = e.target.value;
        state.limit = 60;
        results();
        q(".ats-list").scrollTop = 0;
      };
    }
    function switchTab(tab) {
      state.tab = tab;
      state.term = "";
      state.limit = 60;
      render();
      q('[aria-pressed="true"]')?.focus({ preventScroll: true });
    }
    function navigate(id) {
      selected = id;
      expanded.clear();
      Object.assign(detailState, { tab: "pages", term: "", limit: 60 });
      refresh();
      render();
      host.closest("#modal").scrollTop = 0;
      (q("[data-ts-all]") || q('[aria-pressed="true"]'))?.focus({
        preventScroll: true,
      });
    }
    host.onkeydown = (e) => {
      if (!e.target.matches("[data-ts-search]") || e.isComposing) return;
      if (e.key === "Escape" && state.term) {
        e.stopPropagation();
        e.preventDefault();
        e.target.value = "";
        e.target.dispatchEvent(new Event("input", { bubbles: true }));
      }
      if (e.key === "Enter" && (state.term || "").trim()) {
        e.preventDefault();
        q(".ats-list [data-ts-open], .ats-list [data-ts-page]")?.click();
      }
    };
    host.onclick = (e) => {
      const target = e.target.closest("button");
      if (!target || !host.contains(target)) return;
      e.stopPropagation();
      const d = target.dataset;
      if ("tsAll" in d) {
        Object.assign(directoryState, { tab: "all", term: "", limit: 60 });
        return navigate(null);
      }
      if ("tsOpen" in d) return navigate(d.tsOpen);
      if ("tsTab" in d) return switchTab(d.tsTab);
      if ("tsPeople" in d) return switchTab("people");
      if ("tsMore" in d) {
        state.limit += 60;
        results();
        return;
      }
      if ("tsExpand" in d) {
        const id = d.tsExpand;
        expanded.has(id) ? expanded.delete(id) : expanded.add(id);
        results();
        [...host.querySelectorAll("[data-ts-expand]")]
          .find((b) => b.dataset.tsExpand === id)
          ?.focus({ preventScroll: true });
        return;
      }
      refresh();
      if ("tsCreate" in d && !active && admin) return action("create-team");
      if (!active) return render();
      const group = index.summary(active);
      if ("tsManage" in d) return action("teams", active.id);
      if ("tsNew" in d && group.create) return action("restricted", active.id);
      if ("tsPage" in d && group.pages.some((x) => x.page.id === d.tsPage))
        return openPage(d.tsPage);
      render();
    };
    refresh();
    render();
  }
  window.AtlasTeamspaces = { open };
})();
