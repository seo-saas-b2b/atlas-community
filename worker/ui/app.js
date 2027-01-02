"use strict";
const i18n = window.AtlasI18n,
  tr = i18n.t;
const $ = (s) => document.querySelector(s),
  root = $("#root"),
  modal = $("#modal"),
  esc = (x) =>
    String(x ?? "").replace(
      /[<>&"']/g,
      (c) =>
        ({
          "<": "&lt;",
          ">": "&gt;",
          "&": "&amp;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    ),
  id = () => crypto.randomUUID();
const params = new URLSearchParams(location.hash.slice(1));
const communityVersion = document.documentElement.dataset.version || "0.12.1";
const shared = false; // Public views are disabled on private installations.
// Capture this document's session precondition once. Never send it to an
// external site, an agent transport, persistent storage or another tab.
const contextId = document.head.querySelector(
  'meta[name="atlas-document"]',
)?.content;
window.AtlasDocumentHeaders = Object.freeze(
  contextId ? { "X-Atlas-Document": contextId } : {},
);
let me,
  w,
  p,
  pages = [],
  ro = false,
  dirty = false,
  saving,
  timer,
  toastTimer,
  collapsed = new Set();
const menuActions = new Set([
  "more", "account", "spaces", "new", "child", "restricted", "customize", "move",
]);
const menuAttrs = (a) =>
  menuActions.has(a) ? ' aria-haspopup="dialog" aria-expanded="false"' : "";
const btn = (a, icon, label = "", value = "", cls = "") =>
  `<button type="button" class="act ${cls}" data-a="${a}" data-v="${esc(value)}"${menuAttrs(a)} title="${esc(label || a)}">${icon ? ico(icon) : ""}${label ? "<span>" + esc(label) + "</span>" : ""}</button>`;
const mini = (a, icon, title, v = "") =>
  `<button type="button" class="act small" data-a="${a}" data-v="${esc(v)}"${menuAttrs(a)} aria-label="${esc(title)}" title="${esc(title)}">${ico(icon)}</button>`;
function toast(msg) {
  if (sessionEnded) return;
  msg = i18n.error(msg);
  if (modal.open) {
    let note = modal.querySelector(".error");
    if (!note) {
      note = document.createElement("p");
      note.className = "error";
      modal.append(note);
    }
    note.textContent = msg;
    return;
  }
  $("#toast").textContent = msg;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($("#toast").textContent = ""), 4500);
}

const appMenus = [];
const menuControls = (view) =>
  [...view.querySelectorAll('button:not(:disabled), [role="button"][tabindex="0"]')].filter(
    (button) => !button.closest("[hidden]"),
  );
const focusWithoutScroll = (node) => {
  if (node?.isConnected) node.focus({ preventScroll: true });
};
let modalAnchor, modalMenus, requestedPopupAnchor, placementFrame;
const surfaceResize = window.ResizeObserver && new ResizeObserver(schedulePlacement);
const menuPrivacy = new MutationObserver(() => {
  if (document.documentElement.hasAttribute("data-atlas-covered")) hideAppMenus();
});
menuPrivacy.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-atlas-covered"],
});

function hideAppMenus(keep = 0, restoreFocus = false) {
  const removed = appMenus.splice(keep);
  const focus = removed[0]?.anchor;
  for (const { view, anchor } of removed.reverse()) {
    surfaceResize?.unobserve(view);
    surfaceResize?.unobserve(anchor);
    view.hidePopover?.();
    view.remove();
    anchor.setAttribute("aria-expanded", "false");
    anchor.removeAttribute("aria-controls");
  }
  if (restoreFocus) focusWithoutScroll(focus);
}
function placeSurfaces() {
  for (const [index, { view, anchor }] of appMenus.entries()) {
    if (!anchor.isConnected || !anchor.getClientRects().length) {
      hideAppMenus(index);
      break;
    }
    const rect = anchor.getBoundingClientRect();
    const clip = anchor.closest(".app-menu, aside .tree")?.getBoundingClientRect();
    if (clip && (rect.bottom <= clip.top || rect.top >= clip.bottom)) {
      hideAppMenus(index);
      break;
    }
    view.dataset.placement = window.AtlasDropdown.position(view, anchor, {
      alignRight: index === 0 && !!anchor.closest("main > header"),
    });
  }
  if (modal.open && modalAnchor) {
    window.AtlasDropdown.position(modal, modalAnchor, {
      alignRight: !!modalAnchor.closest?.("main > header"),
    });
  }
}
function schedulePlacement() {
  if (placementFrame || (!appMenus.length && !modalAnchor)) return;
  placementFrame = requestAnimationFrame(() => {
    placementFrame = 0;
    placeSurfaces();
  });
}
window.addEventListener("resize", schedulePlacement);
window.addEventListener("scroll", schedulePlacement, true);
window.visualViewport?.addEventListener("resize", schedulePlacement);
window.visualViewport?.addEventListener("scroll", schedulePlacement);

function showAppMenu(entry) {
  const { view, anchor, top = 0 } = entry;
  if (!anchor.isConnected) return;
  document.body.append(view);
  view.showPopover?.();
  anchor.setAttribute("aria-haspopup", "dialog");
  anchor.setAttribute("aria-expanded", "true");
  anchor.setAttribute("aria-controls", view.id);
  appMenus.push(entry);
  surfaceResize?.observe(view);
  surfaceResize?.observe(anchor);
  placeSurfaces();
  view.scrollTop = top;
}
function appMenu(title, html, anchor) {
  if (!anchor?.isConnected || sessionEnded || document.documentElement.hasAttribute("data-atlas-covered")) return;
  const parent = appMenus.findIndex(({ view }) => view.contains(anchor));
  const depth = parent + 1;
  if (appMenus[depth]?.anchor === anchor) return hideAppMenus(depth, true);
  hideAppMenus(depth);
  const view = document.createElement("div");
  view.className = "app-menu";
  view.id = depth ? `app-menu-${depth}` : "app-menu";
  if (view.showPopover) view.setAttribute("popover", "manual");
  view.setAttribute("role", "dialog");
  view.setAttribute("aria-label", title);
  view.tabIndex = -1;
  const back = depth ? mini("menu-back", "right", tr("Retour · ") + appMenus[parent].title) : "";
  view.innerHTML = `<div class="line modal-title">${back}<strong>${esc(title)}</strong>${mini("menu-close", "close", tr("Fermer"))}</div>${html}`;
  view.addEventListener("keydown", (event) => appMenuKey(event, view));
  showAppMenu({ view, anchor, title });
  focusWithoutScroll(view.querySelector(".act:not(.small):not(:disabled)") || view);
  return view;
}
function appMenuKey(event, view) {
  if (event.defaultPrevented || event.isComposing) return;
  const { key, target } = event;
  const depth = appMenus.findIndex((entry) => entry.view === view);
  if (key === "Escape" || (key === "ArrowLeft" && depth > 0)) {
    event.preventDefault();
    return hideAppMenus(depth, true);
  }
  if (key === "ArrowRight" && target.closest(".nest, .settings-entry")) {
    event.preventDefault();
    return target.click();
  }
  if (["Enter", " "].includes(key) && target.matches('[role="button"]')) {
    event.preventDefault();
    return target.click();
  }
  const buttons = menuControls(view);
  const index = buttons.indexOf(target);
  if (key === "Tab") {
    if (event.shiftKey ? index <= 0 : index === buttons.length - 1)
      hideAppMenus(0, true);
    return;
  }
  if (!buttons.length || !["ArrowUp", "ArrowDown", "Home", "End"].includes(key))
    return;
  event.preventDefault();
  const last = buttons.length - 1;
  const next = {
    Home: 0,
    End: last,
    ArrowDown: (index + 1) % buttons.length,
    ArrowUp: index <= 0 ? last : index - 1,
  }[key];
  buttons[next].focus();
}
function dismissOutsideMenus(event) {
  if (!appMenus.length || event.target.closest?.("dialog[open]")) return;
  if (appMenus.some(({ view, anchor }) => view.contains(event.target) || anchor.contains(event.target)))
    return;
  hideAppMenus();
}
document.addEventListener("pointerdown", dismissOutsideMenus, true);
document.addEventListener("click", dismissOutsideMenus, true);
window.addEventListener("pagehide", () => hideAppMenus());

function setModalAnchor(anchor = null) {
  modalAnchor = anchor;
  modal.toggleAttribute("data-popup", !!anchor);
  if (anchor) {
    surfaceResize?.observe(modal);
  } else {
    surfaceResize?.unobserve(modal);
    for (const property of ["margin", "top", "left", "right", "bottom", "max-width", "max-height", "--atlas-menu-width"])
      modal.style.removeProperty(property);
  }
}

// Nested dialogs retain their controls and scroll positions, including unsubmitted input.
const panels = [];
let activeResume,
  activeTitle = "";
function clearPanels() {
  panels.length = 0;
  activeResume = null;
  activeTitle = "";
  modalMenus = null;
  setModalAnchor();
}
function returnPanel() {
  const prev = panels.pop();
  if (!prev) {
    const saved = modalMenus;
    modalMenus = null;
    modal.close();
    if (saved && !document.documentElement.hasAttribute("data-atlas-covered")) {
      saved.entries.forEach(showAppMenu);
      focusWithoutScroll(saved.focus);
    }
    return;
  }
  window.AtlasPicker?.close();
  modal.replaceChildren(...prev.nodes);
  activeTitle = prev.title;
  activeResume = prev.resume;
  modal.setAttribute("aria-label", activeTitle);
  setModalAnchor(prev.anchor);
  placeSurfaces();
  modal.scrollTop = prev.top;
  for (const b of modal.querySelectorAll("[data-a=theme]"))
    b.setAttribute(
      "aria-pressed",
      b.dataset.v === document.documentElement.dataset.appearance,
    );
  if (prev.focus?.isConnected) prev.focus.focus({ preventScroll: true });
  if (activeResume)
    Promise.resolve(activeResume()).catch((e) => toast(e.message));
  else if (activeTitle === tr("Agents et applications"))
    integrations("access").catch((e) => toast(e.message));
}
modal.addEventListener("cancel", (e) => {
  if (panels.length || modalMenus) {
    e.preventDefault();
    returnPanel();
  }
});
modal.addEventListener("close", () => {
  if (modal.open) return;
  window.AtlasPicker?.close();
  clearPanels();
  modal.replaceChildren();
});
function box(title, html, popup = false, onResume = null) {
  const focus = document.activeElement;
  const conflict = title === tr("Conflit de versions");
  const trigger = requestedPopupAnchor || focus;
  const anchor = !popup || trigger === document.body
    ? null
    : trigger.closest?.("#modal, .app-menu") ? trigger.getBoundingClientRect() : trigger;
  if (!modal.open) {
    clearPanels();
    if (!conflict && appMenus.length) {
      modalMenus = {
        entries: appMenus.map((entry) => ({ ...entry, top: entry.view.scrollTop })),
        focus,
      };
    }
    hideAppMenus(0, true);
  } else if (title !== activeTitle && !conflict) {
    if (panels.length > 9) panels.shift();
    panels.push({
      title: activeTitle,
      resume: activeResume,
      focus,
      nodes: [...modal.childNodes],
      top: modal.scrollTop,
      anchor: modalAnchor,
    });
  }
  if (conflict) clearPanels();
  activeTitle = title;
  activeResume = onResume;
  modal.setAttribute("aria-label", title);
  setModalAnchor(anchor);
  const backTitle = panels.at(-1)?.title || modalMenus?.entries.at(-1).title;
  modal.innerHTML = `<div class="line modal-title">${backTitle ? mini("return", "right", tr("Retour · ") + backTitle) : ""}<strong>${esc(title)}</strong>${mini("close", "close", tr("Fermer"))}</div>${html}`;
  modal.scrollTop = 0;
  if (!modal.open) modal.showModal();
  else
    modal.querySelector(".modal-title button")?.focus({ preventScroll: true });
  placeSurfaces();
  for (const select of modal.querySelectorAll("select:not([data-native])")) {
    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "app-choice";
    const sync = () => {
      trigger.innerHTML =
        esc(select.selectedOptions[0]?.textContent) + ico("down", 15);
    };
    sync();
    select.after(trigger);
    select.hidden = true;
    const isRole =
      select.hasAttribute("data-user") || select.hasAttribute("data-access");
    trigger.setAttribute(
      "aria-label",
      select.getAttribute("aria-label") ||
        (isRole ? tr("Accès du membre") : tr("Langue cible")),
    );
    trigger.onclick = () => {
      const list = [...select.options].map((o, i) => ({
        name: o.textContent,
        color: isRole ? ["gray", "yellow", "blue", "green"][i] : "default",
      }));
      AtlasPicker.open({
        anchor: trigger,
        field: {
          name: isRole ? tr("Rôle") : tr("Langue cible"),
          type: "select",
          options: list,
        },
        value: select.selectedOptions[0].textContent,
        options: list,
        autoFocus: false,
        onChange(value) {
          const index = list.findIndex((v) => v.name === value);
          if (index < 0 || index === select.selectedIndex) return;
          select.selectedIndex = index;
          sync();
          select.dispatchEvent(new Event("change", { bubbles: true }));
        },
      });
    };
  }
}
const paletteLabels = {
  default: "Par défaut",
  gray: "Gris",
  brown: "Marron",
  orange: "Orange",
  yellow: "Jaune",
  green: "Vert",
  blue: "Bleu",
  purple: "Violet",
  pink: "Rose",
  red: "Rouge",
};
const swatch = (k) => (Object.hasOwn(paletteLabels, k) ? k : "default");
function coverMarkup(page) {
  return window.AtlasDecoration.cover(page, ro);
}
function pageIcon(page) {
  if (
    page &&
    !page.iconOverride &&
    ["page", "table", "home"].includes(page.icon) &&
    Object.hasOwn(w?.iconHints || {}, page.id)
  ) {
    const hint = w.iconHints[page.id];
    if (typeof hint === "string" && hint) return hint;
  }
  return page?.icon ?? "page";
}
function workspaceIcon(space) {
  return space?.icon;
}
function headerTools(page) {
  if (ro) return "";
  const control = (name, icon, label, short) =>
    btn(name, icon, label)
      .replace("<span>", '<span class="dec-full">')
      .replace(
        "</button>",
        '<span class="dec-short">' + esc(short) + "</span></button>",
      )
      .replace("<button", '<button aria-label="' + esc(label) + '"');
  return [
    !page.db &&
      control("page-columns", "li:columns-3", tr("Colonnes"), tr("Colonnes")),
    !page.icon &&
      control("icons", "li:sparkles", tr("Ajouter une icône"), tr("Icône")),
    !page.cover &&
      control(
        "cover-menu",
        "li:image",
        tr("Ajouter une couverture"),
        tr("Couverture"),
      ),
    !page.desc &&
      control(
        "add-description",
        "li:file-text",
        tr("Ajouter une description"),
        tr("Description"),
      ),
  ]
    .filter(Boolean)
    .join("");
}
function refreshHeaderTools() {
  const box = $(".page-actions");
  if (box) box.innerHTML = headerTools(p);
}
function resizeDesc() {
  const el = $("#desc");
  if (el && !el.hidden) {
    el.style.height = "auto";
    el.style.height = el.scrollHeight + "px";
  }
}
function coverOptions(page) {
  return {
    current: page,
    element: $("main>.page-cover"),
    upload: ro ? null : uploadFor(page),
    onPick(patch) {
      if (page !== p || !canEdit(page)) return;
      Object.assign(page, patch);
      const m = $("main");
      m.querySelector(":scope>.page-cover")?.remove();
      if (page.cover)
        m.querySelector("header").insertAdjacentHTML(
          "afterend",
          coverMarkup(page),
        );
      m.querySelector("article")?.classList.toggle("covered", !!page.cover);
      window.AtlasDecoration.bindCover(coverOptions(page));
      refreshHeaderTools();
      sizeTitle();
      save();
      hideAppMenus(0, true);
      if (modal.open) modal.close();
    },
  };
}
function customize(anchor) {
  const palette = (key, label) =>
    `<div class="tint-label">${label}<span>${tr(paletteLabels[swatch(p[key])])}</span></div><div class="tint-group" role="group" aria-label="${label}">${Object.entries(
      paletteLabels,
    )
      .map(
        ([v, n]) =>
          `<button type="button" class="tone-button" data-tone="${v}" data-tint="${key}" title="${tr(n)}" aria-label="${label} · ${tr(n)}" aria-pressed="${swatch(p[key]) === v}">${key === "background" ? ico("tick", 16) : "A"}</button>`,
      )
      .join("")}</div>`;
  const view = appMenu(
    tr("Style de la page"),
    `<div class="tint-sample" data-paper="${swatch(p.background)}" data-titlecolor="${swatch(p.titleColor)}">${ico(pageIcon(p), 22)}<b>${esc(p.title || tr("Sans titre"))}</b></div>` +
      palette("titleColor", tr("Titre et icône")) +
      palette("background", tr("Arrière-plan")) +
      "<hr>" +
      btn("cover-menu", "layers", tr("Couverture"), "", "nest") +
      btn("icons", "palette", tr("Icône de la page"), "", "nest") +
      (!p.db
        ? btn(
            "size",
            "expand",
            p.wide ? tr("Largeur normale") : tr("Pleine largeur"),
          )
        : "") +
      "<hr>" +
      themes(),
    anchor,
  );
  view?.querySelectorAll("[data-tint]").forEach(
    (b) =>
      (b.onclick = () => {
        if (ro) return;
        const key = b.dataset.tint;
        p[key] = swatch(b.dataset.tone);
        const group = b.parentElement;
        group.previousElementSibling.querySelector("span").textContent = tr(
          paletteLabels[p[key]],
        );
        group
          .querySelectorAll("button")
          .forEach((k) => k.setAttribute("aria-pressed", k === b));
        const sample = view.querySelector(".tint-sample");
        sample.dataset.paper = swatch(p.background);
        sample.dataset.titlecolor = swatch(p.titleColor);
        const m = $("main");
        m.dataset.paper = sample.dataset.paper;
        m.dataset.titlecolor = sample.dataset.titlecolor;
        nav();
        save();
      }),
  );
}
function coverMenu(anchor) {
  window.AtlasDecoration.chooseCover({ ...coverOptions(p), anchor });
}
function iconMenu(workspace, anchor) {
  const page = p,
    space = w,
    target = workspace ? w : page;
  if (workspace ? !canAdmin() : !canEdit(page)) return;
  window.AtlasDecoration.chooseIcon({
    current: workspace ? workspaceIcon(target) : pageIcon(target),
    nativeOnly: workspace,
    upload: workspace ? null : uploadFor(page),
    anchor,
    onPick(icon) {
      if (
        w !== space ||
        p !== page ||
        (workspace ? !canAdmin() : !canEdit(page))
      )
        return;
      target.icon = icon;
      if (
        !workspace &&
        (target.source || Object.hasOwn(w.iconHints || {}, target.id))
      ) {
        target.iconOverride = true;
        if (w.iconHints) delete w.iconHints[target.id];
      }
      if (workspace) {
        const meta = me.workspaces.find((x) => x.id === space.id);
        if (meta) meta.icon = icon;
      } else {
        const button = $(".heading .symbol");
        button.innerHTML = ico(icon, 30);
        button.hidden = !icon;
        $("#crumb-icon").innerHTML = ico(icon);
        refreshHeaderTools();
        sizeTitle();
      }
      nav();
      save();
      hideAppMenus(0, true);
      if (modal.open) modal.close();
    },
  });
}
function statusTag(base, r) {
  const supplied = base.db.fieldOptions?.status?.find(
    (x) => x.name === r.status,
  );
  const hue =
    supplied?.color ||
    {
      "À faire": "gray",
      "En cours": "blue",
      "En revue": "yellow",
      Terminé: "green",
    }[r.status] ||
    "default";
  return AtlasPicker.tag(
    i18n.label(base.db, "status", r.status),
    hue,
    "status",
  );
}

function settingsMenuItem(from) {
  return `<button type="button" class="act settings-entry" data-a="settings" data-v="${from}" aria-label="${esc(tr("Paramètres"))}">${ico("settings")}<span>${esc(tr("Paramètres"))}</span><small lang="${i18n.lang}">${i18n.languages[i18n.lang]}</small>${ico("right", 14)}</button>`;
}
function workspaceTools(from) {
  return (
    settingsMenuItem(from) +
    (me.user?.isMember ? btn("column-excerpts", "table", tr("Colonnes partagées"), "", "nest") : "") +
    btn("members", "team", tr("Membres"), "", "nest") +
    btn("trash", "trash", tr("Corbeille"), "", "nest")
  );
}
function logoutButton() {
  return `<button type="button" class="act" data-a="logout"><svg width="17" height="17" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><path d="M10 4H4v16h6M9 12h12m-5-5 5 5-5 5"/></svg><span>${esc(tr("Se déconnecter"))}</span></button>`;
}
function accountMenu(anchor) {
  if (shared) return;
  appMenu(
    tr("Mon compte"),
    '<div class="al-account">' +
      workspaceTools("account") +
      "<hr>" +
      btn("spaces", workspaceIcon(w), tr("Espaces de travail"), "", "nest") +
      logoutButton() +
      "</div>",
    anchor,
  );
}
function agentSettings() {
  if (w.role !== "owner") return "";
  const build = "Atlas Community " + esc(communityVersion);
  return (
    btn("notion-import", "li:upload", "Import from Notion", "", "nest") +
    btn("agents", "layers", tr("Agents et applications"), "", "nest") +
    '<p class="lang-note">' +
    build +
    "</p>"
  );
}
let settingsFrom = "",
  choosingLanguage = false;
function settings(from = "") {
  settingsFrom = from;
  const heading = tr("Langue de l’interface");
  box(
    tr("Paramètres"),
    `<div class="lang-heading">${ico("globe", 17)}<strong>${heading}</strong></div>
    <div class="language-list" role="group" aria-label="${heading}">${Object.entries(
      i18n.languages,
    )
      .map(
        ([code, name]) =>
          `<button class="act lang-row" data-a="language" data-v="${code}" type="button" aria-pressed="${i18n.lang === code}" lang="${code}"><span>${name}</span>${i18n.lang === code ? ico("tick", 18) : ""}</button>`,
      )
      .join("")}</div>
    <p class="lang-note">${tr(shared ? "Le choix de langue est enregistré dans ce navigateur." : "Ce réglage s’applique à votre compte sur tous vos appareils. Le contenu des pages reste inchangé.")}</p>` +
      themes() +
      (shared
        ? ""
        : "<hr>" +
          (w.role === "owner" || me.user.isMember
            ? btn(
                "security",
                "li:shield-check",
                window.AtlasSecurity?.label || "Security",
                "",
                "nest",
              )
            : "") +
          imagePrivacyEntry() +
          btn("members", "team", tr("Membres"), "", "nest") +
          btn("team-hub", "layers", tr("Espaces d’équipe"), "", "nest") +
          btn("prefs", "bolt", tr("Réglages de Calm"), "", "nest") +
          agentSettings()),
  );
}
// The server sends the same choice in the document policy and this flag.
// Keep it out of workspace snapshots, saved page markup and localStorage.
const imagePolicy = document.head.querySelector(
  'meta[name="atlas-remote-images"]',
);
const imagesEnabled = () => imagePolicy?.content === "on";
let privacyChannel;
function restrictImages() {
  if (!imagesEnabled()) return;
  imagePolicy.content = "off";
  const rule = document.createElement("meta");
  rule.httpEquiv = "Content-Security-Policy";
  rule.content = "img-src 'self' blob: data:";
  document.head.append(rule);
  window.AtlasDecoration?.close?.();
  for (const state of modal.querySelectorAll("[data-image-state]"))
    state.textContent = tr("Bloquées");
  if (modal.querySelector("[data-change-images]")) imagePrivacySettings();
}
try {
  privacyChannel = new BroadcastChannel("atlas-image-privacy");
  privacyChannel.onmessage = (e) => {
    if (e.data === "block") restrictImages();
  };
} catch {}
function imagePrivacyEntry() {
  return `<button type="button" class="act settings-entry" data-a="image-privacy">${ico("li:image")}<span>${tr("Images externes")}</span><small data-image-state>${imagesEnabled() ? tr("Autorisées") : tr("Bloquées")}</small>${ico("right", 14)}</button>`;
}
function imagePrivacySettings() {
  if (!imagePolicy || imagePolicy.content === "locked")
    return box(
      tr("Images externes"),
      `<p>${tr("L’administrateur a désactivé les images externes. Vous pouvez importer un fichier.")}</p>`,
    );
  const allowed = imagesEnabled();
  box(
    tr("Images externes"),
    `<p>${tr("Les sites qui hébergent ces images peuvent voir votre adresse IP et l’heure de consultation. Les recherches Unsplash transmettent les termes saisis.")}</p>
    <p class="lang-note">${tr("Ce choix vaut pour cette session dans ce navigateur. Les fichiers importés restent disponibles. La page se rechargera.")}</p>
    <button class="act blue" data-change-images type="button">${ico(allowed ? "lock" : "li:image")}${allowed ? tr("Bloquer les images externes") : tr("Autoriser pour cette session")}</button>`,
  );
  const button = modal.querySelector("[data-change-images]");
  button.onclick = async () => {
    button.disabled = true;
    try {
      if (!(await flush()) || !button.isConnected || !modal.open) return;
      const response = await fetch("/api/imagePrivacy", {
        method: "POST",
        headers: {
          ...window.AtlasDocumentHeaders,
          "X-Atlas-Remote-Images": allowed ? "block" : "allow",
        },
        credentials: "same-origin",
        mode: "same-origin",
        cache: "no-store",
        redirect: "error",
        referrerPolicy: "origin",
      });
      if (response.status === 401) return exitWorkspace();
      if (response.status !== 204) throw Error();
      if (allowed) {
        privacyChannel?.postMessage("block");
        restrictImages();
      }
      if (await flush()) location.reload();
    } catch {
      toast(tr("Impossible de modifier l’autorisation. Réessayez."));
    } finally {
      button.disabled = false;
    }
  };
}
function setupLanguage(code) {
  i18n.use(code);
  window.activateAtlasWidgets();
}
async function setLanguage(code) {
  if (!i18n.valid(code) || code === i18n.lang || choosingLanguage) return;
  if (sealedPending()) return;
  choosingLanguage = true;
  const list = modal.querySelector(".language-list");
  list?.setAttribute("aria-busy", "true");
  try {
    if (!(await flush())) return;
    if (!shared) {
      const response = await api("language", { language: code });
      me.language = response.language;
    }
    const showAgain = modal.open && list?.isConnected;
    const source = settingsFrom;
    const main = $("main"),
      top = main.scrollTop;
    const scroll = $(".ndb-table-scroll,.ndb-board")?.scrollLeft || 0;
    const activeRecord = new URLSearchParams(location.hash.slice(1));
    window.AtlasPicker?.close();
    $("#body")?._editorCleanup?.();
    $("#body")?._dbCleanup?.();
    titleObserver?.disconnect();
    setupLanguage(code);
    if (!shared) nav();
    content();
    main.scrollTop = top;
    const grid = $(".ndb-table-scroll,.ndb-board");
    if (grid) grid.scrollLeft = scroll;
    if (activeRecord.has("row") && p?.db)
      window.openDBRow?.(activeRecord.get("row"), {
        full: activeRecord.get("full") === "1",
      });
    if (showAgain) {
      clearPanels();
      modal.close();
      const sourceAnchor = {
        more: "main > header [data-a=more]",
        spaces: "aside .brand [data-a=spaces]",
        account: "aside footer [data-a=account]",
      }[source];
      if (sourceAnchor) $(sourceAnchor)?.click();
      settings(source);
      modal
        .querySelector('[data-a="language"][aria-pressed="true"]')
        ?.focus({ preventScroll: true });
    }
  } finally {
    list?.removeAttribute("aria-busy");
    choosingLanguage = false;
  }
}
function descriptionFor(page) {
  // The importer generated this description. Localise only that known placeholder.
  const count =
    page.source &&
    /^(\d+) fiches importées de Notion$/.exec(page.desc || "")?.[1];
  if (!count) return page.desc;
  return tr(
    +count === 1
      ? "{0} fiche importée de Notion"
      : "{0} fiches importées de Notion",
    count,
  );
}

function themes() {
  return (
    `<p class="caption">${tr("Apparence")}</p><div class="appearance" role="group" aria-label="${tr("Apparence")}">` +
    [
      ["system", "system", tr("Système")],
      ["light", "sun", tr("Clair")],
      ["dark", "moon", tr("Sombre")],
    ]
      .map(([key, icon, name]) =>
        btn("theme", icon, name, key).replace(
          "<button",
          '<button aria-pressed="' +
            (document.documentElement.dataset.appearance === key) +
            '"',
        ),
      )
      .join("") +
    "</div>"
  );
}
function imported(x) {
  return Boolean(x?.source && !x.atlasBlocks);
}
// Presentation hints are scoped to a loaded page object. Merely viewing an
// import never mutates its saved content or the change tracking baseline.
const notionFormatting = new WeakMap();
function rich(x) {
  if (x.sourceText != null && !x.atlasBlocks)
    return rowContentHTML({ ...x, notes: x.sourceText }, pages);
  const hint = notionFormatting.get(x);
  if (hint && !x.atlasBlocks && hint.original === x.html)
    return cleanAtlasHTML(hint.styled, pages);
  const html = x.html || "";
  return imported(x) ? cleanAtlasHTML(html, pages) : html;
}
function readable(value) {
  return cleanAtlasText(value, pages);
}
function plain(x) {
  return readable(rich(x).replace(/<[^>]*>/g, " "));
}
let titleObserver;
function sizeTitle() {
  const title = $("#title");
  if (!title) return;
  title.style.height = "auto";
  title.style.height = title.scrollHeight + "px";
}
function adoptData() {
  pages = w.data.pages;
  Object.defineProperty(pages, "notionNames", {
    value: w.data.notionNames || {},
    configurable: true,
  });
  baseline = snapshot();
  baselineMeta = { name: w.name, icon: w.icon };
  awaitingMergedView = false;
}
let sessionEnded = false,
  screenPrivacy,
  lastInput = -Infinity;
for (const event of ["pointerdown", "keydown", "wheel", "touchmove"])
  document.addEventListener(
    event,
    (e) => {
      if (e.isTrusted && !document.hidden) lastInput = performance.now();
    },
    { capture: true, passive: true },
  );
function signedOut() {
  screenPrivacy?.notify();
  exitWorkspace();
}
function exitWorkspace() {
  if (sessionEnded) return;
  clearSealedView();
  sessionEnded = true;
  clearTimeout(timer);
  clearTimeout(toastTimer);
  screenPrivacy?.stop();
  window.dispatchEvent(new Event("atlas-session-end"));
  hideAppMenus();
  clearPanels();
  window.AtlasClipboard?.clear();
  window.AtlasVault?.destroy();
  document.title = "Atlas";
  document.body.replaceChildren();
  location.replace("/");
}
async function api(a, data = {}) {
  if (sessionEnded) throw Error();
  // This document blocks referrers by default. Keep Origin available on
  // same-origin POSTs without passing page paths or allowing redirects.
  let r = await fetch("/api/" + a, {
      method: "POST",
      mode: "same-origin",
      referrerPolicy: "origin",
      redirect: "error",
      signal: a === "session" ? AbortSignal.timeout?.(15000) : undefined,
      headers: {
        ...window.AtlasDocumentHeaders,
        "Content-Type": "application/json",
        ...(a === "version" &&
        !document.hidden &&
        performance.now() - lastInput < 12000
          ? { "X-Atlas-Activity": "1" }
          : {}),
      },
      body: JSON.stringify(data),
    }),
    x = await r.json().catch(() => {
      throw Object.assign(Error(tr("Service indisponible")), { status: r.status });
    });
  if (sessionEnded) throw Error();
  // Only an explicit owner-session rejection ends the workspace. A network
  // failure or a denied agent operation must leave the owner's draft intact.
  if (!shared && r.status === 401 && x.error === "Sign in required")
    exitWorkspace();
  if (!r.ok)
    throw Object.assign(Error(i18n.error(x.error)), { status: r.status });
  if (a === "load" && x.formatting) {
    for (const page of x.data.pages) {
      if (page.atlasBlocks || !Object.hasOwn(x.formatting, page.id)) continue;
      const styled = x.formatting[page.id];
      if (typeof styled === "string" && styled)
        notionFormatting.set(page, { original: page.html, styled });
    }
    delete x.formatting;
  }
  return x;
}
function save() {
  if (shared || !w) return;
  dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flush, 350);
  state(tr("Enregistrement…"));
}
let saveFailed = false;
function pendingButton(el) {
  el.innerHTML = btn("pending", "lock", tr("Non enregistré"));
}
function state(t) {
  saveFailed = t === tr("Non enregistré");
  window.dispatchEvent(new CustomEvent("atlas-save", { detail: t }));
  const el = $("#state");
  if (!el) return;
  el.textContent = t;
  el.title = t;
  el.toggleAttribute("data-saving", t === tr("Enregistrement…"));
  if (saveFailed) pendingButton(el);
}
// A keystroke on a card in a large database should not resend hundreds of unrelated records.
function changedPages(pages, baseline, snap) {
  const changes = [],
    recordChanges = [];
  for (const page of pages) {
    const original = baseline.get(page.id);
    if (original === snap.get(page.id)) continue;
    if (page.db && original && original.length > 24000) {
      const before = JSON.parse(original);
      const old = before.db?.rows,
        current = page.db.rows;
      if (
        old &&
        current.length === old.length &&
        current.every((r, i) => r.id && r.id === old[i].id)
      ) {
        const shell = (p) =>
          JSON.stringify({ ...p, db: { ...p.db, rows: [] } });
        if (shell(before) === shell(page)) {
          for (const [index, row] of current.entries()) {
            if (JSON.stringify(row) !== JSON.stringify(old[index]))
              recordChanges.push({ pageId: page.id, index, row });
          }
          continue;
        }
      }
    }
    changes.push(page);
  }
  return { changes, recordChanges };
}
function conflictDetails(error) {
  const info = error.conflicts?.[0];
  if (!info?.pageId) return "";
  const left = error.mine.find((x) => x.id === info.pageId),
    right = error.other.find((x) => x.id === info.pageId);
  const record = (page) =>
    info.rowId ? page?.db?.rows?.find((x) => x.id === info.rowId) : page;
  const a = record(left),
    b = record(right);
  if (!a || !b) return "";
  const label = {
    title: "Titre",
    html: "Contenu de la page",
    notesHTML: "Contenu de la fiche",
    notes: "Contenu de la fiche",
    status: "Statut",
    priority: "Priorité",
    due: "Échéance",
    assignee: "Responsable",
    view: "Propriétés et vues",
    schema: "Propriétés et vues",
  };
  const key = info.field;
  const name = Object.hasOwn(label, key)
    ? tr(label[key])
    : left.db?.properties?.find((x) => x.id === key)?.name;
  const text = (x) => {
    if (
      !Object.hasOwn(x, key) ||
      (typeof x[key] === "object" && !Array.isArray(x[key]))
    )
      return "";
    if (["html", "notesHTML"].includes(key))
      return rowContentText(x[key] || "", true);
    return Array.isArray(x[key]) ? x[key].join(", ") : String(x[key] ?? "");
  };
  const local = text(a),
    theirs = text(b);
  return (
    `<p><b>${esc([left.title, info.rowId && a.title, name].filter(Boolean).join(" · ") || tr("Sans titre"))}</b></p>` +
    (local || theirs
      ? `<label class="conflict-compare">${tr("Votre saisie")}<textarea id="local-conflict" readonly>${esc(local)}</textarea></label><label class="conflict-compare">${tr("Version de l’équipe")}<textarea readonly>${esc(theirs)}</textarea></label>${local ? btn("copy-url", "copy", tr("Copier ma saisie"), local) : ""}`
      : "")
  );
}
async function flush() {
  if (saving) await saving;
  if (!dirty || saving || !w || shared) return !dirty;
  dirty = false;
  const current = w,
    snap = snapshot();
  const request = {
    id: w.id,
    ...changedPages(pages, baseline, snap),
    order: pages.map((x) => x.id),
    name: w.name,
    icon: w.icon,
    version: w.version,
    accessVersion: w.accessVersion,
  };
  saving = window.AtlasSaveSync.persist({
    api,
    request,
    baseline,
    snapshot: snap,
    baseMeta: baselineMeta,
    roles: w.roles,
    role: w.role,
    needsRefresh: awaitingMergedView,
    changes: changedPages,
    active: () => w === current,
  })
    .then((r) => {
      if (current !== w) return;
      current.version = r.version;
      baseline = snap;
      baselineMeta = { name: request.name, icon: request.icon };
      awaitingMergedView = !!r.merged;
      state(
        dirty
          ? tr("Enregistrement…")
          : r.merged
            ? tr("Modifications fusionnées")
            : "",
      );
      if (r.merged && !dirty)
        setTimeout(() => {
          if (w === current && awaitingMergedView && !dirty && !saving)
            pollUpdates();
        }, 250);
    })
    .catch((e) => {
      if (current !== w) return;
      dirty = true;
      state(tr("Non enregistré"));
      if (e.status === 409) {
        const detail = conflictDetails(e);
        box(
          tr("Conflit de versions"),
          "<p>" +
            tr(
              detail
                ? "Deux personnes ont modifié le même élément. Votre saisie reste disponible ici."
                : "Un autre membre a enregistré une modification. Exportez votre copie avant de recharger.",
            ) +
            "</p>" +
            detail +
            btn("pending", "lock", tr("Modifications en attente")) +
            btn("reload", "clock", tr("Recharger la version de l’équipe")),
        );
      } else toast(e.message);
    })
    .finally(() => (saving = null));
  await saving;
  return !dirty;
}
addEventListener("beforeunload", (e) => {
  if (!sessionEnded && (dirty || saving)) {
    e.preventDefault();
    e.returnValue = "";
  }
});
document.addEventListener("visibilitychange", () => {
  if (document.hidden) flush();
});
async function start() {
  me = await api("me");
  setupLanguage(me.user ? me.language : i18n.lang);
  if (!me.user) return location.replace("/");
  screenPrivacy = window.AtlasScreenPrivacy({
    identity: me.user.id,
    validate: async () => (await api("session")).userId,
    exit: exitWorkspace,
  });
  if (me.user.isMember && !me.workspaces.length) {
    history.replaceState(null, "", location.pathname);
    document.title = window.AtlasMembers.t("noAccess") + " · Atlas";
    root.innerHTML = `<section class="auth">${landscape()}<div class="signin">
      <h1>${esc(window.AtlasMembers.t("noAccess"))}</h1>
      <p>${esc(window.AtlasMembers.t("checkAccess"))}</p>
      ${btn("reload", "refresh", window.AtlasMembers.t("refresh"), "", "blue")}
      ${logoutButton()}
    </div></section>`;
    return;
  }
  if (params.has("join") || params.has("public")) {
    history.replaceState(null, "", location.pathname);
    throw Object.assign(Error(), { disabledLink: true });
  }
  if (
    params.has("page") &&
    params.has("space") &&
    !me.workspaces.some((x) => x.id === params.get("space"))
  )
    return requestScreen();
  if (!me.workspaces.length)
    return create(tr("Mon espace"), {
      pages: [
        { id: id(), title: tr("Bienvenue"), icon: "home", html: "<p></p>" },
      ],
    });
  await load(
    (params.has("page") &&
      me.workspaces.find((x) => x.id === params.get("space"))?.id) ||
      me.workspaces.find((x) => x.id === localStorage.lastAtlas)?.id ||
      me.workspaces[0].id,
    false,
  );
}
async function create(name, data) {
  if (!(await flush())) return;
  let r = await api("create", { name, icon: "layers", data });
  await load(r.id);
}
async function load(key, refresh = true) {
  if (sealedPending()) return;
  if (!(await flush())) return;
  if (refresh) me = await api("me");
  if (w?.id !== key) window.AtlasClipboard?.clear();
  w = await api("load", { id: key });
  window.AtlasDecoration?.setPhotos?.(
    !shared && w.role === "owner"
      ? (payload) => api("photos", { ...payload, id: w.id })
      : null,
  );
  validate(w.data);
  adoptData();
  ro = !canCreate();
  localStorage.lastAtlas = w.id;
  collapsed = new Set(
    pages.length > 15 ? pages.filter((y) => y.parent).map((y) => y.id) : [],
  );
  const requested = params.get("page");
  const direct = requested && find(requested) && !find(requested).deleted;
  if (requested && !direct && params.get("space") === w.id)
    return requestScreen();
  openPage(direct ? requested : localStorage["page" + w.id]);
  if (direct && params.has("row"))
    window.openDBRow?.(params.get("row"), { full: params.get("full") === "1" });
  params.delete("page");
  params.delete("row");
  params.delete("view");
}
function validate(data) {
  let map = new Map(data.pages.map((x) => [x.id, x]));
  if (map.size !== data.pages.length) throw Error(tr("Identifiants en double"));
  for (let x of data.pages) {
    let visited = new Set();
    while (x.parent) {
      if (!map.has(x.parent) || visited.has(x.id))
        throw Error(tr("Arborescence incorrecte"));
      visited.add(x.id);
      x = map.get(x.parent);
    }
  }
}
function find(k) {
  return pages.find((x) => x.id === k);
}
let activeCalmRow = null;
function pageURL(page, row, full = false) {
  const values = new URLSearchParams({ page: page.id, space: w.id });
  if (row) values.set("row", row);
  if (full) values.set("full", "1");
  return location.origin + location.pathname + "#" + values;
}
async function openInlineComment(page, row, anchor) {
  if (!anchor || !canComment(page) || shared || !(await flush()) || p !== page)
    return;
  if (row) {
    row = page.db?.rows.find((x) => x.id === row.id && !x.deleted);
    if (!row) return;
  }
  return window.AtlasDiscussion.open(row, row?.comments, undefined, {
    ...anchor,
    quote: String(anchor.quote ?? "").slice(0, 240),
  });
}
function canSeeHistory(page) {
  return page?.atlasSealed !== 1 && canAdmin() && canEdit(page);
}
async function openVersions(page, row) {
  if (!canSeeHistory(page) || !(await flush()) || p !== page) return;
  hideAppMenus(0, true);
  modal.close();
  const workspace = w;
  const full = new URLSearchParams(location.hash.slice(1)).get("full") === "1";
  const ids = { id: w.id, pageId: page.id, ...(row ? { rowId: row.id } : {}) };
  let preview;
  window.AtlasHistory.open({
    title: (row || page).title,
    locale: i18n.locale,
    tr,
    canRestore: true,
    load: async (version) => {
      const data = await api("history", { ...ids, version });
      if (version != null)
        preview = {
          version,
          ifVersion: data.version,
          accessVersion: data.accessVersion,
        };
      return data;
    },
    restore: async (version) => {
      if (
        w !== workspace ||
        p !== page ||
        dirty ||
        saving ||
        preview?.version !== version ||
        !canSeeHistory(page)
      )
        return false;
      try {
        await api("historyRestore", { ...ids, ...preview });
      } catch (e) {
        if (e.status === 409) return false;
        throw e;
      }
      try {
        await refreshAccess();
        if (row && p?.id === page.id) window.openDBRow?.(row.id, { full });
      } catch {
        location.reload();
      }
      return true;
    },
  });
}
// Keep the index local to one render. A row can move or disappear on the
// next save, refresh or permission change. Never index a database until a
// child references it, then scan its rows just once.
function sourceRowCheck() {
  const sources = new Map();
  return (child, parent) => {
    if (!child.sourceRow || !parent?.db?.rows) return false;
    if (!sources.has(parent))
      sources.set(parent, new Set(parent.db.rows.map((row) => row.id)));
    return sources.get(parent).has(child.sourceRow);
  };
}
// Keep unlocked data out of workspace snapshots, history and page tools.
let sealedCleanup;
function clearSealedView() {
  sealedCleanup?.();
  sealedCleanup = null;
}
function sealedPending() {
  if (!sealedCleanup?.dirty()) return false;
  toast(tr("Enregistrez ou abandonnez les modifications de la page chiffrée avant de continuer."));
  return true;
}
function showSealedView(main, versionBadge) {
  const workspace = w, page = p;
  const ids = { id: w.id, pageId: page.id };
  main.removeAttribute("data-paper");
  main.removeAttribute("data-titlecolor");
  document.title = page.title + " · Atlas";
  main.innerHTML = `<header>${mini("menu","panel",tr("Menu"))}
    <span id="crumb-icon">${ico("lock")}</span><span id="crumb">${esc(page.title)}</span>
    <div class="spacer"></div><small id="state" role="status"></small>${versionBadge}
    ${btn("share","share",tr("Accès"),"","outline")}${mini("more","more",tr("Options de la page"))}
    </header><section id="body" class="sealed-page"></section>`;
  const host = main.querySelector(".sealed-page");
  const current = () => !sessionEnded && host.isConnected && w === workspace && p === page;
  sealedCleanup = window.AtlasSealedPage.mount(host, {
    wid: ids.id, pageId: ids.pageId, editable: canEdit(page), tr, esc, current,
    read: () => api("sealedRead", ids),
    write: record => {
      if (!current() || !canEdit(page)) throw Error(tr("Lecture seule"));
      return api("sealedWrite", { ...ids, ...record });
    },
  });
  detachReaders = attachReaders(main.querySelector("header"), page);
}
function openPage(k) {
  if (sealedPending()) return;
  clearSealedView();
  activeCalmRow = null;
  hideAppMenus();
  modalMenus = null;
  window.AtlasDecoration?.close();
  window.AtlasPicker?.close();
  $("#body")?._editorCleanup?.();
  $("#body")?._dbCleanup?.();
  titleObserver?.disconnect();
  if (matchMedia("(max-width:780px)").matches) root.classList.remove("toggle");
  modal.close();
  p =
    pages.find((x) => x.id === k && !x.deleted) ||
    pages.find((x) => !x.deleted);
  ro = !canEdit();
  if (p) {
    localStorage["page" + w.id] = p.id;
    rememberPage(p);
    if (!shared)
      history.replaceState(
        null,
        "",
        "#page=" +
          encodeURIComponent(p.id) +
          "&space=" +
          encodeURIComponent(w.id),
      );
    let a = p;
    while (a.parent && find(a.parent)) {
      collapsed.delete(a.parent);
      a = find(a.parent);
    }
  }
  const previous = root.querySelector(":scope > aside");
  const editor = root.querySelector(":scope > main");
  // Keep the tree mounted on page switches, never the previous editor.
  if (!editor || previous?._libraryState !== navigationState())
    root.innerHTML =
      '<aside></aside><div class="shade" data-a="menu"></div><main></main>';
  nav();
  if (editor?.isConnected) editor.replaceWith(document.createElement("main"));
  content();
}
// Device-only navigation preferences. Rebuild every list from the server's
// current projection, never from cached titles, roles or other workspaces.
let libraryState;
function navigationState() {
  const key = "atlas.nav.v1." + JSON.stringify([me.user.id || "local", w.id]);
  if (libraryState?.key === key) return libraryState;
  let stored;
  try {
    stored = JSON.parse(localStorage.getItem(key));
  } catch {}
  const state = {
    key,
    recent: Array.isArray(stored?.recent)
      ? stored.recent.filter((x) => typeof x === "string").slice(0, 40)
      : [],
    expanded: new Set(),
    limits: new Map(),
    folded: new Set(
      Array.isArray(stored?.folded)
        ? stored.folded.filter((x) => typeof x === "string")
        : [],
    ),
    seen: Number(stored?.seen) || 0,
    latest: 0,
    unread: 0,
    checked: 0,
    inFlight: false,
    save() {
      try {
        localStorage.setItem(
          key,
          JSON.stringify({
            recent: this.recent,
            folded: [...this.folded],
            seen: this.seen,
          }),
        );
      } catch {}
    },
  };
  return (libraryState = state);
}
function rememberPage(page) {
  if (!page || shared) return;
  const state = navigationState();
  if (state.recent[0] === page.id) return;
  state.recent = [page.id, ...state.recent.filter((x) => x !== page.id)].slice(
    0,
    40,
  );
  state.save();
}
function libraryIndex() {
  const live = pages.filter((x) => !x.deleted),
    byId = new Map(live.map((x) => [x.id, x]));
  const children = new Map(),
    hasSourceRow = sourceRowCheck();
  for (const x of live) {
    if (hasSourceRow(x, byId.get(x.parent))) continue;
    const k = x.parent || "";
    if (!children.has(k)) children.set(k, []);
    children.get(k).push(x);
  }
  const roots = children.get("") || [],
    home =
      roots.find((x) => x.id === "home") ||
      roots.find((x) => x.icon === "home") ||
      roots[0] ||
      live[0];
  const teams = new Set(Object.values(w.teamPages || {}).flat());
  const restricted = new Set(w.restrictedRoots || []);
  const privateIds = new Set(w.privatePageIds || []);
  const detached = new Set(w.detached || []);
  const sharedIds = new Set([...(w.sharedPageIds || []), ...detached]);
  // The guest projection is already scoped to pages shared with them.
  if (w.role === "guest") for (const x of roots) sharedIds.add(x.id);
  const recent = navigationState()
    .recent.map((id) => byId.get(id))
    .filter(Boolean);
  return {
    byId,
    children,
    home,
    all: live,
    recent,
    fav: live.filter((x) => x.fav),
    shared: live.filter((x) => sharedIds.has(x.id)),
    private: live.filter((x) => privateIds.has(x.id)),
    restricted: roots.filter(
      (x) =>
        restricted.has(x.id) &&
        !privateIds.has(x.id) &&
        !sharedIds.has(x.id) &&
        !teams.has(x.id),
    ),
    workspace: roots.filter(
      (x) =>
        !teams.has(x.id) &&
        !privateIds.has(x.id) &&
        !restricted.has(x.id) &&
        w.role !== "guest" &&
        !detached.has(x.id),
    ),
    databases: live.filter((x) => x.db),
  };
}
function libraryLabels() {
  return {
    all: tr("Toutes les pages"),
    fav: tr("Favoris"),
    recent: tr("Récents"),
    shared: tr("Partagées"),
    private: tr("Privées"),
    databases: tr("Bases de données"),
  };
}
function openLibrary(initial = "all") {
  const labels = libraryLabels(),
    scope = w;
  let kind = Object.hasOwn(labels, initial) ? initial : "all",
    limit = 60;
  const tabs = Object.keys(labels).filter(
    (k) => !(w.role === "guest" && k === "private"),
  );
  box(
    tr("Bibliothèque"),
    '<div class="al-browser"><input type="search" autocomplete="off" aria-label="' +
      esc(tr("Filtrer par titre…")) +
      '" placeholder="' +
      esc(tr("Filtrer par titre…")) +
      '">' +
      '<div class="al-tabs" role="group" aria-label="' +
      esc(tr("Catégories de la bibliothèque")) +
      '">' +
      tabs
        .map(
          (k) =>
            '<button type="button" data-library-filter="' +
            k +
            '">' +
            esc(labels[k]) +
            "</button>",
        )
        .join("") +
      '</div><div class="al-browser-list"></div>' +
      (canCreate()
        ? btn("new", "plus", tr("Ajouter un élément"), "", "al-create")
        : "") +
      "</div>",
  );
  const root = modal.querySelector(".al-browser"),
    query = root.querySelector("input"),
    list = root.querySelector(".al-browser-list");
  const fold = (s) =>
    String(s || "")
      .normalize("NFD")
      .replace(/\p{M}/gu, "")
      .toLowerCase();
  function draw() {
    if (w !== scope || !root.isConnected) return;
    for (const b of root.querySelectorAll("[data-library-filter]"))
      b.setAttribute("aria-pressed", String(b.dataset.libraryFilter === kind));
    const data = libraryIndex(),
      term = fold(query.value.trim());
    const matches = data[kind].filter(
      (x) => !term || fold(x.title || tr("Sans titre")).includes(term),
    );
    list.innerHTML =
      (kind === "private"
        ? "<small>" +
          esc(tr("Les administrateurs de l’espace conservent l’accès.")) +
          "</small>"
        : "") +
      (matches
        .slice(0, limit)
        .map((page) => {
          const parent = data.byId.get(page.parent);
          return (
            '<button type="button" class="act al-page" data-a="go" data-v="' +
            esc(page.id) +
            '">' +
            ico(pageIcon(page), 18) +
            "<span>" +
            esc(page.title || tr("Sans titre")) +
            (parent
              ? "<small>" + esc(parent.title || tr("Sans titre")) + "</small>"
              : "") +
            "</span>" +
            (page.fav ? ico("star", 15) : "") +
            "</button>"
          );
        })
        .join("") || "<p>" + esc(tr("Aucun résultat")) + "</p>") +
      (matches.length > limit
        ? '<button class="act al-more" type="button">' +
          esc(tr("Afficher plus")) +
          "</button>"
        : "");
  }
  query.oninput = () => {
    limit = 60;
    draw();
    list.scrollTop = 0;
  };
  query.onkeydown = (e) => {
    if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
      e.preventDefault();
      list.querySelector(".al-page")?.click();
    }
  };
  root.onclick = (e) => {
    const tab = e.target.closest("[data-library-filter]");
    if (tab) {
      kind = tab.dataset.libraryFilter;
      limit = 60;
      draw();
      list.scrollTop = 0;
    } else if (e.target.closest(".al-more")) {
      limit += 60;
      draw();
    }
  };
  draw();
  const active = root.querySelector('[aria-pressed="true"]');
  if (active) active.scrollIntoView?.({ block: "nearest", inline: "nearest" });
  if (!matchMedia("(pointer:coarse)").matches) query.focus();
}
function updateNotificationBadge() {
  const control = $('aside [data-a="inbox"]');
  if (!control || shared) return;
  const n = navigationState().unread;
  const badge = control.querySelector(".al-count");
  badge.hidden = !n;
  badge.textContent = n > 99 ? "99+" : String(n);
  control.title = tr("Notifications") + (n ? " · " + n : "");
  control.setAttribute("aria-label", control.title);
}
function refreshNotificationBadge() {
  if (shared) return;
  const state = navigationState();
  updateNotificationBadge();
  if (state.inFlight || Date.now() - state.checked < 60000) return;
  const scope = w;
  state.inFlight = true;
  api("inbox", { id: scope.id, badge: true })
    .then(({ items = [] }) => {
      if (scope !== w || libraryState !== state) return;
      const times = items.map(
        (x) => Number(x.updated) || Date.parse(x.updated) || 0,
      );
      state.latest = Math.max(0, ...times);
      state.unread = times.filter((t) => t > state.seen).length;
      updateNotificationBadge();
    })
    .catch(() => {})
    .finally(() => {
      state.checked = Date.now();
      state.inFlight = false;
    });
}
const navigationChunk = 60;
function nav() {
  $("#query")?._atlasCurrent?.();
  const aside = $("aside");
  if (!aside || shared) return;
  const state = navigationState(),
    data = libraryIndex(),
    labels = libraryLabels();
  const scroll = aside.querySelector(".tree")?.scrollTop || 0;
  const active = !!p && data.home === p;
  // Limit long sibling lists, preserving the selected path even when a
  // nested page is opened from search or a deep link beyond the first batch.
  const path = new Set();
  for (let x = p; x && !path.has(x); x = data.byId.get(x.parent)) path.add(x);
  function branch(items, depth, key) {
    const limit = state.limits.get(key) || navigationChunk;
    const visible = items.slice(0, limit);
    let more = "";
    if (items.length > limit) {
      const current = items.find((x, i) => i >= limit && path.has(x));
      const hidden = items.length - limit - (current ? 1 : 0);
      if (hidden)
        more = btn(
          "library-more",
          "more",
          tr("Afficher plus") + " (" + hidden + ")",
          key,
          "al-more",
        );
      if (current) more += row(current, depth);
    }
    return visible.map((x) => row(x, depth)).join("") + more;
  }
  const row = (x, d = 0, shortcut = false) => {
    const sub = data.children.get(x.id) || [],
      folded = collapsed.has(x.id);
    const fold =
      !shortcut && sub.length
        ? mini(
            "fold",
            folded ? "right" : "down",
            tr(folded ? "Déplier" : "Réduire"),
            x.id,
          ).replace("<button", '<button aria-expanded="' + !folded + '"')
        : "";
    return (
      '<div data-node="' +
      esc(x.id) +
      '" data-titlecolor="' +
      swatch(x.titleColor) +
      '" class="navrow" style="padding-left:' +
      Math.min(96, d * 13) +
      'px">' +
      fold +
      btn("go", pageIcon(x), x.title || tr("Sans titre"), x.id) +
      (x.atlasSealed !== 1 && canEdit(x)
        ? mini("child", "plus", tr("Ajouter une sous-page"), x.id)
        : "") +
      "</div>" +
      (!shortcut && !folded && sub.length
        ? branch(sub, d + 1, "children:" + x.id)
        : "")
    );
  };
  const group = (
    key,
    label,
    contents,
    actions = "",
    hint = "",
    filled = true,
  ) => {
    const open = !state.folded.has(key) && (filled || state.expanded.has(key));
    return (
      '<section class="al-group" data-section="' +
      key +
      '"><div class="al-heading">' +
      '<button class="act" type="button" data-a="library-fold" data-v="' +
      key +
      '" aria-controls="al-' +
      key +
      '" aria-expanded="' +
      open +
      '" title="' +
      esc(hint || label) +
      '"><span>' +
      esc(label) +
      "</span>" +
      ico("right", 14) +
      "</button>" +
      actions +
      '</div><div id="al-' +
      key +
      '" ' +
      (open ? "" : "hidden") +
      ">" +
      contents +
      "</div></section>"
    );
  };
  const section = (key, empty, actions = "", hint = "") => {
    const items = data[key];
    const shortcuts = key === "fav" || key === "recent";
    const max = shortcuts ? 5 : 12;
    const contents =
      items
        .slice(0, max)
        .map((x) => row(x, 0, shortcuts))
        .join("") +
      (items.length > max
        ? btn("library", "more", tr("Voir tout"), key, "al-more")
        : "");

    return group(
      key,
      labels[key],
      contents || '<small class="al-empty">' + esc(empty) + "</small>",
      actions,
      hint,
      items.length > 0,
    );
  };
  const teams = w.teams || [],
    teamTree = teams
      .map((t) => {
        const roots = (w.teamPages?.[t.id] || [])
          .map((id) => data.byId.get(id))
          .filter(Boolean);
        const member = t.members?.find((x) => x.userId === me.user.id);
        if (!roots.length && !member && !canAdmin()) return "";
        const key = "team:" + t.id,
          open = !collapsed.has(key);
        return (
          '<div class="team-line">' +
          (roots.length
            ? mini(
                "fold",
                open ? "down" : "right",
                tr(open ? "Réduire" : "Déplier"),
                key,
              )
            : "") +
          btn("team-hub", t.icon, t.name, t.id, "team-name") +
          (canCreate() && (canAdmin() || member?.role === "manager")
            ? mini("restricted", "plus", tr("Créer dans cette équipe"), t.id)
            : "") +
          mini("teams", "more", tr("Gérer l’équipe"), t.id) +
          "</div>" +
          (open ? branch(roots, 1, key) : "")
        );
      })
      .join("");
  const home = btn("library-home", "li:house", tr("Accueil"), "", "al-home");
  const newLabel = tr("Nouvelle page");
  const accountName = me.user.name || me.user.email || tr("Mon compte");
  const pen =
    '<svg width="20" height="20" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4H5a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2h13a2 2 0 0 0 2-2v-7"/><path d="m10 14 1-4 8-8 3 3-8 8-4 1Z"/></svg>';
  const recent = section(
    "recent",
    tr("Aucune page récente"),
    data.recent.length
      ? mini(
          "library-clear",
          "close",
          tr("Effacer les pages récentes sur cet appareil"),
        )
      : "",
  );
  // Always derive fresh markup, including page permissions and the visible
  // path. Reuse mounted nodes only when that projection is identical.
  const layout =
    '<div class="line brand"><button class="act" data-a="spaces"' + menuAttrs("spaces") + '><i class="mark">' +
    ico(workspaceIcon(w), 19) +
    "</i><b>" +
    esc(w.name) +
    "</b>" +
    ico("down", 14) +
    "</button>" +
    ('<button type="button" class="act small al-inbox" data-a="inbox" aria-label="' +
      esc(tr("Notifications")) +
      '">' +
      ico("inbox", 20) +
      '<b class="al-count" hidden></b></button>') +
    (canCreate()
      ? '<button type="button" data-a="make" class="act small" aria-label="' +
        esc(newLabel) +
        '" title="' +
        esc(newLabel) +
        '">' +
        pen +
        "</button>"
      : "") +
    "</div>" +
    '<button class="act lookup" data-a="search">' +
    ico("search", 16) +
    "<span>" +
    esc(tr("Rechercher ou demander")) +
    "</span><kbd>" +
    (/Mac|iPhone|iPad/.test(navigator.platform) ? "⌘ K" : "Ctrl K") +
    "</kbd></button>" +
    '<div class="tree"><div class="al-main">' +
    home +
    (canCreate() ? btn("new", "plus", newLabel, "", "nest") : "") +
    (p && p.atlasSealed !== 1 ? btn("calm", "li:message-circle", tr("Nouvelle conversation")) : "") +
    btn("tasks", "li:circle-check", tr("Mes tâches")) +
    btn("vault", "lock", vaultLabel()) +
    "</div>" +
    section("fav", tr("Aucun favori")) +
    '<section data-section="recent"></section>' +
    section("shared", tr("Aucune page partagée")) +
    (w.role !== "guest"
      ? section(
          "private",
          tr("Aucune page privée"),
          canCreate()
            ? mini("restricted", "plus", tr("Créer en accès restreint"))
            : "",
          tr("Les administrateurs de l’espace conservent l’accès."),
        )
      : "") +
    group(
      "library",
      tr("Bibliothèque"),
      btn("library", "li:library", tr("Voir tout"), "all") +
        btn("library", "star", labels.fav, "fav") +
        btn("library", "table", labels.databases, "databases") +
        (canCreate() ? btn("new", "plus", tr("Ajouter un élément")) : ""),
    ) +
    (w.role !== "guest" || teamTree
      ? group(
          "teams",
          tr("Espaces d’équipe"),
          teamTree +
            btn(
              "team-hub",
              "team",
              tr("Tous les espaces d’équipe"),
              "",
              "browse-teams",
            ),
          canAdmin()
            ? mini("create-team", "plus", tr("Nouvel espace d’équipe"))
            : mini("team-hub", "more", tr("Parcourir les équipes")),
        )
      : "") +
    (data.restricted.length
      ? group(
          "restricted",
          tr("Accès restreint"),
          branch(data.restricted, 0, "restricted"),
        )
      : "") +
    (data.workspace.length || canCreate()
      ? group(
          "pages",
          tr("Pages de l’espace"),
          branch(data.workspace, 0, "pages"),
          canCreate() ? mini("new", "plus", tr("Créer")) : "",
        )
      : "") +
    "</div>" +
    '<footer class="al-profile"><button type="button" class="act profile" data-a="account"' + menuAttrs("account") + ' title="' +
    esc(tr("Mon compte")) +
    '" aria-label="' +
    esc(tr("Mon compte") + " · " + accountName) +
    '"><i aria-hidden="true">' +
    esc(Array.from(accountName)[0]) +
    "</i><span>" +
    esc(accountName) +
    "</span>" +
    ico("down", 14) +
    "</button>" +
    mini("menu", "panel", tr("Réduire")) +
    "</footer>";
  aside.setAttribute("aria-label", tr("Navigation de l’espace"));
  if (aside._libraryState !== state || aside._layout !== layout) {
    aside.className = "atlas-side";
    aside._libraryState = state;
    aside._layout = layout;
    aside.innerHTML = layout;
  }
  aside.querySelector('[data-section="recent"]').outerHTML = recent;
  const homeButton = aside.querySelector(".al-home");
  homeButton.classList.toggle("active", active);
  if (active) homeButton.setAttribute("aria-current", "page");
  else homeButton.removeAttribute("aria-current");
  for (const row of aside.querySelectorAll(".navrow"))
    row.classList.toggle("active", !!p && !active && row.dataset.node === p.id);
  if (scroll) aside.querySelector(".tree").scrollTop = scroll;
  refreshNotificationBadge();
  schedulePlacement();
}
let detachReaders;
function attachReaders(host, page, row) {
  if (shared || !w?.id || !host) return;
  return window.AtlasReaders?.attach({
    host,
    pageId: page.id,
    rowId: row?.id,
    api,
    workspace: w,
    user: me.user,
    ico,
  });
}
// These shortcuts live outside the editor. They are never saved, exported
// or sent through the API as part of the user's document.
const tipsKey = "atlas.home.tips.dismissed";
function homeTips(page) {
  if (
    ro ||
    w.role !== "owner" ||
    w.id !== "workspace" ||
    page.id !== "home" ||
    page.db ||
    page.desc ||
    page.atlasBlocks ||
    page.html !== "<p></p>" ||
    pages.length !== 1 ||
    localStorage.getItem(tipsKey)
  )
    return "";
  return `<section class="home-tips" aria-labelledby="tips-title">
    <div class="line"><strong id="tips-title">${esc(tr("Bienvenue dans Atlas"))}</strong>
      ${mini("dismiss-tips", "close", tr("Masquer ces conseils"))}</div>
    <p>${esc(tr("Votre espace est privé. Commencez à écrire ou choisissez une action."))}</p>
    <div class="tips-actions">
      ${btn("meeting", "pen", tr("Compte rendu"), page.id)}
      ${btn("database", "table", tr("Créer une base de données"), page.id)}
      ${btn("notion-import", "li:upload", "Import from Notion")}
      ${btn("agents", "bolt", tr("Connecter un agent"))}
    </div>
  </section>`;
}
function content() {
  clearSealedView();
  detachReaders?.();
  schedulePlacement();
  const version = "v" + esc(communityVersion);
  const versionBadge =
    '<span class="atlas-version" title="Atlas ' +
    version +
    '">' +
    version +
    "</span>";
  ro = !canEdit();
  let m = $("main");
  if (!p) {
    m.innerHTML =
      `<header>${mini("menu", "panel", tr("Menu"))}${esc(w.name)}<div class="spacer"></div>${versionBadge}</header>` +
      (ro ? tr("Espace vide") : btn("new", "plus", tr("Créer une page")));
    return;
  }
  if (p.atlasSealed === 1) return showSealedView(m, versionBadge);
  let parent = find(p.parent);
  const sourceRecord = p.sourceRow
    ? parent?.db?.rows?.find((r) => r.id === p.sourceRow)
    : null;
  const hasSourceRow = sourceRowCheck();
  document.title = (p.title || tr("Sans titre")) + " · Atlas";
  const markup = rich(p);
  const represented = new Set(
    [...markup.matchAll(/href="#page=([^"&]+)/g)].map((m) => m[1]),
  );
  const wide = p.db || p.wide;
  m.dataset.paper = swatch(p.background);
  m.dataset.titlecolor = swatch(p.titleColor);
  m.innerHTML = `<header>${shared ? "Atlas" : mini("menu", "panel", tr("Menu"))}${parent ? btn("go", pageIcon(parent), parent.title || tr("Sans titre"), parent.id, "path") + '<span class="separator">/</span>' : ""}<span id="crumb-icon">${ico(pageIcon(p))}</span><span id="crumb">${esc(p.title || tr("Sans titre"))}</span><div class="spacer"></div><small id="state" role="status">${pageRole() === "content" ? tr("Édition des fiches") : pageRole() === "commenter" ? tr("Commentaires autorisés") : ro ? tr("Lecture seule") : ""}</small>${versionBadge}${shared ? mini("appearance", "settings", tr("Paramètres")) : mini("search", "search", tr("Rechercher")).replace("act small", "act small phone-only") + discussionButton() + btn("share", w.restricted?.includes(p.id) ? "lock" : "share", tr("Accès"), "", "outline") + (ro ? "" : mini("fav", "star", tr("Favori"))) + mini("more", "more", tr("Options de la page"))}</header>
  ${coverMarkup(p)}
  <article class="${p.db ? "wide" : wide ? "free" : ""} ${p.cover ? "covered" : ""}">
   ${sourceRecord ? btn("task", "right", readable(sourceRecord.title) || tr("Fiche parente"), JSON.stringify([parent.id, sourceRecord.id]), "back-to-task") : ""}
   <div class="page-intro"><div class="page-actions">${headerTools(p)}</div>
   <div class="heading"><button class="symbol" ${p.icon ? "" : "hidden"} aria-label="${tr("Modifier l’icône")}" ${ro ? "disabled" : 'data-a="icons"'}>${ico(pageIcon(p), 30)}</button><textarea id="title" rows="1" placeholder="${tr("Sans titre")}" aria-label="${tr("Titre")}" enterkeyhint="next" ${ro ? "readonly" : ""}>${esc(p.title)}</textarea></div>
   <textarea rows="1" id="desc" aria-label="${tr("Ajouter une description…")}" placeholder="${tr("Ajouter une description…")}" ${ro ? "readonly" : ""} ${p.desc ? "" : "hidden"}>${esc(descriptionFor(p))}</textarea></div>
   <div id="body"></div>${homeTips(p)}<div class="children">${pages
     .filter(
       (y) =>
         y.parent === p.id &&
         !y.deleted &&
         !hasSourceRow(y, p) &&
         !represented.has(y.id),
     )
     .map((x) =>
       btn("go", pageIcon(x) || "page", x.title || tr("Sans titre"), x.id),
     )
     .join("")}</div>
  </article>`;
  detachReaders = attachReaders(m.querySelector("header"), p);
  if (saveFailed && dirty && !shared) pendingButton($("#state"));
  sizeTitle();
  resizeDesc();
  window.AtlasDecoration.bindCover(coverOptions(p));
  if (window.ResizeObserver) {
    titleObserver = new ResizeObserver(() => {
      const t = $("#title");
      if (t && t.clientWidth !== Number(t.dataset.w)) {
        t.dataset.w = t.clientWidth;
        sizeTitle();
        resizeDesc();
      }
    });
    titleObserver.observe($("#title"));
  }
  if (p.fav) $("main>header [data-a=fav]")?.classList.add("gold");
  let page = p;
  if (
    !shared &&
    p.source &&
    /^https:\/\/app\.notion\.com\/p\/[a-f0-9]{32}$/.test(p.source)
  )
    $(".children").insertAdjacentHTML(
      "beforeend",
      '<a class="source" rel="noreferrer" target="_blank" href="' +
        p.source +
        `">${tr("Ouvrir la source Notion")}</a>`,
    );
  if (!ro) {
    $("#title").oninput = (e) => {
      page.title = e.target.value.replace(/[\r\n]+/g, " ");
      if (page.title !== e.target.value) e.target.value = page.title;
      document.title = (page.title || tr("Sans titre")) + " · Atlas";
      sizeTitle();
      $("#crumb").textContent = page.title;
      // Inline title updates change mounted labels outside of nav().
      const sidebar = $("aside");
      if (sidebar) sidebar._layout = null;
      for (const row of document.querySelectorAll("aside [data-node]")) {
        if (row.dataset.node !== page.id) continue;
        const link = row.querySelector("[data-a=go]");
        const label = link?.querySelector("span");
        if (label) label.textContent = link.title = page.title || tr("Sans titre");
      }
      save();
    };
    $("#title").onkeydown = (e) => {
      if (e.key === "Enter" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        const next = $("#body [contenteditable=true],#desc:not([hidden])");
        if (next) next.focus();
        else e.target.blur();
      }
    };
    const description = $("#desc");
    description.oninput = () => {
      page.desc = description.value;
      resizeDesc();
      save();
    };
    description.onblur = () => {
      if (!description.value) description.hidden = true;
      const add = $('.page-actions [data-a="add-description"]');
      if (description.value) add?.remove();
      else if (!add) refreshHeaderTools();
    };
    description.onkeydown = (e) => {
      if (
        e.key === "Escape" ||
        (e.key === "Enter" && !e.shiftKey && !e.isComposing)
      ) {
        e.preventDefault();
        description.blur();
        if (e.key === "Enter") $("#body [contenteditable=true]")?.focus();
      }
    };
  }
  if (p.db)
    renderDB(
      $("#body"),
      canChangeRecords(page) ? p.db : structuredClone(p.db),
      {
        readonly: !canChangeRecords(page),
        owner: !shared && w.role === "owner",
        viewId: params.get("page") === page.id ? params.get("view") : null,
        attachReaders: shared
          ? null
          : (host, row) => attachReaders(host, page, row),
        openSource: shared
          ? null
          : async (pageId) => {
              if (
                pages.some((x) => x.id === pageId && x.db && !x.deleted) &&
                (await flush())
              )
                openPage(pageId);
            },
        autofill:
          !shared && w.role === "owner" && me.gemini && canChangeRecords(page)
            ? async (text, prompt) =>
                (
                  await api("calm", {
                    id: w.id,
                    text,
                    prompt,
                    reviewed: true,
                    language: i18n.lang,
                  })
                ).text
            : null,
        contentOnly: pageRole(page) === "content",
        canComment: canComment(page),
        commentCounts: w.commentCounts,
        comment:
          !shared && canComment(page)
            ? (row, anchor) => openInlineComment(page, row, anchor)
            : null,
        cellComment:
          !shared && canComment(page)
            ? (row, key, label) =>
                openInlineComment(page, row, {
                  kind: "cell",
                  key,
                  quote: label,
                })
            : null,
        versions: canSeeHistory(page) ? (row) => openVersions(page, row) : null,
        discuss: shared
          ? null
          : (row, legacy) => window.AtlasDiscussion.open(row, legacy),
        upload: canChangeRecords(page) ? uploadFor(page) : null,
        members: w.members,
        pageId: page.id,
        pages,
        user: me?.user,
        name: page.title || tr("Base de données"),
        flush: canChangeRecords(page) ? flush : null,
        recordLink: shared ? null : (rid) => pageURL(page, rid),
        onRecord: (record, full) => {
          document.title =
            ((record || page).title || tr("Sans titre")) + " · Atlas";
          if (!shared && page === p)
            history.replaceState(null, "", pageURL(page, record?.id, full));
        },
        calm: shared ? null : (record) => calm(record),
        createChild:
          ro || shared
            ? null
            : (record) => {
                const child = {
                  id: id(),
                  title: "",
                  parent: page.id,
                  sourceRow: record.id,
                  icon: "page",
                  html: "",
                };
                pages.push(child);
                collapsed.delete(page.id);
                p = child;
                changePage();
                $("#title")?.focus();
              },
        imported: !!page.source,
        displayText: page.source ? readable : (s) => s,
        change: save,
      },
    );
  else
    $("#body").pageEditor = renderEditor($("#body"), markup, {
      comment:
        !shared && canComment(page)
          ? (anchor) => openInlineComment(page, null, anchor)
          : null,
      readonly: ro,
      notify: toast,
      upload: ro ? null : uploadFor(page),
      change: (h) => {
        if (!page.atlasBlocks) $(".home-tips")?.remove();
        notionFormatting.delete(page);
        page.html = h;
        page.atlasBlocks = true;
        delete page.sourceText;
        save();
      },
    });
}

