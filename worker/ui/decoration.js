// The same picker and cover controls are shared by pages and record sheets.
(() => {
  "use strict";
  const tr = (key, ...args) => window.AtlasI18n.t(key, ...args);
  const html = (x) =>
    String(x ?? "").replace(
      /[&<>"']/g,
      (c) =>
        ({
          "&": "&amp;",
          "<": "&lt;",
          ">": "&gt;",
          '"': "&quot;",
          "'": "&#39;",
        })[c],
    );
  const texts = (s) =>
    s.split("|")[{ en: 0, fr: 1, es: 2 }[window.AtlasI18n.lang] || 0];
  const norm = (s) =>
    String(s).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();
  const media = (s) =>
    typeof s === "string" && /^\/media\/[a-zA-Z0-9_-]+$/.test(s);
  // The host sends a matching CSP. A standalone picker without Atlas settings
  // keeps the host's own policy, including when used outside the application.
  const imagePreference = () =>
    document.head.querySelector('meta[name="atlas-remote-images"]')?.content;
  const blocked = () => ["off", "locked"].includes(imagePreference());
  const hiddenCover = (page) => blocked() && !!cdn(page?.coverImage);
  const baseStyles = {
    landscape: "Montagnes",
    sand: "Dunes",
    waves: "Océan",
    forest: "Forêt",
    sky: "Crépuscule",
    ink: "Encre",
    linen: "Lin",
    indigo: "Indigo",
    rose: "Rose",
    citrus: "Agrumes",
  };
  const photos = [
    [
      "Forêt",
      "1525177356521-6056d3866e61",
      "CHUTTERSNAP",
      "aerial-photography-of-green-forest-90fArTCswjQ",
      "forest trees woods nature green aerial forêt arbres bois vert bosque árboles verde naturaleza paisaje paysage landscape",
    ],
    [
      "Bleu",
      "1792366716161-a05313df533a",
      "Eve",
      "blue-and-light-blue-gradient-pTErBDiN_00",
      "blue gradient abstract sky texture bleu dégradé abstrait ciel azul degradado abstracto cielo minimal",
    ],
    [
      "Dunes",
      "1683005528969-1d583c0141b9",
      "Zetong Li",
      "the-sun-is-setting-over-the-sand-dunes-7qyNCvCJOgs",
      "sand desert sunset dunes nature orange landscape désert sable coucher soleil arena desierto puesta sol atardecer paysage paisaje",
    ],
    [
      "Londres",
      "1781807124729-a6a68d42a6d7",
      "David Garrick - Bangbola",
      "london-city-skyline-featuring-modern-skyscrapers-under-a-blue-sky-E0ROFCstqWw",
      "london england city skyscrapers uk architecture skyline londres immeubles ville angleterre ciudad inglaterra rascacielos",
    ],
    [
      "Bureau",
      "1657524433787-a30cefc92661",
      "Lasse Jensen",
      "a-laptop-on-a-desk-fSSO5U_iwzk",
      "office computer workspace laptop desk work technology bureau ordinateur travail technologie oficina escritorio ordenador trabajo tecnología",
    ],
    [
      "Lavande",
      "1436984865625-d278e0c37da6",
      "Noah Baslé",
      "purple-lavender-field-overlooking-mountains-during-daytime-Txjvtscb6Fo",
      "lavender field flowers purple mountains nature lavande champ fleurs violet montagne lavanda campo flores morado montaña paisaje paysage landscape",
    ],
    [
      "Fougères",
      "1777572410974-c7bee1adcf33",
      "Ankita Bhattacharya",
      "close-up-of-green-fern-leaves-with-sunlight-filtering-through-vpoMJrbP768",
      "fern leaves green plant sunlight botanical nature fougères feuilles vert plante soleil helechos hojas verde plantas sol naturaleza",
    ],
    [
      "Falaises",
      "1767106998417-2d4f93740d77",
      "Olya Mn",
      "coastal-cliffs-overlooking-the-sea-with-rock-formations-1e-47Swn8r0",
      "cliffs beach rocks ocean sea coast nature falaises plage rochers océan mer côte acantilados playa rocas mar océano costa paysage paisaje landscape",
    ],
    [
      "Architecture",
      "1774249415644-276c3ac1bfaa",
      "Harrison Lin",
      "minimalist-architecture-with-clean-lines-against-sky-BdeFclXOQ2Y",
      "minimal architecture design building lines sky white abstract immeuble lignes ciel blanc abstrait edificio líneas cielo blanco abstracto",
    ],
    [
      "Lac enneigé",
      "1762930162532-7f9318243600",
      "Lianhao Qu",
      "snowy-mountain-landscape-with-a-frozen-lake-e-GbNAIhWMc",
      "lake winter ice mountains snow cold nature landscape lac hiver glace montagne neige froid lago invierno hielo montañas nieve frío paysage paisaje",
    ],
  ];
  const photoURL = (id, w = 2160) =>
    "https://images.unsplash.com/photo-" +
    id +
    "?auto=format&fit=crop&w=" +
    w +
    "&q=82";
  // The host provides an authenticated, same-origin search callback. The
  // picker never receives the Unsplash key and never sends page content.
  let photosHandler;
  const setPhotos = (handler) => {
    photosHandler = typeof handler === "function" ? handler : null;
  };
  function trackDownload(item) {
    if (blocked() || !photosHandler || !item?.id) return;
    try {
      const payload = { download: item.id };
      if (item.downloadLocation)
        payload.downloadLocation = item.downloadLocation;
      Promise.resolve(photosHandler(payload)).catch(() => {});
    } catch {}
  }
  function cdn(raw) {
    if (typeof raw !== "string" || raw.length > 3000) return "";
    try {
      const url = new URL(raw);
      if (
        url.protocol === "https:" &&
        !url.username &&
        !url.password &&
        ["images.unsplash.com", "plus.unsplash.com"].includes(url.host) &&
        url.pathname.length > 1
      )
        return raw;
    } catch {}
    return "";
  }
  function referral(raw, pathPattern) {
    if (typeof raw !== "string" || raw.length > 1000) return "";
    try {
      const url = new URL(raw);
      if (
        !["https://unsplash.com", "https://www.unsplash.com"].includes(
          url.origin,
        ) ||
        url.username ||
        url.password ||
        !pathPattern.test(url.pathname)
      )
        return "";
      url.searchParams.set("utm_source", "atlas");
      url.searchParams.set("utm_medium", "referral");
      return url.href;
    } catch {}
    return "";
  }
  const short = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
  function attribution(item) {
    if (!item || typeof item.id !== "string" || !/^[\w-]{5,64}$/.test(item.id))
      return;
    const profile = referral(item.profile, /^\/@[\w.-]+\/?$/);
    const link = referral(item.link, /^\/photos\/[^/]+\/?$/);
    const photographer = short(item.photographer, 120);
    if (!profile || !link || !photographer) return;
    const info = {
      id: item.id,
      photographer,
      profile,
      link,
      alt: short(item.alt, 280),
    };
    if (
      typeof item.downloadLocation === "string" &&
      item.downloadLocation.length < 900
    ) {
      try {
        const url = new URL(item.downloadLocation);
        if (
          url.origin === "https://api.unsplash.com" &&
          !url.username &&
          !url.password &&
          url.pathname === "/photos/" + item.id + "/download" &&
          [...url.searchParams.keys()].every((k) => k === "ixid")
        )
          info.downloadLocation = url.href;
      } catch {}
    }
    return info;
  }
  function readAttribution(current) {
    const raw = current?.coverPhoto;
    if (
      typeof raw !== "string" ||
      raw.length > 4000 ||
      !cdn(current.coverImage)
    )
      return;
    try {
      return attribution(JSON.parse(raw));
    } catch {}
  }
  function links(info) {
    const a = (url, label) =>
      '<a href="' +
      html(url) +
      '" target="_blank" rel="noopener noreferrer">' +
      html(label) +
      "</a>";
    return (
      a(info.profile, info.photographer) + " · " + a(info.link, "Unsplash")
    );
  }
  function catalog(query) {
    const terms = norm(query)
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
    return photos.flatMap(([label, key, photographer, slug, tags]) => {
      const alt = tr(label);
      const text = norm([label, alt, photographer, tags, slug].join(" "));
      if (!terms.every((word) => text.includes(word))) return [];
      return [
        {
          src: photoURL(key),
          thumb: photoURL(key, 460),
          photographer,
          alt,
          link: referral("https://unsplash.com/photos/" + slug, /^\/photos\//),
        },
      ];
    });
  }
  const position = (n) =>
    Math.min(100, Math.max(0, Number.isFinite(n) ? n : 50));
  const colorSets = {
    sand: ["#e5bf9e", "#ffe2b7", "#ddac7b", "#d19265", "#a66047"],
    waves: ["#86cede", "#29749d", "#a5dae7", "#6aa3bc", "#1d587e"],
    forest: ["#9dc3aa", "#e6e2bf", "#648b68", "#40715e", "#2e5247"],
    sky: ["#4c5482", "#ffcd9d", "#c9839b", "#edaba5", "#fad1a9"],
    ink: ["#262d3a", "#526072", "#2b3240", "#49546d", "#26313f"],
    linen: ["#f3e5d7", "#ded9ce", "#dfc1a8", "#c7b497", "#938678"],
    indigo: ["#3a2062", "#9993cc", "#7d6ac6", "#4753b4", "#2f3380"],
    rose: ["#f5d7cc", "#eab4c2", "#eaacab", "#c57f99", "#985f82"],
    citrus: ["#f8eab9", "#f6d491", "#edb175", "#e0814a", "#b35a45"],
  };
  let artId = 0;
  function artwork(style) {
    const id = "at-art-" + ++artId;
    if (!Object.hasOwn(colorSets, style)) {
      return landscape()
        .replace('id="sky"', 'id="' + id + '"')
        .replace("url(#sky)", "url(#" + id + ")");
    }
    const [c, d, a, b, z] = colorSets[style];
    const drawing = {
      sand:
        '<path fill="' +
        a +
        '" d="M0 130Q180 142 590 92T1200 100V230H0Z"/><path fill="' +
        b +
        '" d="M0 135Q255 55 550 138T1200 110V230H0Z"/><path fill="' +
        z +
        '" d="M0 200Q690 148 840 112T1200 132V230H0Z"/>',
      waves:
        '<ellipse fill="' +
        b +
        '" cx="940" cy="-105" rx="720" ry="240"/><ellipse fill="' +
        a +
        '" cx="1100" cy="-110" rx="720" ry="226"/><ellipse fill="' +
        z +
        '" cx="170" cy="285" rx="672" ry="184"/>',
      forest:
        '<ellipse fill="' +
        a +
        '" cx="1120" cy="285" rx="730" ry="238"/><ellipse fill="' +
        b +
        '" cx="80" cy="340" rx="610" ry="298"/><ellipse fill="' +
        z +
        '" cx="1020" cy="395" rx="970" ry="253"/>',
      sky:
        '<circle fill="#ffefc2" cx="802" cy="119" r="52"/><path fill="' +
        a +
        '" d="M0 130Q300 86 570 155T1200 117V230H0Z"/><path fill="' +
        b +
        '" d="M0 150Q690 104 882 168T1200 155V230H0Z"/>',
      ink:
        '<path fill="' +
        a +
        '" d="M30 0H330L155 230H-145ZM500 0H620L445 230H325ZM860 0H935L760 230H685ZM1100 0H1230L1055 230H925Z"/>',
    };
    const pattern =
      '<g fill="none" stroke-width="46"><path stroke="' +
      a +
      '" d="M-25 46Q160 -19 470 126T1100 62T1250 100"/><path stroke="' +
      b +
      '" d="M-20 99Q160 34 470 179T1100 115T1250 153"/><path stroke="' +
      z +
      '" d="M-20 152Q160 87 470 232T1100 168T1250 206"/></g>';
    return (
      '<svg class="art" viewBox="0 0 1200 230" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><defs><linearGradient id="' +
      id +
      '" x2="0.1" y2="1"><stop stop-color="' +
      c +
      '"/><stop offset="1" stop-color="' +
      d +
      '"/></linearGradient></defs><rect width="1200" height="230" fill="url(#' +
      id +
      ')"/>' +
      (drawing[style] || pattern) +
      "</svg>"
    );
  }
  function control(id, name, glyph, hide = false) {
    return (
      '<button type="button" class="dec-btn" data-dec="' +
      id +
      '" aria-label="' +
      html(name) +
      '" title="' +
      html(name) +
      '">' +
      ico(glyph, 16) +
      (hide ? "" : "<span>" + html(name) + "</span>") +
      "</button>"
    );
  }
  function cover(current, ro) {
    if (!current?.cover) return "";
    if (hiddenCover(current)) {
      return (
        '<div class="page-cover dec-cover"><div class="dec-art">' +
        artwork("landscape") +
        '</div><span class="dec-credit">' +
        ico("lock", 14) +
        html(tr("Image externe bloquée")) +
        "</span>" +
        (ro
          ? ""
          : '<div class="dec-controls">' +
            control("change", tr("Changer la couverture"), "li:image") +
            "</div>") +
        "</div>"
      );
    }
    const photo = photos.find((v) => current.coverImage === photoURL(v[1]));
    const info = readAttribution(current);
    const img = photo || cdn(current.coverImage) || media(current.coverImage);
    const actions = ro
      ? ""
      : '<div class="dec-controls">' +
        control("change", tr("Changer la couverture"), "li:image") +
        control("position", tr("Repositionner"), "li:crosshair") +
        control("download", tr("Télécharger"), "download", true) +
        "</div>";
    const credit = info
      ? '<span class="dec-credit dec-live-credit">' + links(info) + "</span>"
      : photo
        ? '<a class="dec-credit" href="' +
          html(
            referral("https://unsplash.com/photos/" + photo[3], /^\/photos\//),
          ) +
          '" rel="noopener noreferrer" target="_blank">' +
          html(photo[2]) +
          " · Unsplash</a>"
        : "";
    const art = img
      ? '<img decoding="async" draggable="false" class="art" alt="' +
        html(info?.alt) +
        '" referrerpolicy="no-referrer" src="' +
        html(current.coverImage) +
        '">'
      : artwork(current.coverStyle);
    return (
      '<div class="page-cover dec-cover" style="--dec-y:' +
      position(current.coverPosition) +
      '%"><div class="dec-art">' +
      art +
      "</div>" +
      credit +
      actions +
      "</div>"
    );
  }
  function download(current) {
    if (hiddenCover(current)) return;
    let url = current.coverImage,
      remote = !!cdn(url),
      temporary = false;
    const a = document.createElement("a");
    if (!remote && !media(url)) {
      const palette = getComputedStyle(document.documentElement);
      const svg = artwork(current.coverStyle)
        .replace(
          /var\((--[a-z0-9-]+)\)/g,
          (m, c) => palette.getPropertyValue(c).trim() || "#aab9bc",
        )
        .replace(
          "<svg ",
          '<svg xmlns="http://www.w3.org/2000/svg" width="1800" height="345" ',
        );
      url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
      temporary = true;
    }
    if (remote) {
      trackDownload(readAttribution(current));
      const image = new Image();
      image.crossOrigin = "anonymous";
      image.referrerPolicy = "no-referrer";
      image.onload = async () => {
        try {
          const file = await encode(image, 2400, "image/jpeg");
          const local = URL.createObjectURL(file);
          a.href = local;
          a.download = "atlas-cover.jpg";
          a.click();
          setTimeout(() => URL.revokeObjectURL(local), 30000);
        } catch {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      };
      image.onerror = () => window.open(url, "_blank", "noopener,noreferrer");
      image.src = url;
      return;
    }
    a.href = url;
    a.download = temporary ? "atlas-cover.svg" : "";
    a.click();
    if (temporary) setTimeout(() => URL.revokeObjectURL(url), 30000);
  }
  function bindCover({ element, current, onPick, upload }) {
    if (!element) return;
    const picture = element.querySelector("img.art");
    if (picture) {
      const fallback = () => {
        if (picture.isConnected) {
          picture.parentElement.innerHTML = artwork("landscape");
          element.querySelector(".dec-credit")?.remove();
        }
      };
      picture.addEventListener("error", fallback, { once: true });
      if (picture.complete && !picture.naturalWidth) fallback();
    }
    if (!element.querySelector(".dec-controls")) return;
    const q = (k) => element.querySelector('[data-dec="' + k + '"]');
    q("change").onclick = () =>
      chooseCover({ current, onPick, upload, anchor: q("change"), element });
    if (!q("download")) return;
    q("download").onclick = () => download(current);
    q("position").onclick = () => reposition(element, current, onPick);
  }
  function reposition(element, current, onPick) {
    if (!element?.isConnected || element.classList.contains("dec-editing"))
      return;
    const art = element.querySelector(".dec-art");
    const controls = element.querySelector(".dec-controls");
    const saved = position(current.coverPosition);
    const bar = document.createElement("div");
    bar.className = "dec-bar";
    bar.innerHTML =
      '<input aria-label="' +
      html(tr("Position verticale")) +
      '" type="range" min="0" max="100" value="' +
      saved +
      '">' +
      control("cancel", tr("Annuler"), "close") +
      control("apply", tr("Enregistrer"), "tick");
    element.classList.add("dec-editing");
    element.append(bar);
    const range = bar.querySelector("input");
    let drag;
    const set = (n) => {
      range.value = position(n);
      element.style.setProperty("--dec-y", range.value + "%");
    };
    const end = (apply) => {
      art.onpointerdown =
        art.onpointermove =
        art.onpointerup =
        art.onpointercancel =
          null;
      bar.remove();
      element.classList.remove("dec-editing");
      if (apply) onPick({ coverPosition: +range.value });
      else set(saved);
      controls
        .querySelector('[data-dec="position"]')
        ?.focus({ preventScroll: true });
    };
    range.oninput = () => set(+range.value);
    art.onpointerdown = (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      drag = [e.clientY, +range.value, e.pointerId];
      art.setPointerCapture?.(e.pointerId);
    };
    art.onpointermove = (e) => {
      if (!drag || drag[2] !== e.pointerId) return;
      const image = art.querySelector("img");
      const h = image?.naturalWidth
        ? (image.naturalHeight * art.clientWidth) / image.naturalWidth
        : art.firstElementChild.clientHeight;
      set(
        drag[1] -
          ((e.clientY - drag[0]) * 100) / Math.max(42, h - art.clientHeight),
      );
    };
    art.onpointerup = art.onpointercancel = () => {
      drag = null;
    };
    bar.querySelector('[data-dec="cancel"]').onclick = () => end(false);
    bar.querySelector('[data-dec="apply"]').onclick = () => end(true);
    bar.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === "Escape" || (e.key === "Enter" && e.target === range)) {
        e.preventDefault();
        end(e.key === "Enter");
      }
    };
    range.focus({ preventScroll: true });
  }
  function encode(img, limit, mime = "image/png") {
    const canvas = document.createElement("canvas");
    const scale = Math.min(
      1,
      limit / Math.max(img.naturalWidth, img.naturalHeight),
    );
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
    return new Promise((resolve, reject) =>
      canvas.toBlob(
        (blob) =>
          blob
            ? resolve(blob)
            : reject(Error(tr("Format d’image non pris en charge."))),
        mime,
        0.92,
      ),
    );
  }
  function externalImage(address) {
    let url;
    try {
      url = new URL(address.trim());
    } catch {}
    if (
      !url ||
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.href.length > 3000
    )
      throw Error(tr("Collez une adresse d’image HTTPS valide."));
    return new Promise((resolve, reject) => {
      const img = new Image();
      const fail = () =>
        reject(
          Error(
            tr(
              "Import impossible depuis ce site. Téléchargez l’image puis importez le fichier.",
            ),
          ),
        );
      const timer = setTimeout(() => {
        img.src = "";
        fail();
      }, 14000);
      img.onload = () => {
        clearTimeout(timer);
        if (
          !img.naturalWidth ||
          img.naturalHeight * img.naturalWidth > 48000000
        )
          return fail();
        resolve(img);
      };
      img.onerror = () => {
        clearTimeout(timer);
        fail();
      };
      img.referrerPolicy = "no-referrer";
      img.crossOrigin = "anonymous";
      img.src = url.href;
    });
  }
  const chooseIcon = (opts) => open("icon", opts);
  const chooseCover = (opts) => open("cover", opts);
  let closeActive;
  function open(
    kind,
    { anchor, current, upload, onPick, element, nativeOnly = false },
  ) {
    closeActive?.();
    const icon = kind === "icon",
      dialog = document.createElement("dialog");
    dialog.className = "dec-menu ndb-overlay";
    dialog.setAttribute("aria-label", icon ? tr("Icône") : tr("Couverture"));
    const tabs = icon
      ? [
          ["icons", tr("Icônes")],
          ["emoji", tr("Émojis")],
        ]
      : [["gallery", tr("Galerie")]];
    if (!nativeOnly && upload)
      tabs.push(["upload", tr("Téléverser")], ["link", tr("Lien")]);
    if (!icon) tabs.push(["unsplash", "Unsplash"]);
    const canRemove = icon ? !nativeOnly && !!current : !!current?.cover;
    const showArtTools = !icon && !hiddenCover(current);
    const offerPosition = showArtTools && current?.cover && element?.isConnected;
    dialog.innerHTML =
      '<div class="dec-tabs">' +
      tabs
        .map(
          ([id, n]) =>
            '<button type="button" class="dec-tab" data-tab="' +
            id +
            '" aria-pressed="false">' +
            html(n) +
            "</button>",
        )
        .join("") +
      control("close", tr("Fermer"), "close", true) +
      '</div><div class="dec-content"></div><div class="dec-status" role="status"></div>' +
      (canRemove
        ? '<div class="dec-footer">' +
          (offerPosition
            ? control("position", tr("Repositionner"), "li:crosshair")
            : "") +
          (showArtTools
            ? control("download", tr("Télécharger"), "download", true)
            : "") +
          control("remove", tr("Retirer"), "trash") +
          "</div>"
        : "");
    const q = (s) => dialog.querySelector(s),
      get = (k) => q('[data-dec="' + k + '"]');
    const body = q(".dec-content"),
      status = q(".dec-status");
    const close = () => {
      if (closeActive !== close) return;
      closeActive = null;
      if (dialog.open) dialog.close();
      dialog.remove();
      window.removeEventListener("resize", place);
      if (anchor?.isConnected) anchor.focus({ preventScroll: true });
    };
    const pick = (value) => {
      if (closeActive !== close) return;
      close();
      onPick(value);
    };
    function place() {
      if (
        window.innerWidth <= 620 ||
        window.innerHeight <= 510 ||
        !anchor?.isConnected
      ) {
        dialog.style.removeProperty("inset");
        dialog.style.removeProperty("margin");
        return;
      }
      const r = anchor.getBoundingClientRect(),
        width = dialog.offsetWidth,
        height = dialog.offsetHeight;
      let top = r.bottom + 6;
      if (top + height > innerHeight - 8 && r.top > height + 8)
        top = r.top - height - 6;
      top = Math.max(8, Math.min(innerHeight - height - 8, top));
      const left = Math.max(8, Math.min(innerWidth - width - 8, r.left));
      dialog.style.margin = "0";
      dialog.style.inset = top + "px auto auto " + left + "px";
    }
    function asImage(url) {
      return icon
        ? url
        : {
            cover: true,
            coverImage: url,
            coverPhoto: "",
            coverStyle: "",
            coverPosition: 50,
          };
    }
    let busy = false;
    async function importFile(getFile) {
      if (busy) return;
      busy = true;
      dialog.setAttribute("aria-busy", "true");
      status.textContent = tr("Import de l’image…");
      body.inert = true;
      try {
        const file = await getFile();
        if (!file || !/^image\/(?:png|webp|jpeg|gif|avif)$/i.test(file.type))
          throw Error(tr("Format d’image non pris en charge."));
        if (!dialog.isConnected) return;
        const data = await upload(file);
        if (!media(data?.url))
          throw Error(tr("Format d’image non pris en charge."));
        pick(asImage(data.url));
      } catch (err) {
        status.textContent =
          err.message || tr("Format d’image non pris en charge.");
      } finally {
        body.inert = false;
        busy = false;
        dialog.removeAttribute("aria-busy");
        place();
      }
    }
    function libraryTab(emoji) {
      body.innerHTML =
        '<label class="dec-search">' +
        ico("search", 16) +
        '<input type="search" aria-label="' +
        html(tr("Rechercher")) +
        '" placeholder="' +
        html(
          emoji
            ? tr("Rechercher un groupe d’émojis")
            : tr("Rechercher une icône"),
        ) +
        '"></label><div class="dec-scroll"></div>';
      const input = q("input"),
        scroll = q(".dec-scroll");
      const groups = [];
      if (emoji) {
        for (const [head, icons] of Object.entries(atlasEmojiGroups)) {
          groups.push([
            texts(head),
            head,
            [...new Set(Array.from(icons.replaceAll("\uFE0F", "")))].map(
              (key) => [key, key, key],
            ),
          ]);
        }
      } else {
        groups.push([
          tr("Essentiels"),
          "essentials essentiels básicos",
          Object.keys(paths).map((key) => [
            key,
            tr(iconLabels[key]),
            key + " " + iconLabels[key],
          ]),
        ]);
        for (const [head, data] of Object.entries(atlasSymbolGroups)) {
          groups.push([
            texts(head),
            head,
            Object.entries(data).map(([k, [fr, es]]) => {
              const en = k.slice(3).replaceAll("-", " ");
              return [
                k,
                texts([en[0].toUpperCase() + en.slice(1), fr, es].join("|")),
                en + " " + fr + " " + es,
              ];
            }),
          ]);
        }
      }
      const all = new Map();
      for (const [name, keywords, items] of groups) {
        const section = document.createElement("section");
        const title = document.createElement("h4");
        title.textContent = name;
        section.append(title);
        const grid = document.createElement("div");
        grid.className = "dec-grid";
        const buttons = [];
        for (const [key, label, aliases] of items) {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.title = label;
          btn.setAttribute("aria-label", label);
          btn.setAttribute("aria-pressed", String(key === current));
          btn.innerHTML = ico(key, emoji ? 23 : 21);
          btn.onclick = () => pick(key);
          buttons.push([btn, norm(label + " " + aliases + " " + keywords)]);
          grid.append(btn);
        }
        section.append(grid);
        scroll.append(section);
        all.set(section, buttons);
      }
      input.oninput = () => {
        const words = norm(input.value).split(/\s+/);
        let count = 0;
        for (const [section, buttons] of all) {
          let n = 0;
          for (const [button, alias] of buttons) {
            button.hidden = !words.every((s) => alias.includes(s));
            if (!button.hidden) n++;
          }
          section.hidden = !n;
          count += n;
        }
        scroll.scrollTop = 0;
        status.textContent = count ? "" : tr("Aucun résultat");
      };
      input.onkeydown = (e) => {
        if ((e.key === "Enter" || e.key === "ArrowDown") && !e.isComposing) {
          e.preventDefault();
          const choice = scroll.querySelector("button:not([hidden])");
          if (e.key === "Enter") choice?.click();
          else choice?.focus();
        }
      };
      scroll.onkeydown = (e) => {
        if (
          ![
            "ArrowUp",
            "ArrowDown",
            "ArrowLeft",
            "ArrowRight",
            "Home",
            "End",
          ].includes(e.key)
        )
          return;
        e.preventDefault();
        const visible = [...scroll.querySelectorAll("button:not([hidden])")],
          i = visible.indexOf(e.target);
        const cols = Math.max(
          1,
          Math.round(
            ((e.target.parentElement?.clientWidth || 0) + 2) /
              ((e.target.offsetWidth || 1) + 2),
          ),
        );
        const next = {
          ArrowUp: i - cols,
          ArrowDown: i + cols,
          ArrowLeft: i - 1,
          ArrowRight: i + 1,
          Home: 0,
          End: visible.length - 1,
        }[e.key];
        if (next < 0) input.focus();
        else visible[Math.min(next, visible.length - 1)]?.focus();
      };
      if (!matchMedia("(pointer:coarse)").matches)
        input.focus({ preventScroll: true });
    }
    function photoTab() {
      const placeholder = tr("Rechercher des photos");
      body.innerHTML =
        '<form class="dec-photo-search" role="search">' +
        '<div class="dec-search">' +
        ico("search", 16) +
        '<input type="search" data-photo-query enterkeyhint="search" maxlength="100" autocomplete="off" placeholder="' +
        html(placeholder) +
        '" aria-label="' +
        html(placeholder) +
        '">' +
        '<button type="button" data-photo-clear hidden aria-label="' +
        html(tr("Effacer la recherche")) +
        '">' +
        ico("close", 15) +
        "</button></div>" +
        '<button type="submit" data-photo-submit>' +
        html(tr("Rechercher")) +
        "</button>" +
        '</form><div class="dec-photo-state" role="status" aria-live="polite"></div>' +
        '<div class="dec-scroll dec-photo-scroll"><div class="dec-photos"></div>' +
        '<button type="button" data-photo-more hidden>' +
        html(tr("Afficher plus de photos")) +
        "</button></div>" +
        '<div class="dec-photo-links"><a target="_blank" rel="noopener noreferrer" data-photo-site>' +
        html(tr("Ouvrir Unsplash")) +
        ico("li:external-link", 14) +
        "</a>" +
        '<button type="button" data-photo-paste>' +
        ico("link", 14) +
        html(tr("Coller un lien")) +
        "</button></div>";
      const form = q(".dec-photo-search"),
        input = q("[data-photo-query]"),
        clear = q("[data-photo-clear]"),
        submit = q("[data-photo-submit]"),
        grid = q(".dec-photos"),
        scroll = q(".dec-photo-scroll"),
        more = q("[data-photo-more]"),
        site = q("[data-photo-site]"),
        state = q(".dec-photo-state");
      let generation = 0,
        page = 0,
        localOnly = !photosHandler;
      const seen = new Set();
      function render(items, append = false) {
        if (!append) {
          seen.clear();
          grid.replaceChildren();
          scroll.scrollTop = 0;
        }
        const frag = document.createDocumentFragment();
        for (const photo of items) {
          const key = photo.id || photo.src;
          if (seen.has(key)) continue;
          seen.add(key);
          const item = document.createElement("div"),
            button = document.createElement("button"),
            thumbnail = document.createElement("img");
          button.type = "button";
          button.setAttribute(
            "aria-label",
            [photo.alt, photo.photographer].filter(Boolean).join(" · "),
          );
          button.setAttribute(
            "aria-pressed",
            String(!!current?.cover && current.coverImage === photo.src),
          );
          thumbnail.alt = photo.alt;
          thumbnail.loading = "lazy";
          thumbnail.decoding = "async";
          thumbnail.referrerPolicy = "no-referrer";
          thumbnail.onerror = () => {
            button.disabled = true;
            thumbnail.alt = tr("Image indisponible");
          };
          thumbnail.src = photo.thumb;
          button.append(thumbnail);
          button.onclick = () => {
            const cover = asImage(photo.src);
            if (photo.id) {
              cover.coverPhoto = JSON.stringify(attribution(photo));
              trackDownload(photo);
            }
            pick(cover);
          };
          item.append(button);
          if (photo.id) {
            const credit = document.createElement("span");
            credit.className = "dec-photo-by";
            credit.innerHTML = links(photo);
            item.append(credit);
          } else {
            const credit = document.createElement("a");
            credit.rel = "noopener noreferrer";
            credit.target = "_blank";
            credit.href = photo.link;
            credit.textContent = photo.photographer;
            item.append(credit);
          }
          frag.append(item);
        }
        grid.append(frag);
      }
      function loading(on) {
        grid.setAttribute("aria-busy", String(on));
        more.disabled = on;
        submit.disabled = on || !input.value.trim();
      }
      function local() {
        generation++;
        page = 0;
        loading(false);
        const query = input.value.trim();
        more.hidden = true;
        clear.hidden = !input.value;
        site.href = referral(
          "https://unsplash.com/" +
            (query ? "s/photos/" + encodeURIComponent(query) : ""),
          /^\//,
        );
        render(catalog(query));
        state.textContent = !query
          ? tr("Sélection Unsplash")
          : !seen.size
            ? tr("Aucun résultat dans la sélection.")
            : tr("Dans la sélection · {0}", seen.size);
      }
      async function search(next) {
        if (blocked()) return;
        const query = input.value.trim();
        if (!query) return local();
        if (localOnly || !photosHandler) return site.click();
        const token = ++generation;
        const active = () => token === generation && form.isConnected;
        loading(true);
        state.textContent = tr("Recherche sur Unsplash…");
        try {
          const response = await photosHandler({
            query,
            page: next,
            language: window.AtlasI18n.lang || "en",
          });
          if (!active()) return;
          if (response?.configured === false) {
            localOnly = true;
            externalMode();
            local();
            state.textContent = tr(
              "Sélection locale. Ouvrez Unsplash pour voir tous les résultats.",
            );
            return;
          }
          if (!response?.configured || !Array.isArray(response.items))
            throw Error();
          const photos = response.items.flatMap((item) => {
            const credit = attribution(item);
            const src = cdn(item?.src),
              thumb = cdn(item?.thumb);
            return credit && src && thumb ? [{ ...credit, src, thumb }] : [];
          });
          render(photos, next > 1);
          page = next;
          more.hidden = !response.more;
          state.textContent = seen.size
            ? tr("Résultats Unsplash · {0}", seen.size)
            : tr("Aucune photo trouvée. Essayez un autre mot.");
        } catch {
          if (!active()) return;
          state.textContent = tr(
            "Recherche indisponible. Réessayez ou ouvrez Unsplash.",
          );
        } finally {
          if (active()) {
            loading(false);
            place();
          }
        }
      }
      function externalMode() {
        submit.innerHTML = ico("li:external-link", 16);
        submit.title = tr("Ouvrir Unsplash");
        submit.setAttribute("aria-label", submit.title);
      }
      if (localOnly) externalMode();
      input.oninput = local;
      form.onsubmit = (e) => {
        e.preventDefault();
        search(1);
      };
      clear.onclick = () => {
        input.value = "";
        local();
        input.focus();
      };
      more.onclick = () => search(page + 1);
      q("[data-photo-paste]").onclick = () => show("link");
      local();
      if (!matchMedia("(pointer:coarse)").matches)
        input.focus({ preventScroll: true });
    }
    function show(id) {
      if (busy) return;
      status.textContent = "";
      dialog
        .querySelectorAll("[data-tab]")
        .forEach((b) =>
          b.setAttribute("aria-pressed", String(b.dataset.tab === id)),
        );
      body.replaceChildren();
      body.scrollTop = 0;
      dialog.dataset.tab = id;
      if ((id === "unsplash" || id === "link") && blocked()) {
        const info =
          imagePreference() === "locked"
            ? tr("L’administrateur a désactivé les images externes. Vous pouvez importer un fichier.")
            : tr("Les images externes sont bloquées. Pour utiliser Unsplash ou un lien, ouvrez Paramètres → Images externes.");
        body.innerHTML =
          '<p class="dec-tip" role="status">' + html(info) + "</p>" +
          (upload ? control("local", tr("Téléverser"), "li:upload") : "");
        if (upload) get("local").onclick = () => show("upload");
      } else if (id === "icons" || id === "emoji") libraryTab(id === "emoji");
      else if (id === "gallery") {
        const grid = document.createElement("div");
        grid.className = "cover-choices dec-gallery";
        for (const [style, label] of Object.entries(baseStyles)) {
          const b = document.createElement("button");
          b.type = "button";
          b.setAttribute(
            "aria-pressed",
            String(
              !!current?.cover &&
                !current.coverImage &&
                (current.coverStyle || "landscape") === style,
            ),
          );
          b.innerHTML = artwork(style) + "<span>" + html(tr(label)) + "</span>";
          b.onclick = () =>
            pick({
              cover: true,
              coverImage: "",
              coverPhoto: "",
              coverStyle: style,
              coverPosition: 50,
            });
          grid.append(b);
        }
        body.append(grid);
      } else if (id === "unsplash") {
        photoTab();
      } else if (id === "upload") {
        body.innerHTML =
          '<button type="button" class="dec-drop">' +
          ico("li:upload", 22) +
          "<strong>" +
          html(tr("Importer une image")) +
          "</strong><span>JPEG, PNG, GIF, WebP, AVIF · " +
          html(tr("25 Mo maximum")) +
          '</span></button><input type="file" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" hidden>';
        const file = q('input[type="file"]'),
          drop = q(".dec-drop");
        drop.onclick = () => file.click();
        file.onchange = () => {
          const image = file.files?.[0];
          file.value = "";
          if (image) importFile(() => image);
        };
        drop.ondragover = (e) => {
          e.preventDefault();
          drop.classList.add("dec-over");
        };
        drop.ondragleave = () => drop.classList.remove("dec-over");
        drop.ondrop = (e) => {
          e.preventDefault();
          e.stopPropagation();
          drop.classList.remove("dec-over");
          importFile(() => e.dataTransfer.files[0]);
        };
      } else {
        body.innerHTML =
          '<form class="dec-url"><input type="url" aria-label="' +
          html(tr("Adresse de l’image")) +
          '" maxlength="3000" required placeholder="https://…"><button type="submit">' +
          html(tr("Importer une image")) +
          '</button></form><p class="dec-tip">' +
          html(
            tr(
              upload
                ? "Une copie de l’image sera enregistrée dans cet espace."
                : "Collez l’adresse directe d’une image Unsplash.",
            ),
          ) +
          "</p>";
        const input = q("input");
        q("form").onsubmit = (e) => {
          e.preventDefault();
          if (!upload) {
            const url = cdn(input.value.trim());
            if (!url) {
              status.textContent = tr(
                "Collez l’adresse directe d’une image Unsplash.",
              );
              return;
            }
            return pick(asImage(url));
          }
          importFile(async () => {
            const img = await externalImage(input.value);
            const blob = await encode(
              img,
              icon ? 384 : 2560,
              icon ? "image/png" : "image/webp",
            );
            return new File(
              [blob],
              "atlas-" + (icon ? "icon" : "cover") + "." + blob.type.slice(6),
              { type: blob.type },
            );
          });
        };
        input.focus({ preventScroll: true });
      }
      place();
    }
    closeActive = close;
    dialog
      .querySelectorAll("[data-tab]")
      .forEach((b) => (b.onclick = () => show(b.dataset.tab)));
    get("close").onclick = close;
    if (canRemove)
      get("remove").onclick = () =>
        pick(
          icon
            ? ""
            : {
                cover: false,
                coverStyle: "",
                coverImage: "",
                coverPhoto: "",
                coverPosition: 50,
              },
        );
    if (offerPosition)
      get("position").onclick = () => {
        close();
        reposition(element, current, onPick);
      };
    if (get("download")) get("download").onclick = () => download(current);
    dialog.addEventListener("click", (ev) => {
      ev.stopPropagation();
      if (ev.target === dialog) {
        const r = dialog.getBoundingClientRect();
        if (
          ev.clientY < r.top ||
          ev.clientY > r.bottom ||
          ev.clientX < r.left ||
          ev.clientX > r.right
        )
          close();
      }
    });
    dialog.addEventListener("keydown", (ev) => ev.stopPropagation());
    dialog.addEventListener("cancel", (e) => {
      e.preventDefault();
      close();
    });
    dialog.addEventListener("close", close);
    document.body.append(dialog);
    dialog.showModal();
    window.addEventListener("resize", place);
    show(tabs[0][0]);
    return close;
  }
  window.AtlasDecoration = Object.freeze({
    setPhotos,
    chooseIcon,
    chooseCover,
    cover,
    bindCover,
    icon: ico,
    close: () => closeActive?.(),
  });
})();
