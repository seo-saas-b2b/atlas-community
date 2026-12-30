// A gallery uses the same records, delegated actions, permissions and field
// renderers as the board. No preview markup from a record is inserted here.
(() => {
  "use strict";

  function localImage(path) {
    return (
      typeof path === "string" &&
      /^\/media\/[\w.-]+$/.test(path) &&
      !/^\/media\/\.+$/.test(path) &&
      !/\.(?:svgz?|xml|html?|pdf|js|css|zip|mov|mp[34]|webm)$/i.test(path)
    );
  }
  function imageAttachment(file) {
    if (!localImage(file?.url)) return false;
    return file.type
      ? /^image\/(?:png|jpe?g|gif|webp|avif)$/i.test(file.type)
      : [file.url, file.name].some((s) =>
          /\.(?:png|jpe?g|gif|webp|avif)$/i.test(s),
        );
  }

  // Parse in an inert template. Never mount untrusted HTML, copy srcset, or
  // resolve external URLs against the document's origin.
  function embeddedImage(html) {
    if (!html || !/<img\b/i.test(html)) return null;
    if (typeof document === "undefined") return null;
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const img of template.content.querySelectorAll("img[src]")) {
      const url = img.getAttribute("src");
      if (
        localImage(url) &&
        !img.closest("script,style,svg,math,object,form,iframe,button")
      )
        return { url, name: img.getAttribute("alt") };
    }
    return null;
  }

  function create(ctx) {
    const {
      db,
      el,
      ro,
      cell,
      handle,
      rename,
      metaCells,
      commentBadge,
      bodyText,
      rowClass,
      tr,
      esc,
      svg,
      navItem,
      chooser,
      back,
      divider,
      paintMenu,
      draw,
      notify,
    } = ctx;
    const sizes = [
      ["small", tr("Petit")],
      ["medium", tr("Moyen")],
      ["large", tr("Grand")],
    ];
    const modes = [
      ["auto", tr("Image ou texte"), svg("gallery")],
      ["text", tr("Texte uniquement"), svg("text")],
      ["none", tr("Aucun aperçu"), svg("eye")],
    ];
    const size = () => sizes.find(([id]) => id === db.gallerySize) || sizes[1];
    const mode = () =>
      modes.find(([id]) => id === db.galleryPreview) || modes[0];
    const fit = () => db.galleryFit === true;
    const covers = new WeakMap();
    const unavailable = new Set();

    function imageFor(row) {
      // Check attachments on each draw because the record editor mutates them
      // in place. Cache only the expensive parsing of document HTML.
      if (Array.isArray(row.attachments)) {
        const first = row.attachments.find(
          (f) => imageAttachment(f) && !unavailable.has(f.url),
        );
        if (first) return first;
      }
      const source = row.notesHTML ?? row.notes;
      if (
        typeof source !== "string" ||
        !source ||
        !/(?:<img\b|<image\b|!\[)/i.test(source)
      )
        return;
      let cached = covers.get(row);
      if (
        !cached ||
        cached.source !== source ||
        cached.mapping !== row.notionMedia
      ) {
        const html =
          row.notesHTML ?? window.rowContentHTML?.(row, ctx.opts?.pages || []);
        cached = {
          source,
          mapping: row.notionMedia,
          image: embeddedImage(html),
        };
        covers.set(row, cached);
      }
      if (cached.image && !unavailable.has(cached.image.url))
        return cached.image;
    }

    function excerpt(row) {
      const title = String(ctx.display?.(row.title) ?? row.title ?? "").trim();
      const lines = String(bodyText(row) ?? "")
        .slice(0, 800)
        .split(/\r?\n/)
        .map((s) => s.trim().replace(/\s+/g, " "))
        .filter(Boolean);
      // Imported records often repeat their own title as a first heading.
      if (lines[0] === title) lines.shift();
      if (!lines.length || (lines.length === 1 && lines[0] === tr("Image")))
        return "";
      const content = lines
        .slice(0, 6)
        .map((text, index) => {
          const task = /^\[([ xX])\]\s+(.+)/.exec(text);
          if (task)
            return `<span class="ndb-gallery-task${task[1] !== " " ? " is-done" : ""}"><i aria-hidden="true">${task[1] !== " " ? svg("check") : ""}</i>${esc(task[2])}</span>`;
          if (/^[-*•]\s+/.test(text))
            return `<span class="ndb-gallery-bullet">${esc(text.slice(2))}</span>`;
          if (!index && lines.length > 1 && text.length <= 56)
            return `<strong>${esc(text)}</strong>`;
          return `<span>${esc(text)}</span>`;
        })
        .join("");
      return `<div class="ndb-gallery-text"><div>${content}</div></div>`;
    }

    function preview(row, mode) {
      if (mode === "none") return "";
      if (
        mode === "auto" &&
        row.cover &&
        !unavailable.has(row.coverImage) &&
        window.AtlasDecoration?.cover
      ) {
        // Use the record renderer's validated sources, crop and credits. Keep
        // the gallery's aspect ratio and defer loading offscreen pictures.
        const template = document.createElement("template");
        template.innerHTML = window.AtlasDecoration.cover(row, true);
        const cover = template.content.firstElementChild;
        if (cover) {
          cover.classList.replace("page-cover", "ndb-gallery-cover");
          cover.style.height = "auto";
          cover.querySelector("img")?.setAttribute("loading", "lazy");
          return cover.outerHTML;
        }
      }
      const image = mode === "auto" && imageFor(row);
      if (!image) return excerpt(row);
      return `<div class="ndb-gallery-cover"><img src="${esc(image.url)}" loading="lazy" decoding="async" draggable="false" alt="${esc(String(image.name || "").slice(0, 180))}"></div>`;
    }

    function onMediaError(event) {
      const image = event.target;
      if (!image?.matches?.(".ndb-gallery-cover img")) return;
      unavailable.add(image.getAttribute("src"));
      const card = image.closest(".ndb-gallery-card");
      const row = db.rows.find((r) => String(r.id) === card?.dataset.row);
      image.closest(".ndb-gallery-cover").outerHTML = row
        ? preview(row, mode()[0])
        : "";
    }
    // This content node and its handler are discarded together on navigation.
    el?.querySelector?.(".ndb-content")?.addEventListener(
      "error",
      onMediaError,
      true,
    );
    function render(rows) {
      if (!rows.length) return "";
      const [style] = size(),
        [source] = mode();
      const cards = rows
        .map(
          (row) =>
            `<div class="ndb-card ndb-gallery-card ${rowClass(row)}" data-row="${esc(row.id)}" draggable="${!ro}" role="listitem">
          ${preview(row, source)}
          <div class="ndb-gallery-details">
            <div class="ndb-card-title">${cell(row, "status")}${cell(row, "title")}${rename(row)}${handle(row)}</div>
            <div class="ndb-card-meta">${metaCells(row)}${commentBadge(row)}</div>
          </div>
        </div>`,
        )
        .join("");
      return `<div role="list" aria-label="${esc(tr("Galerie"))}" class="ndb-gallery" data-gallery-size="${style}" data-gallery-preview="${source}" data-gallery-fit="${fit()}">${cards}</div>`;
    }
    function settings() {
      return navItem(
        "data-gallery-settings",
        "gallery",
        tr("Cartes de la galerie"),
        esc(size()[1]),
      );
    }
    function settingsMenu(parent) {
      const sizeLabel = esc(tr("Format des cartes"));
      const sizeButtons = sizes
        .map(
          ([id, label]) =>
            `<button type="button" aria-pressed="${id === size()[0]}" data-gallery-size="${id}"><i aria-hidden="true"></i>${esc(label)}</button>`,
        )
        .join("");
      const fitButton =
        mode()[0] === "auto"
          ? divider +
            `<button type="button" data-gallery-fit role="switch" aria-checked="${fit()}">${svg("expand")}<span>${esc(tr("Ajuster l’image"))}</span><i class="ndb-toggle"></i></button>`
          : "";
      paintMenu(
        back(tr("Cartes de la galerie")) +
          `<div class="ndb-caption">${sizeLabel}</div><div class="ndb-gallery-sizes" role="group" aria-label="${sizeLabel}">${sizeButtons}</div>` +
          divider +
          `<div class="ndb-caption">${esc(tr("Aperçu de la carte"))}</div>` +
          chooser(
            tr("Aperçu de la carte"),
            "gallery-preview",
            modes,
            mode()[0],
          ) +
          fitButton,
        parent,
        (data) => {
          let focus;
          if (sizes.some(([id]) => id === data.gallerySize)) {
            if (size()[0] === data.gallerySize) return;
            db.gallerySize = data.gallerySize;
            focus = "[data-gallery-size][aria-pressed=true]";
          } else if (modes.some(([id]) => id === data.galleryPreview)) {
            if (mode()[0] === data.galleryPreview) return;
            db.galleryPreview = data.galleryPreview;
            focus = "[data-gallery-preview][aria-pressed=true]";
          } else if ("galleryFit" in data && mode()[0] === "auto") {
            db.galleryFit = !fit();
            focus = "[data-gallery-fit]";
          } else return;
          // Read-only and content-only viewers still get temporary layouts.
          if (!ro && !ctx.schemaLocked && !ctx.isLocal?.()) notify();
          draw();
          settingsMenu(parent);
          ctx.pop?.querySelector(focus)?.focus({ preventScroll: true });
        },
      );
    }
    return { render, settings, settingsMenu };
  }
  window.AtlasGallery = { create };
})();