function choices(parent = "", anchor = null) {
  const title = tr("Créer");
  const options = btn("make", "page", tr("Page"), parent) +
    btn("database", "board", tr("Base de données"), parent) +
    btn("meeting", "pen", tr("Compte rendu"), parent) +
    (!parent ? btn("make-sealed", "lock", tr("Page chiffrée")) : "") +
    (!parent
      ? "<hr>" + btn("restricted", "lock", tr("Accès restreint"), "", "nest")
      : "");
  if (anchor && !modal.open) return appMenu(title, options, anchor);
  box(title, options);
}
function descendants(x) {
  return [
    x,
    ...pages
      .filter((y) => y.parent === x.id && !y.deleted)
      .flatMap(descendants),
  ];
}
function changePage() {
  save();
  openPage(p?.id);
}
function exportData() {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob(
      [JSON.stringify({ name: w.name, icon: w.icon, data: w.data }, null, 2)],
      { type: "application/json" },
    ),
  );
  a.download = w.name + ".json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
function importData(file) {
  if (!file) return;
  file
    .text()
    .then(JSON.parse)
    .then((x) => {
      if (
        !x.name ||
        !Array.isArray(x.data?.pages) ||
        x.data.pages.some(
          (y) =>
            typeof y.id !== "string" || (y.db && !Array.isArray(y.db.rows)),
        )
      )
        throw Error(tr("Format Atlas requis"));
      validate(x.data);
      return create(x.name, x.data);
    })
    .catch((e) => toast(e.message));
}
function taskCenter() {
  const mine = [me.user.name, me.user.email]
    .filter(Boolean)
    .map((x) => x.toLowerCase());
  const bases = pages.filter(
    (x) =>
      !x.deleted &&
      x.db &&
      (!x.source ||
        /\b(tasks?|tâches?)\b/i.test(x.title) ||
        x.db.properties?.some((f) =>
          /^(?:Assigned to|Assign to|Assignee|Responsable)$/i.test(f.name),
        )),
  );
  const rows = bases
    .flatMap((x) => {
      const col = x.db.properties?.find((f) =>
        /^(?:Assigned to|Assign to|Assignee|Responsable)$/i.test(f.name),
      )?.id;
      return x.db.rows
        .filter((y) => !y.deleted && !y.atlasArchived)
        .map((y) => {
          const who = readable(y.assignee || (col ? y[col] : "") || "");
          return {
            x,
            y,
            who,
            mine: who
              .toLowerCase()
              .split(/[,;]\s*/)
              .some((n) => mine.includes(n.trim())),
            done: AtlasPicker.isDone(x.db, y.status),
          };
        });
    })
    .sort((a, b) => (a.y.due || "9999").localeCompare(b.y.due || "9999"));
  let view = rows.some((r) => r.mine && !r.done) ? "mine" : "active";
  box(
    tr("Tâches"),
    `<div class="task-filter">${[
      ["mine", tr("Pour moi")],
      ["active", tr("Ouvertes")],
      ["done", tr("Terminées")],
    ]
      .map(([k, label]) => `<button data-scope="${k}">${label}</button>`)
      .join("")}</div>
    ${!canCreate() && !bases.some(canChangeRecords) ? "" : btn("pick-task", "plus", tr("Nouvelle tâche"), "", "add-task")}
    <div id="task-items"></div>`,
  );
  function show() {
    for (const b of modal.querySelectorAll("[data-scope]")) {
      b.setAttribute("aria-pressed", b.dataset.scope === view);
      b.onclick = () => {
        view = b.dataset.scope;
        show();
      };
    }
    $("#task-items").innerHTML =
      rows
        .filter((r) =>
          view === "mine"
            ? r.mine && !r.done
            : view === "done"
              ? r.done
              : !r.done,
        )
        .map(
          ({ x, y, who, done }) =>
            `<button class="act task-item" data-a="task" data-v="${esc(JSON.stringify([x.id, y.id]))}">${ico(done ? "tick" : "check")}<span>${esc(readable(y.title) || tr("Sans titre"))}<small>${esc([x.title, who].filter(Boolean).join(" · "))}</small><span class="task-details">${statusTag(x, y)}${y.due ? AtlasPicker.display({ type: "date" }, y.due) : ""}</span></span></button>`,
        )
        .join("") ||
      "<p>" +
        (view === "mine"
          ? tr("Aucune tâche en attente à votre nom.")
          : tr("Aucune tâche dans cette vue.")) +
        "</p>";
  }
  show();
  const add = modal.querySelector("[data-a=pick-task]");
  if (add) {
    add.removeAttribute("data-a");
    add.onclick = () =>
      box(
        tr("Nouvelle tâche"),
        bases
          .filter(canChangeRecords)
          .map((x) =>
            btn("quick-task", pageIcon(x), x.title || tr("Sans titre"), x.id),
          )
          .join("") ||
          btn("database", "board", tr("Créer une base de données")),
      );
  }
}
const vaultLabel = () =>
  ({ fr: "Coffre chiffré", es: "Bóveda cifrada" })[i18n.lang] ||
  "Encrypted vault";
let vaultModule;
async function openVault() {
  if (shared || !me?.user?.id || !(await flush())) return;
  if (!window.AtlasVault) {
    vaultModule ??= new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = "/vault.js";
      script.onload = resolve;
      script.onerror = () => {
        vaultModule = null;
        script.remove();
        reject(Error(vaultLabel()));
      };
      document.head.append(script);
    });
    await vaultModule;
  }
  if (!sessionEnded && !document.hidden)
    return window.AtlasVault.open({
      api,
      uid: me.user.id,
      lang: i18n.lang,
      icon: ico,
    });
}
async function action(a, v, anchor = document.activeElement) {
  if (p?.atlasSealed === 1) {
    if (["duplicate","customize","cover-menu","page-columns","paste-blocks","copy-blocks","discuss","icons","calm"].includes(a)) return;
    if (!["menu","fold","theme","fav","copy-page","close","more","readers","account"].includes(a) && sealedPending()) return;
  }
  switch (a) {
    case "column-excerpts": {
      if (shared || !me.user?.isMember) return;
      const workspace = w;
      return window.AtlasExcerpts.open({
        api, box, modal, esc, tr, wid: workspace.id,
        current: () => !sessionEnded && workspace === w && !document.hidden,
      });
    }
    case "dismiss-tips":
      $(".home-tips")?.remove();
      localStorage.setItem(tipsKey, "1");
      $("#body .ne-content")?.focus();
      return;
    case "vault":
      return openVault();
    case "library-home": {
      if (shared) return;
      const home = libraryIndex().home;
      return home ? openPage(home.id) : openLibrary();
    }
    case "library":
      if (!shared) return openLibrary(v);
      return;
    case "library-fold": {
      if (shared) return;
      const state = navigationState(),
        target = anchor.closest(".al-group")?.querySelector(":scope > div[id]");
      if (!target) return;
      target.hidden = !target.hidden;
      anchor.setAttribute("aria-expanded", String(!target.hidden));
      if (target.hidden) {
        state.folded.add(v);
        state.expanded.delete(v);
      } else {
        state.folded.delete(v);
        state.expanded.add(v);
      }
      state.save();
      return;
    }
    case "library-more": {
      if (shared || !anchor.closest("aside .tree")) return;
      const { limits } = navigationState();
      const container = anchor.parentElement;
      const index = Array.prototype.indexOf.call(container.children, anchor);
      limits.set(v, (limits.get(v) || navigationChunk) + navigationChunk);
      nav();
      document
        .getElementById(container.id)
        ?.children[index]?.querySelector("[data-a=go]")
        ?.focus({ preventScroll: true });
      return;
    }
    case "library-clear": {
      const state = navigationState();
      state.recent = [];
      state.save();
      nav();
      return;
    }
    case "library-ask": {
      if (shared || !p) return;
      const text = $("#query")?.value || "";
      calm();
      const q = $("#question");
      q.value = text;
      q.focus();
      return;
    }
    case "calm":
      calm();
      $("#question")?.focus();
      return;
    case "unsplash-settings":
      return photoSettings();
    case "image-privacy":
      if (!shared) imagePrivacySettings();
      return;
    case "invite-member":
    case "member-mfa":
    case "member-password": {
      const member = a !== "invite-member";
      if (
        shared ||
        (member ? !me.user.isMember : w.role !== "owner") ||
        !(await flush())
      )
        return;
      return window.AtlasMembers.open({
        workspace: w,
        member,
        factor: a === "member-mfa",
        icon: ico,
        esc,
        onSignOut: signedOut,
        onClose: () => modal.close(),
      });
    }
    case "security":
      if (
        shared ||
        (!me.user.isMember && w.role !== "owner") ||
        !(await flush())
      )
        return;
      return window.AtlasSecurity.open({
        onMemberAction: me.user.isMember
          ? (command) =>
              action("member-" + command).catch((e) => toast(e.message))
          : null,
        icon: ico,
        esc,
        onClose: () => modal.close(),
        onSignOut: signedOut,
      });
    case "notion-import":
      if (shared || w.role !== "owner" || !(await flush())) return;
      hideAppMenus(0, true);
      if (modal.open) modal.close();
      return window.AtlasImportWizard.open({
        api,
        onOpen: load,
        onRefresh: () =>
          api("me")
            .then((next) => {
              me.workspaces = next.workspaces;
            })
            .catch((e) => toast(e.message)),
        icon: ico,
        esc,
      });
    case "agents":
      return integrations();
    case "key":
      return makeKey(v);
    case "unkey":
      if (!confirm(tr("Révoquer cet accès à l’espace ?"))) return;
      await api("unkey", { id: w.id, hash: v });
      if (modal.open && anchor.isConnected) return integrations("access");
      return;
    case "prefs":
      return preferences();
    case "ai":
      return askCalm(v);
    case "result":
      return insertResult();
    case "return":
      return returnPanel();
    case "menu-back":
    case "menu-close": {
      const depth = appMenus.findIndex(({ view }) => view.contains(anchor));
      if (depth >= 0) hideAppMenus(a === "menu-back" ? depth : 0, true);
      return;
    }
    case "customize":
      if (!ro) customize(anchor);
      return;
    case "page-columns":
    case "copy-blocks":
    case "paste-blocks": {
      if (ro || !p || p.db) return;
      const editor = $("#body")?.pageEditor;
      let target = anchor;
      if (appMenus.length) {
        const rect = anchor.getBoundingClientRect();
        target = { getBoundingClientRect: () => rect };
      }
      hideAppMenus(0, true);
      if (modal.open) modal.close();
      if (a === "page-columns") return editor?.columns?.(target);
      if (a === "copy-blocks") return editor?.copyPage?.();
      return editor?.pasteBlocks?.();
    }
    case "add-description":
      if (!ro) {
        const el = $("#desc");
        el.hidden = false;
        resizeDesc();
        el.focus();
      }
      return;
    case "cover-menu":
      if (!ro) coverMenu(anchor);
      return;
    case "copy-url": {
      try {
        await navigator.clipboard.writeText(v);
        const b = [...modal.querySelectorAll("[data-a=copy-url]")].find(
          (x) => x.dataset.v === v,
        );
        if (b) {
          const svg = b.querySelector("svg");
          if (svg) {
            const tick = document.createElement("span");
            tick.innerHTML = ico("tick");
            svg.replaceWith(tick);
            setTimeout(() => tick.replaceWith(svg), 1500);
          }
        }
      } catch {
        box(
          tr("Copier"),
          '<textarea id="copyable" readonly>' + esc(v) + "</textarea>",
        );
        $("#copyable").select();
      }
      return;
    }
    case "close":
      modal.close();
      break;
    case "menu":
      root.classList.toggle("toggle");
      schedulePlacement();
      break;
    case "logout":
      if (await flush()) {
        const response = await fetch("/_atlas/logout", {
          method: "POST",
          mode: "same-origin",
          referrerPolicy: "origin",
          redirect: "error",
          headers: window.AtlasDocumentHeaders,
        });
        if (!response.ok && response.status !== 401)
          throw Error(tr("Déconnexion impossible. Réessayez."));
        return signedOut();
      }
      break;
    case "go":
      openPage(v);
      break;
    case "fold":
      collapsed.has(v) ? collapsed.delete(v) : collapsed.add(v);
      nav();
      break;
    case "new":
      choices("", anchor);
      break;
    case "child":
      choices(v, anchor);
      break;
    case "make":
    case "database":
    case "meeting": {
      let x = {
        id: id(),
        title:
          a === "meeting"
            ? tr("Réunion du ") + new Date().toLocaleDateString(i18n.locale)
            : "",
        icon: a === "database" ? "board" : "",
        parent: v,
        html:
          a === "meeting"
            ? `<h2>${tr("Participants")}</h2><p></p><h2>${tr("Décisions")}</h2><p></p><h2>${tr("Prochaines actions")}</h2><p></p>`
            : "",
      };
      if (a === "database") {
        x.db = newDB();
        x.type = "db";
      }
      collapsed.delete(v);
      pages.push(x);
      p = x;
      changePage();
      $("#title").focus();
      break;
    }
    case "fav":
      p.fav = !p.fav;
      hideAppMenus(0, true);
      modal.close();
      nav();
      save();
      $("main>header [data-a=fav]")?.classList.toggle("gold", p.fav);
      break;
    case "icons":
    case "wicons":
      return iconMenu(a === "wicons", anchor);
    case "theme":
      chooseTheme(v);
      (anchor.closest(".app-menu") || modal)
        .querySelectorAll("[data-a=theme]")
        .forEach((x) =>
          x.setAttribute("aria-pressed", String(x.dataset.v === v)),
        );
      break;
    case "language":
      return setLanguage(v);
    case "settings":
      return settings(v);
    case "appearance":
      settings();
      break;
    case "size":
      p.wide = !p.wide;
      hideAppMenus(0, true);
      modal.close();
      $("main>article").classList.toggle("free", p.wide);
      save();
      break;
    case "copy-page": {
      const url = pageURL(p);
      try {
        await navigator.clipboard.writeText(url);
        if (anchor.isConnected) hideAppMenus(0, true);
        modal.close();
        toast(tr("Lien copié · Accès réservé aux membres"));
      } catch {
        box(
          tr("Copier le lien"),
          `<input id="link" readonly value="${esc(url)}">`,
        );
        $("#link").select();
      }
      return;
    }
    case "more":
      if (p.atlasSealed === 1) {
        appMenu(tr("Options de la page"),
          btn("copy-page","copy",tr("Copier le lien interne")) +
          btn("share","share",tr("Accès"),"","nest") +
          btn("readers","eye",tr("Historique des consultations"),"","nest") +
          (ro ? "" : btn("fav","star",p.fav ? tr("Retirer des favoris") : tr("Ajouter aux favoris")) +
            "<hr>" + btn("delete","trash",tr("Mettre à la corbeille"))), anchor);
        return;
      }
      appMenu(
        tr("Options de la page"),
        btn("copy-page", "copy", tr("Copier le lien interne")) +
          (!shared && (dirty || saving)
            ? btn("pending", "lock", tr("Modifications en attente"), "", "nest")
            : "") +
          btn("share", "share", tr("Accès"), "", "nest") +
          (shared
            ? ""
            : btn(
                "readers",
                "eye",
                tr("Historique des consultations"),
                "",
                "nest",
              )) +
          (canSeeHistory(p)
            ? btn(
                "versions",
                "clock",
                tr("Historique des versions"),
                "",
                "nest",
              )
            : "") +
          (ro
            ? ""
            : btn(
                "fav",
                "star",
                p.fav ? tr("Retirer des favoris") : tr("Ajouter aux favoris"),
              )) +
          btn("calm", "bolt", tr("Demander à Calm"), "", "nest") +
          (ro
            ? ""
            : "<hr>" +
              (!p.db
                ? btn(
                    "page-columns",
                    "li:columns-3",
                    tr("Insérer des colonnes"),
                    "",
                    "nest",
                  ) +
                  btn("copy-blocks", "copy", tr("Copier le contenu")) +
                  btn(
                    "paste-blocks",
                    "li:clipboard-list",
                    tr("Coller les blocs"),
                  )
                : "") +
              btn("customize", "palette", tr("Style de la page"), "", "nest") +
              btn("child", "plus", tr("Ajouter une sous-page"), p.id, "nest") +
              (canContain(p.parent)
                ? btn("duplicate", "layers", tr("Dupliquer"))
                : "") +
              (canManage() &&
              !w.detached?.includes(p.id) &&
              canContain(p.parent)
                ? btn("move", "folder", tr("Déplacer"), "", "nest")
                : "") +
              btn("cover-menu", "page", tr("Couverture"), "", "nest")) +
          "<hr>" +
          agentSettings() +
          settingsMenuItem("more") +
          (ro
            ? ""
            : "<hr>" + btn("delete", "trash", tr("Mettre à la corbeille"))),
        anchor,
      );
      break;
    case "duplicate": {
      const copyAsChild =
        w.restricted?.includes(p.id) || w.detached?.includes(p.id);
      const parentPage = p;
      p = {
        ...structuredClone(p),
        id: id(),
        title: p.title + tr(" (copie)"),
        fav: false,
      };
      delete p.comments;
      if (copyAsChild) {
        p.parent = parentPage.id;
        delete p.sourceRow;
      }
      if (p.db)
        for (const r of p.db.rows) {
          r.id = id();
          delete r.comments;
        }
      pages.push(p);
      changePage();
      break;
    }
    case "move": {
      let skip = descendants(p);
      const options =
        (canCreate() ? btn("parent", "home", w.name) : "") +
        pages
          .filter((x) => !x.deleted && x.atlasSealed !== 1 && canEdit(x) && !skip.includes(x))
          .map((x) => btn("parent", pageIcon(x), x.title, x.id))
          .join("");
      return appMenu(tr("Déplacer vers"), options, anchor);
    }
    case "parent":
      if (v !== p.parent) delete p.sourceRow;
      p.parent = v;
      collapsed.delete(v);
      changePage();
      break;
    case "delete":
      descendants(p).forEach((y) => (y.deleted = p.id));
      changePage();
      break;
    case "trash":
      box(
        tr("Corbeille"),
        pages
          .filter((x) => x.deleted === x.id)
          .map((x) =>
            btn("restore", "clock", tr("Restaurer · ") + x.title, x.id),
          )
          .join("") || `<p>${tr("La corbeille est vide.")}</p>`,
      );
      break;
    case "restore":
      if (!canEdit(find(v))) return toast(tr("Lecture seule"));
      pages.filter((x) => x.deleted === v).forEach((x) => delete x.deleted);
      p = find(v);
      if (find(p.parent)?.deleted) p.parent = "";
      changePage();
      break;
    case "search":
      return catalogSearch();
    case "tasks":
      return taskCenter();
    case "quick-task":
      if (!canChangeRecords(find(v))) return;
      openPage(v);
      $("#body")?.newTask?.(me.user.name || me.user.email);
      break;
    case "task": {
      let [k, t] = JSON.parse(v);
      openPage(k);
      window.openDBRow?.(t);
      break;
    }
    case "account":
      return accountMenu(anchor);
    case "spaces": {
      const view = appMenu(
        tr("Espaces de travail"),
        me.workspaces
          .map((x) =>
            btn(
              "load",
              workspaceIcon(x),
              x.id === w.id ? w.name : x.name,
              x.id,
            ),
          )
          .join("") +
          "<hr>" +
          workspaceTools("spaces") +
          "<hr>" +
          btn("prefs", "bolt", tr("Réglages de Calm")) +
          (w.role === "owner"
            ? btn("agents", "layers", tr("Agents et applications"))
            : "") +
          (me.user.isMember
            ? ""
            : btn("space", "plus", tr("Créer un espace"))) +
          (!canAdmin()
            ? ""
            : btn("rename", "pen", tr("Renommer cet espace")) +
              btn("wicons", "layers", tr("Changer l’icône"))) +
          btn("export", "download", tr("Exporter cet espace")) +
          (me.user.isMember
            ? ""
            : `<label class="act" role="button" tabindex="0">${tr("Importer un espace JSON")}<input type="file" id="import" accept=".json" hidden></label>`) +
          logoutButton(),
        anchor,
      );
      const input = view?.querySelector("#import");
      if (input) input.onchange = (e) => importData(e.target.files[0]);
      break;
    }
    case "load":
      await load(v);
      break;
    case "space":
    case "rename":
      box(
        tr("Nom de l’espace"),
        `<form id="space"><input required maxlength="120" value="${a === "rename" ? esc(w.name) : ""}"><button class="act blue">${tr("Enregistrer")}</button></form>`,
      );
      $("#space").onsubmit = (e) => {
        e.preventDefault();
        let n = e.target.elements[0].value.trim();
        if (!n) return;
        if (a === "rename") {
          w.name = n;
          changePage();
        } else create(n, { pages: [] });
      };
      $("#space input").focus();
      break;
    case "members":
      return window.AtlasSharing.members();
    case "team-hub":
      if (shared) return;
      return window.AtlasTeamspaces.open(
        {
          w,
          me,
          pages,
          box,
          btn,
          mini,
          ico,
          esc,
          tr,
          canAdmin,
          openPage,
          action,
          pageIcon,
          refresh: () => ({ w, me, pages }),
        },
        v,
      );
    case "create-team":
      if (canAdmin()) return window.AtlasSharing.newTeam();
      break;
    case "teams":
      return window.AtlasSharing.teams(v);
    case "share": {
      if (!(await flush()) || !anchor.isConnected) return;
      requestedPopupAnchor = anchor;
      try {
        return window.AtlasSharing.share();
      } finally {
        requestedPopupAnchor = null;
      }
    }
    case "readers":
      hideAppMenus(0, true);
      modal.close();
      $("main > header .ar-seen")?.click();
      break;
    case "versions":
      return openVersions(p);
    case "access-history":
      return accessHistory();
    case "restricted":
      return restrictedChoices(v, modal.open ? box : (title, html) => appMenu(title, html, anchor));
    case "make-sealed": {
      if (!canCreate() || !(await flush())) return;
      const created = await accessChange("newSealed", { version: w.version });
      openPage(created.pageId);
      return;
    }
    case "make-restricted":
    case "database-restricted": {
      if (!(await flush())) return;
      const r = await accessChange("newRestricted", {
        version: w.version,
        teamId: v || undefined,
        database: a === "database-restricted",
      });
      openPage(r.pageId);
      $("#title")?.focus();
      return;
    }
    case "discuss":
      if (await flush()) return window.AtlasDiscussion.open();
      break;
    case "inbox": {
      if (shared) return;
      const scope = w,
        state = navigationState();
      await inboxPanel();
      if (scope !== w || !modal.open) return;
      state.seen = Math.max(state.latest, state.seen, Date.now());
      state.unread = 0;
      state.save();
      updateNotificationBadge();
      return;
    }
    case "open-thread": {
      const [pid, rid, note] = JSON.parse(v);
      if (!find(pid) || !(await flush())) return;
      openPage(pid);
      const record = rid ? p.db?.rows.find((x) => x.id === rid) : null;
      if (rid && !record) return;
      if (record) window.openDBRow?.(rid);
      return window.AtlasDiscussion.open(record, record?.comments, note);
    }
    case "copy":
      $("#link").select();
      try {
        await navigator.clipboard.writeText($("#link").value);
      } catch {
        document.execCommand("copy");
      }
      modal.close();
      toast(tr("Lien copié"));
      break;
    case "pending":
      if (!shared && !sessionEnded && w) {
        const target = w;
        window.AtlasDrafts.open({
          pages, baseline, box, modal, esc,
          retry: () => target === w && !sessionEnded && flush(),
        });
      }
      break;
    case "export":
      hideAppMenus(0, true);
      exportData();
      break;
    case "reload":
      dirty = false;
      location.reload();
      break;
  }
}
document.addEventListener("click", (e) => {
  let a = e.target.closest('a[href^="#page="]');
  if (a) {
    e.preventDefault();
    const destination = new URLSearchParams(a.getAttribute("href").slice(1)),
      k = destination.get("page");
    if (!shared && find(k) && !find(k).deleted) {
      openPage(k);
      if (destination.has("row")) window.openDBRow?.(destination.get("row"));
    } else toast(tr("Page non disponible dans cet espace."));
    return;
  }
  const b = e.target.closest("[data-a]");
  if (b) {
    if (b.closest(".app-menu")) focusWithoutScroll(b);
    action(b.dataset.a, b.dataset.v || "", b).catch((e) => toast(e.message));
  }
  if (e.target === modal) {
    const r = modal.getBoundingClientRect();
    if (
      e.clientX < r.left ||
      e.clientX > r.right ||
      e.clientY < r.top ||
      e.clientY > r.bottom
    )
      modal.close();
  }
});
modal.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || e.isComposing || e.target.closest(".ap-picker"))
    return;
  if (e.key === "ArrowLeft" && (panels.length || modalMenus) && e.target.matches("button")) {
    e.preventDefault();
    return returnPanel();
  }
  if (e.key === "ArrowRight" && e.target.closest(".nest, .settings-entry")) {
    e.preventDefault();
    e.target.click();
    return;
  }
  if (e.target.closest(".aq-panel") || !e.target.matches("button")) return;
  if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
  const buttons = [
    ...modal.querySelectorAll("button:not(:disabled)"),
  ].filter((x) => x.offsetHeight && !x.closest(".aq-panel"));
  if (!buttons.length) return;
  e.preventDefault();
  const pos = buttons.indexOf(e.target);
  buttons[
    e.key === "Home"
      ? 0
      : e.key === "End"
        ? buttons.length - 1
        : e.key === "ArrowDown"
          ? (pos + 1) % buttons.length
          : pos < 0
            ? buttons.length - 1
            : (pos + buttons.length - 1) % buttons.length
  ].focus();
});
document.addEventListener("keydown", (e) => {
  if (
    e.isComposing ||
    e.keyCode === 229 ||
    e.defaultPrevented ||
    e.target.closest?.(
      ".ah-dialog, #atlas-import, #atlas-security, #atlas-members",
    )
  )
    return;
  const trigger = e.target.closest?.("[data-a][aria-expanded]");
  if (e.key === "ArrowDown" && trigger && !trigger.closest(".app-menu") && menuActions.has(trigger.dataset.a)) {
    e.preventDefault();
    if (trigger.getAttribute("aria-expanded") === "true") {
      focusWithoutScroll(appMenus.at(-1)?.view.querySelector(".act:not(.small)"));
    } else trigger.click();
    return;
  }
  if (e.key === "Escape" && appMenus.length && !modal.open) {
    e.preventDefault();
    return hideAppMenus(appMenus.length - 1, true);
  }
  if (
    e.key === "Escape" &&
    !modal.open &&
    matchMedia("(max-width:780px)").matches
  )
    root.classList.remove("toggle");
  if (w && !shared && (e.ctrlKey || e.metaKey) && ["k", "n"].includes(e.key)) {
    e.preventDefault();
    if (e.key === "k") action("search");
    else if (canCreate()) choices();
  }
});
window.addEventListener("unhandledrejection", (e) => toast(e.reason.message));
let baseline = new Map(),
  baselineMeta = {},
  awaitingMergedView = false;
const snapshot = () => new Map(pages.map((x) => [x.id, JSON.stringify(x)]));
start().catch((e) => {
  if (sessionEnded) return;
  // Never render transport errors or a partial workspace on the recovery screen.
  w = p = null;
  pages = [];
  document.title = "Atlas";
  const reason = e?.disabledLink
    ? window.AtlasMembers.t("disabledLink")
    : e?.status === 403
      ? tr("La requête a été refusée. Ouvrez Atlas directement dans votre navigateur, puis réessayez.")
      : navigator.onLine === false
        ? tr("Impossible de se connecter. Vérifiez votre connexion Internet.")
        : tr("Réessayez dans un instant. Si le problème persiste, contactez l’administrateur.");
  const status = Number.isInteger(e?.status) && e.status >= 400 && e.status <= 599
    ? " · HTTP " + e.status
    : "";
  root.innerHTML = `<section class="startup-error" aria-labelledby="startup-heading">
    <small>Atlas v${esc(communityVersion)}${status}</small>
    <h1 id="startup-heading" tabindex="-1">${esc(tr("Impossible d’ouvrir l’espace de travail"))}</h1>
    <p role="alert">${esc(reason)}</p>
    <div>${btn("reload", "refresh", tr("Réessayer"), "", "blue")}
    ${location.hash ? '<a class="act" href="/">' + esc(tr("Retour à l’accueil")) + "</a>" : ""}
    ${logoutButton()}</div>
  </section>`;
  $("#startup-heading").focus();
});

let polling = false;
setInterval(pollUpdates, 10000);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) pollUpdates();
});
window.addEventListener("atlas-discussion", () => {
  const el = $("main>header [data-a=discuss]");
  if (el) el.outerHTML = discussionButton();
});
function uploadFor(page) {
  const wid = w.id;
  return async (file) => {
    if (!file.size || file.size > 25e6)
      throw Error(tr("Choisissez un fichier de 1 octet à 25 Mo."));
    if (!baseline.has(page.id) && !(await flush()))
      throw Error(tr("Non enregistré"));
    const url = "/api/upload?" + new URLSearchParams({ id: wid, pid: page.id });
    const r = await fetch(url, {
      method: "POST",
      mode: "same-origin",
      referrerPolicy: "origin",
      redirect: "error",
      headers: {
        ...window.AtlasDocumentHeaders,
        "X-Atlas-Upload": "1",
        "X-Atlas-File-Name": encodeURIComponent(
          file.name.slice(0, 240).toWellFormed(),
        ),
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    });
    if (!r.ok) throw Error(i18n.error((await r.json()).error));
    if (w.id !== wid || p !== page) throw Error(tr("Page modifiée"));
    return r.json();
  };
}
function preferences() {
  const account = tr("Compte Atlas");
  if (me.localOnly) {
    box(
      tr("Réglages de Calm"),
      "<p>" +
        esc(window.AtlasSendReview.message("locked")) +
        "</p>" +
        (me.storedGemini
          ? '<button class="act" id="forget">' +
            tr("Supprimer ma clé") +
            "</button>"
          : "") +
        btn("calm", "bolt", tr("Ouvrir Calm")),
    );
    if ($("#forget"))
      $("#forget").onclick = async () => {
        await api("settings", { key: "" });
        me.storedGemini = false;
        preferences();
      };
    return;
  }
  box(
    tr("Réglages de Calm"),
    `<p>${account}<br><b>${esc(me.user.email || me.user.name)}</b></p><p>Gemini · ${me.gemini ? tr("Clé enregistrée") : tr("À configurer")}</p><form id="keys"><input type="password" autocomplete="off" placeholder="${tr("Clé API Gemini")}" required minlength="20"><button class="act blue">${tr("Enregistrer la clé")}</button></form>${me.gemini ? `<button class="act" id="forget">${tr("Supprimer ma clé")}</button>` : ""}<p>${tr("Clé personnelle chiffrée côté serveur. Les demandes à Gemini envoient le texte de la page active à Google et peuvent consommer votre quota.")}</p>${btn("calm", "bolt", tr("Ouvrir Calm"))}`,
  );
  const set = async (key) => {
    me.gemini = (await api("settings", { key })).gemini;
    preferences();
  };
  $("#keys").onsubmit = (e) => {
    e.preventDefault();
    set(e.target.elements[0].value.trim());
  };
  if ($("#forget")) $("#forget").onclick = () => set("");
}
function calm(record = null) {
  activeCalmRow = record;
  box(
    "Calm",
    `<p>${esc((record || p)?.title || tr("Sans titre"))} · ${me.gemini ? "Gemini Flash" : tr("Mode local")}</p>
 <textarea id="question" placeholder="${tr("Une question sur cette page…")}" rows="3"></textarea>
 <div class="line">${btn("ai", "chat", tr("Demander"), "ask", "blue")}${btn("ai", "page", tr("Résumer"), "summary")}</div>
 <div class="line"><select id="lang"><option value="en">${tr("Anglais")}</option><option value="fr">${tr("Français")}</option><option value="es">${tr("Espagnol")}</option><option value="de">${tr("Allemand")}</option><option value="it">${tr("Italien")}</option><option value="pt">${tr("Portugais")}</option></select>${btn("ai", "book", tr("Traduire"), "translate")}</div>
 <div id="answer" role="status"></div>
 ${btn("prefs", "bolt", tr("Réglages de Calm"))}<small>${me.gemini ? window.AtlasSendReview.message("reminder") : tr("Recherche et extraits locaux. Pour traduire, utilisez Gemini ou un navigateur avec traduction intégrée compatible.")}</small>`,
  );
}
async function askCalm(mode) {
  if (!p) throw Error(tr("Ouvrez une page."));
  const q = $("#question").value.trim(),
    target = $("#lang"),
    lang = target.selectedOptions[0].textContent,
    out = $("#answer");
  if (mode === "ask" && !q) throw Error(tr("Saisissez une question."));
  let temp = document.createElement("template");
  temp.innerHTML = safeHTML(rich(p));
  const plain = activeCalmRow
    ? [
        activeCalmRow.title,
        i18n.label(p.db, "status", activeCalmRow.status),
        activeCalmRow.due,
        activeCalmRow.assignee,
        rowContentText(rowContentHTML(activeCalmRow, pages)),
      ]
        .filter(Boolean)
        .join("\n")
    : [
        p.title,
        p.desc,
        ...Array.from(temp.content.childNodes, (n) => n.textContent),
        ...(p.db?.rows || []).map((r) =>
          [
            r.title,
            i18n.label(p.db, "status", r.status),
            r.due,
            r.assignee,
            r.notes,
          ]
            .filter(Boolean)
            .join(" · "),
        ),
      ]
        .filter(Boolean)
        .join("\n");
  out.textContent = tr("Traitement en cours…");
  try {
    let value = "";
    if (me.gemini) {
      if (plain.length > 100000)
        throw Error(
          tr(
            "Cette page dépasse 100 000 caractères. Créez une page plus courte pour cette demande.",
          ),
        );
      const prompt =
        mode === "ask"
          ? q
          : mode === "summary"
            ? tr(
                "Résume cette page en français. Liste les actions à mener si elles sont explicites.",
              )
            : tr("Traduis tout le document en ") + lang + tr(" sans ajout.");
      const current = w.id;
      const reviewed = await window.AtlasSendReview.review(prompt, plain);
      if (!reviewed || !out.isConnected || current !== w.id || sessionEnded) {
        out.textContent = "";
        return;
      }
      value = (
        await api("calm", {
          id: current,
          ...reviewed,
          language: i18n.lang,
        })
      ).text;
    } else if (mode === "translate") {
      if (!window.Translator || !window.LanguageDetector)
        throw Error(
          tr(
            "Traduction locale indisponible sur cet appareil. Ajoutez une clé Gemini dans Réglages de Calm.",
          ),
        );
      const detector = await LanguageDetector.create(),
        sourceLanguage = (await detector.detect(plain))[0]?.detectedLanguage;
      if (!sourceLanguage) throw Error(tr("Langue non détectée"));
      if (sourceLanguage === target.value) value = plain;
      else {
        const translator = await Translator.create({
          sourceLanguage,
          targetLanguage: target.value,
        });
        value = await translator.translate(plain);
        translator.destroy();
      }
      detector.destroy();
    } else {
      const terms = q
        .toLowerCase()
        .split(/[^\p{L}\d]+/u)
        .filter((t) => t.length > 2);
      const lines = plain
        .split(/[\n]+|(?<=[.!?])\s+/)
        .filter((l) => l.trim().length > 4);
      value =
        mode === "summary"
          ? tr("Extraits de la page\n") + lines.slice(0, 6).join("\n")
          : lines
              .map((l) => [
                l,
                terms.filter((t) => l.toLowerCase().includes(t)).length,
              ])
              .filter((x) => x[1])
              .sort((a, b) => b[1] - a[1])
              .slice(0, 8)
              .map((x) => x[0])
              .join("\n") ||
            tr(
              "Aucun extrait correspondant. Utilisez la recherche globale pour consulter tout l’espace.",
            );
    }
    out.innerHTML =
      '<div id="resultText">' +
      esc(value) +
      "</div>" +
      (!ro ? btn("result", "plus", tr("Enregistrer dans une sous-page")) : "");
  } catch (e) {
    out.textContent = i18n.error(e.message);
  }
}
function insertResult() {
  if (ro || !p) return;
  let text = $("#resultText").textContent;
  let x = {
    id: id(),
    parent: p.id,
    ...(activeCalmRow ? { sourceRow: activeCalmRow.id } : {}),
    title: "Calm · " + (activeCalmRow || p).title,
    icon: "bolt",
    html: text
      .split("\n")
      .map((l) => "<p>" + esc(l) + "</p>")
      .join(""),
  };
  pages.push(x);
  p = x;
  changePage();
}
async function photoSettings() {
  const target = w;
  if (shared || w.role !== "owner") return;
  const status = await api("photos", { id: w.id, status: true });
  if (w !== target) return;
  const locked = imagePolicy?.content === "locked";
  box(
    "Unsplash",
    `<div class="connection" id="photo-settings">
  <p>${status.configured ? tr("Clé enregistrée") : tr("À configurer")}</p>
  ${
    locked
      ? `<p>${tr("L’administrateur a désactivé les images externes. Vous pouvez importer un fichier.")}</p>`
      : `<p>${tr("La recherche en ligne utilise votre clé Unsplash. Seuls les termes saisis sont envoyés pour la recherche. Les photos choisies sont chargées depuis Unsplash.")}</p>
  <a class="act" href="https://unsplash.com/developers" rel="noopener noreferrer" target="_blank">${ico("globe")}Unsplash Developers</a>
  <form id="photo-key"><label>Unsplash Access Key<input type="password" minlength="20" maxlength="128" required pattern="[a-zA-Z0-9_\\-]{20,128}" autocomplete="off"></label>
  <button class="act blue">${tr("Enregistrer la clé")}</button></form>`
  }
  ${status.personal ? `<button type="button" class="act" id="remove-key">${ico("trash")}${tr("Supprimer ma clé")}</button>` : ""}</div>`,
  );
  const saveKey = async (key) => {
    if (w !== target) return;
    try {
      await api("photos", { id: target.id, key });
      if (w === target && $("#photo-settings")) await photoSettings();
    } catch (err) {
      toast(err.message);
    }
  };
  if (!locked)
    $("#photo-key").onsubmit = (e) => {
      e.preventDefault();
      saveKey(e.target.querySelector("input").value.trim());
    };
  if ($("#remove-key")) $("#remove-key").onclick = () => saveKey("");
}
async function integrations(start = "connect") {
  const target = w;
  if (shared || w.role !== "owner") return;
  const previous = modal.firstChild;
  const [keys, oauth] = await Promise.all([
    api("keys", { id: w.id }),
    me.oauthAvailable ? api("oauthInfo", { id: w.id }) : null,
  ]);
  if (w !== target || previous !== modal.firstChild) return;
  window.AtlasAgentSetup.connect({
    w, pages, p, keys, box, btn, mini, esc, me, modal, start,
    oauth,
    approveOAuth: async ({ clientId, subject, pageId, label, days, scope, readFields }) => {
      if (!oauth?.issuer || target !== w || !modal.open) return;
      const limited = scope === "database-columns" || readFields !== undefined;
      await api(limited ? "oauthColumnGrant" : "oauthGrant", {
        id: target.id, clientId, subject, pageId, label, days,
        ...(limited ? { scope, readFields } : {}),
        issuer: oauth.issuer, resource: oauth.resource,
      });
      if (target === w && modal.open) await integrations("access");
    },
    revoke: async (hashes) => {
      if (target !== w || !modal.open) return;
      try {
        await api("unkey", { id: target.id, hashes });
        if (target === w && modal.open) await integrations("access");
      } catch (e) {
        toast(e.message);
      }
    },
  });
}
function catalogSearch() {
  const title = esc(tr("Rechercher une page, une fiche, un tag…"));
  const filters = [
    ["all", tr("Tout")],
    ["page", tr("Pages")],
    ["db", tr("Bases de données")],
    ["row", tr("Fiches")],
  ];
  box(
    tr("Recherche"),
    `<div class="aq-panel">
      <input type="search" id="query" role="combobox" aria-controls="aq-list" aria-autocomplete="list" aria-expanded="true" aria-label="${title}" placeholder="${title}" autocomplete="off" spellcheck="false" enterkeyhint="go">
      <div class="aq-filters" role="group" aria-label="${esc(tr("Type de résultat"))}">
        ${filters.map(([id, label]) => `<button type="button" data-kind="${id}" aria-pressed="${id === "all"}">${esc(label)}</button>`).join("")}
      </div>
      <div id="results">
        <div id="aq-list" role="listbox" aria-label="${esc(tr("Résultats"))}"></div>
        <button type="button" class="act al-more" hidden>${esc(tr("Afficher plus"))}</button>
        <p hidden>${esc(tr("Aucun résultat"))}</p>
      </div>
      <div class="aq-foot"><small aria-live="polite" aria-atomic="true"></small>
        <kbd aria-hidden="true">${esc(tr("↑↓ Parcourir · ↵ Ouvrir"))}</kbd>
        ${p && !shared ? btn("library-ask", "li:message-circle", tr("Demander à Calm"), "", "al-ask") : ""}
      </div>
    </div>`,
    false,
    () => {
      sizeSearch();
      search();
    },
  );
  const query = $("#query"),
    results = $("#results"),
    list = $("#aq-list"),
    more = $("#results .al-more"),
    empty = $("#results p"),
    count = $(".aq-foot small"),
    scope = w,
    source = pages,
    live = pages.filter((x) => !x.deleted);
  function current() {
    if (!query.isConnected || !modal.open) return false;
    if (scope === w && source === pages) return true;
    modal.close();
    modal.replaceChildren();
    return false;
  }
  query._atlasCurrent = current;
  const norm = (value) => {
    const s = String(value ?? "");
    return /[^\x00-\x7f]/.test(s)
      ? s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
      : s.toLowerCase();
  };
  // Only index this projection, in memory, for the lifetime of this dialog.
  // The default empty view never inspects record titles or parses documents.
  const docs = live.map((page) => ({ page, kind: page.db ? "db" : "page" }));
  let records,
    parents,
    suggestions,
    kind = "all",
    seq = 0,
    hits = [],
    rendered = [],
    selected = -1,
    limit;
  function candidates() {
    if (kind === "page" || kind === "db")
      return docs.filter((item) => item.kind === kind);
    if (!records) {
      records = [];
      for (const page of live)
        for (const row of page.db?.rows || [])
          if (!row.deleted && !row.atlasArchived)
            records.push({ page, row, kind: "row" });
    }
    return kind === "row" ? records : docs.concat(records);
  }
  function body({ page, row }) {
    if (!row) return norm([page.desc, plain(page)].join(" "));
    const parts = [rowContentText(rowContentHTML(row, source), true)];
    if (row.status)
      parts.push(i18n.label(page.db, "status", row.status), row.status);
    if (row.priority)
      parts.push(i18n.label(page.db, "priority", row.priority), row.priority);
    if (row.assignee) parts.push(row.assignee);
    if (row.due) parts.push(row.due);
    for (const f of page.db.properties || []) {
      const field = readable(
        f.type === "formula"
          ? window.AtlasFormulas.value(page.db, row, f.id)
          : row[f.id],
      );
      if (field) parts.push(field);
    }
    for (const file of row.attachments || [])
      if (file.name) parts.push(file.name);
    for (const note of row.comments || []) if (note.text) parts.push(note.text);
    return norm(parts.join(" ").trim());
  }
  function option({ page, row }, i) {
    const label = (row ? readable(row.title) : page.title) || tr("Sans titre");
    const id = row ? JSON.stringify([page.id, row.id]) : page.id;
    let context = "";
    if (row) context = page.title || tr("Sans titre");
    else if (page.parent) {
      parents ??= new Map(live.map((item) => [item.id, item.title]));
      context = parents.get(page.parent);
    }
    if (!context && page.db) context = tr("Base de données");
    return `<button type="button" tabindex="-1" class="act result-item" id="aq-opt-${i}" role="option" aria-selected="false"
      data-a="${row ? "task" : "go"}" data-v="${esc(id)}" title="${esc(label)}">
      ${ico(row ? "page" : pageIcon(page))}<span>${esc(label)}${context ? `<small>${esc(context)}</small>` : ""}</span>
      ${row?.status && row.status !== "Sans statut" ? statusTag(page, row) : ""}
      ${!row && page.fav ? ico("star", 14) : ""}
    </button>`;
  }
  function select(index) {
    list.children[selected]?.setAttribute("aria-selected", "false");
    selected = index;
    const option = list.children[index];
    if (!option) return query.removeAttribute("aria-activedescendant");
    query.setAttribute("aria-activedescendant", option.id);
    option.setAttribute("aria-selected", "true");
    option.scrollIntoView?.({ block: "nearest" });
  }
  function draw(busy = false) {
    // Typing the next character often leaves the first screen unchanged.
    // Preserve its nodes, selection and scroll as content hits arrive.
    const shown = hits.slice(0, limit);
    let same = 0;
    while (same < shown.length && rendered[same] === shown[same]) same++;
    if (same < rendered.length || same < shown.length) {
      const next = shown
        .slice(same)
        .map((item, i) => option(item, same + i))
        .join("");
      if (!same) list.innerHTML = next;
      else {
        while (list.children.length > same) list.lastChild.remove();
        if (next) list.insertAdjacentHTML("beforeend", next);
      }
    }
    rendered = shown;
    list.setAttribute("aria-busy", String(busy));
    more.hidden = limit >= hits.length;
    empty.hidden = !!hits.length || busy;
    count.textContent = busy
      ? tr("Recherche dans les contenus…")
      : tr("Résultats · {0}", hits.length);
  }
  more.onclick = () => {
    if (!current()) return;
    const next = rendered.length;
    limit += navigationChunk;
    draw(list.getAttribute("aria-busy") === "true");
    query.focus({ preventScroll: true });
    select(next);
  };
  results.addEventListener(
    "click",
    (e) => {
      const option = e.target.closest('[role="option"]');
      const item =
        option && rendered[Array.prototype.indexOf.call(list.children, option)];
      if (
        !current() ||
        item?.page.deleted ||
        item?.row?.deleted ||
        item?.row?.atlasArchived
      )
        e.stopPropagation();
    },
    true,
  );
  function search() {
    if (!current()) return;
    const token = ++seq,
      term = norm(query.value.trim());
    results.scrollTop = 0;
    select(-1);
    limit = term ? 24 : navigationChunk;
    if (!term) {
      suggestions ||= docs
        .filter(({ page }) => page.fav)
        .concat(docs.filter(({ page }) => !page.fav));
      hits = kind === "all" ? suggestions : candidates();
      return draw();
    }
    const exact = [],
      prefix = [],
      inner = [],
      remaining = [];
    for (const item of candidates()) {
      item.name ??= norm(item.row ? readable(item.row.title) : item.page.title);
      const at = item.name.indexOf(term);
      if (at < 0) remaining.push(item);
      else if (at) {
        item.at = at;
        inner.push(item);
      } else if (item.name === term) exact.push(item);
      else prefix.push(item);
    }
    hits = exact.concat(
      prefix,
      inner.sort((a, b) => a.at - b.at),
    );
    draw(remaining.length > 0);
    let offset = 0;
    function defer() {
      if (window.scheduler?.postTask)
        window.scheduler.postTask(batch, { priority: "user-visible" });
      else setTimeout(batch, 0);
    }
    function batch() {
      if (token !== seq || !current()) return;
      const start = performance.now(),
        before = hits.length;
      do {
        const item = remaining[offset++];
        item.body ??= body(item);
        if (item.body.includes(term)) hits.push(item);
      } while (offset < remaining.length && performance.now() - start < 5);
      const pending = offset < remaining.length;
      if (!pending || (before <= limit && hits.length !== before))
        draw(pending);
      if (pending) defer();
    }
    if (remaining.length) defer();
  }
  for (const filter of modal.querySelectorAll(".aq-filters button")) {
    filter.onclick = () => {
      if (!current()) return;
      kind = filter.dataset.kind;
      for (const button of filter.parentElement.children)
        button.setAttribute("aria-pressed", String(button === filter));
      search();
      query.focus({ preventScroll: true });
    };
  }
  query.onkeydown = (e) => {
    if (e.isComposing || e.keyCode === 229 || e.defaultPrevented || !current()) return;
    if (e.key === "Enter") {
      e.preventDefault();
      list.children[Math.max(0, selected)]?.click();
    } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!rendered.length) return;
      if (
        e.key === "ArrowDown" &&
        selected === rendered.length - 1 &&
        !more.hidden
      )
        return more.click();
      if (e.key === "ArrowDown") select((selected + 1) % rendered.length);
      else select(selected <= 0 ? rendered.length - 1 : selected - 1);
    }
  };
  query.oninput = search;
  search();
  query.focus();
  sizeSearch();
}
// Virtual keyboards can shrink the visible area without changing 100dvh.
// One listener for the document avoids retaining closed search sessions.
function sizeSearch() {
  const view = window.visualViewport;
  if (
    view &&
    modal.querySelector(".aq-panel") &&
    matchMedia("(max-width:780px), (pointer:coarse)").matches
  )
    modal.style.setProperty("--aq-viewport", view.height + "px");
}
window.visualViewport?.addEventListener("resize", sizeSearch);

async function makeKey(role) {
  const target = w;
  const scope = $("#keyscope");
  if (
    w.role !== "owner" ||
    !scope ||
    (!scope.value && $("#agent-scope")?.value !== "all") ||
    scope.value === "-" ||
    scope.disabled ||
    !["viewer", "editor"].includes(role)
  )
    return;
  const pageId = scope.value || undefined;
  const databaseEdit = !!pageId && role === "editor";
  const days = Number($("#keydays").value);
  const selectedPage = pageId
    ? window.AtlasAgentSetup.accessChoices(w, pages).get(pageId)
    : undefined;
  if (databaseEdit && !selectedPage?.db) return;
  const readFields = selectedPage?.db
    ? window.AtlasAgentSetup.selectedReadFields(modal)
    : undefined;
  const writeFields = databaseEdit
    ? window.AtlasAgentSetup.selectedFields(modal)
    : undefined;
  if (
    (Array.isArray(writeFields) && !writeFields.length) ||
    (Array.isArray(readFields) &&
      (!readFields.length ||
        (databaseEdit &&
          (!Array.isArray(writeFields) ||
            !writeFields.length ||
            writeFields.some((id) => !readFields.includes(id))))))
  )
    return;
  if (
    (role === "editor" || Array.isArray(readFields)) &&
    !confirm(
      role === "viewer"
        ? tr(
            "Autoriser la lecture des champs sélectionnés de « {0} » pendant {1} ?",
            scope.selectedOptions[0].textContent,
            days === 1 ? tr("1 jour") : tr("{0} jours", days),
          ) +
            "\n\n" +
            window.AtlasAgentSetup.readSummary(readFields, selectedPage)
        : databaseEdit
          ? tr(
              Array.isArray(writeFields)
                ? "Autoriser la lecture de « {0} » et la modification des champs sélectionnés pendant {1} ?"
                : "Autoriser la lecture et l’ajout ou la modification de fiches dans « {0} » uniquement pendant {1} ?",
              scope.selectedOptions[0].textContent,
              days === 1 ? tr("1 jour") : tr("{0} jours", days),
            ) +
            "\n\n" +
            window.AtlasAgentSetup.fieldSummary(writeFields, selectedPage) +
            (Array.isArray(readFields)
              ? "\n" +
                window.AtlasAgentSetup.readSummary(readFields, selectedPage)
              : "")
          : tr(
              "Autoriser cet agent à modifier les pages accessibles de tout l’espace ?",
            ),
    )
  )
    return;
  const controls = [
    ...modal.querySelectorAll(
      "#agent-scope,#agent-filter,#keydays,#keylabel,#keyscope,#agent-restrict,#agent-read-restrict,.agent-fields-list input",
    ),
  ];
  const disabledBefore = new Set(
    controls.filter((control) => control.disabled),
  );
  for (const control of controls) control.disabled = true;
  const buttons = modal.querySelectorAll('[data-a="key"]');
  for (const button of buttons) button.disabled = true;
  let token;
  try {
    ({ token } = await api("agent", {
      id: w.id,
      role,
      label: $("#keylabel").value.trim() || tr("Agent"),
      pageId,
      ...(Array.isArray(readFields)
        ? {
            scope: "database-columns",
            readFields,
            ...(databaseEdit ? { writeFields } : {}),
          }
        : databaseEdit
          ? writeFields
            ? { scope: "database-fields", writeFields }
            : { scope: "database" }
          : {}),
      days,
    }));
  } finally {
    for (const control of controls)
      control.disabled = disabledBefore.has(control);
    for (const button of buttons) button.disabled = button.hidden;
    if (scope.isConnected) scope.dispatchEvent(new Event("change"));
  }
  if (target !== w || !scope.isConnected || !modal.open) return;
  window.AtlasAgentSetup.showToken({
    token,
    role,
    pageId,
    writeFields,
    readFields,
    page: selectedPage,
    modal,
    box,
    esc,
    mini,
    ico,
  });
}
function moveNode(source, target, nested) {
  if (sealedPending()) return;
  const x = find(source),
    y = find(target);
  if (
    !x ||
    !y ||
    x.atlasSealed === 1 ||
    !canEdit(x) ||
    w.detached?.includes(x.id) ||
    !canContain(x.parent) ||
    descendants(x).includes(y)
  )
    return;
  const dest = nested ? y.id : y.parent || "";
  if (dest !== (x.parent || "") && (!canManage(x) || !canContain(dest)))
    return toast(tr("Accès refusé"));
  if (dest !== (x.parent || "")) delete x.sourceRow;
  pages.splice(pages.indexOf(x), 1);
  x.parent = nested ? y.id : y.parent || "";
  pages.splice(pages.indexOf(y) + (nested ? 1 : 0), 0, x);
  if (nested) collapsed.delete(y.id);
  nav();
  save();
}
document.addEventListener("pointerdown", (e) => {
  const row = e.target.closest("[data-node]");
  if (
    !row ||
    !canEdit(find(row.dataset.node)) ||
    e.button !== 0 ||
    !e.target.closest("[data-a=go]")
  )
    return;
  const target = e.target.closest("[data-a=go]");
  const startX = e.clientX,
    startY = e.clientY;
  let active = false,
    over = null,
    nested = false;
  function activate() {
    active = true;
    target.setPointerCapture(e.pointerId);
    row.classList.add("moving");
  }
  const timer = setTimeout(activate, 350);
  function move(ev) {
    if (!active && Math.hypot(ev.clientX - startX, ev.clientY - startY) > 8) {
      if (ev.pointerType === "touch") return stop(ev, true);
      activate();
    }
    if (!active) return;
    ev.preventDefault();
    over?.classList.remove("before", "inside");
    over = document
      .elementFromPoint(ev.clientX, ev.clientY)
      ?.closest("[data-node]");
    if (over) {
      nested = ev.clientX > over.getBoundingClientRect().left + 112;
      over.classList.add(nested ? "inside" : "before");
    }
  }
  function stop(ev, cancel = false) {
    clearTimeout(timer);
    document.removeEventListener("pointermove", move);
    document.removeEventListener("pointerup", up);
    document.removeEventListener("pointercancel", abort);
    row.classList.remove("moving");
    over?.classList.remove("before", "inside");
    if (active && !cancel && over)
      moveNode(row.dataset.node, over.dataset.node, nested);
  }
  const up = (ev) => stop(ev),
    abort = (ev) => stop(ev, true);
  document.addEventListener("pointermove", move, { passive: false });
  document.addEventListener("pointerup", up);
  document.addEventListener("pointercancel", abort);
});
