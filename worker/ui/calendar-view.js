// Use civil days for layout and offsets. Moving an event by one day around a
// daylight saving change must preserve the stored local clock and its range.
(() => {
  "use strict";
  const DAY = 86400000;
  const day = (year, month, date) => Date.UTC(year, month, date) / DAY;
  const min = day(1000, 0, 1),
    max = day(9999, 11, 31);
  const iso = (n) => new Date(n * DAY).toISOString().slice(0, 10);
  const today = () => {
    const now = new Date();
    return day(now.getFullYear(), now.getMonth(), now.getDate());
  };
  function point(value) {
    const match =
      /^([1-9]\d{3})-(\d\d)-(\d\d)(?:[T ]((?:[01]\d|2[0-3]):[0-5]\d)(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):?[0-5]\d)?)?$/.exec(
        value,
      );
    if (!match) return null;
    const n = day(+match[1], +match[2] - 1, +match[3]);
    if (iso(n) !== value.slice(0, 10)) return null;
    return { n, time: match[4] || "", suffix: value.slice(10) };
  }
  function parse(value) {
    if (typeof value !== "string" || !value || value.length > 100) return null;
    const parts = value.split("/");
    if (parts.length > 2) return null;
    const start = point(parts[0]),
      end = parts.length === 2 ? point(parts[1]) : start;
    if (
      !start ||
      !end ||
      start.n > end.n ||
      (start.n === end.n && start.time && end.time && start.time > end.time)
    )
      return null;
    return { start, end, range: parts.length === 2 };
  }
  function shift(value, origin, destination) {
    const target = point(destination);
    if (!target) return null;
    if (value == null || value === "") return iso(target.n);
    const interval = parse(value),
      anchor = point(origin);
    if (
      !interval ||
      !anchor ||
      anchor.n < interval.start.n ||
      anchor.n > interval.end.n
    )
      return null;
    const delta = target.n - anchor.n;
    if (interval.start.n + delta < min || interval.end.n + delta > max)
      return null;
    const format = (p) => iso(p.n + delta) + p.suffix;
    return (
      format(interval.start) +
      (interval.range ? "/" + format(interval.end) : "")
    );
  }
  function ordered(rows, key) {
    return rows
      .map((row) => ({ row, span: parse(row[key]) }))
      .sort((a, b) => {
        if (!a.span || !b.span) return Number(!!b.span) - Number(!!a.span);
        const x = a.span.start,
          y = b.span.start;
        return x.n - y.n || (x.time < y.time ? -1 : x.time > y.time ? 1 : 0);
      });
  }
  function create(ctx) {
    const {
      el,
      db,
      esc,
      tr,
      svg,
      locale,
      columns,
      fieldName,
      fieldType,
      display,
      ro,
      draw,
      notify,
    } = ctx;
    const fmt = (options) =>
      new Intl.DateTimeFormat(locale, { timeZone: "UTC", ...options });
    const monthFormat = fmt({ month: "long", year: "numeric" });
    const weekday = fmt({ weekday: "short" });
    const shortMonth = fmt({ month: "short" });
    const dateFormat = fmt({
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
    });
    const compact = fmt({ day: "numeric", month: "short" });
    const full = (n) => dateFormat.format(n * DAY);
    const dateKeys = () =>
      columns().filter(
        (k) =>
          ["date", "datetime"].includes(fieldType(k)) &&
          ![
            "__proto__",
            "constructor",
            "prototype",
            "id",
            "title",
            "notesHTML",
          ].includes(k),
      );
    const key = () => {
      const keys = dateKeys();
      return keys.includes(db.calendarField)
        ? db.calendarField
        : keys.find((k) => !ctx.hidden?.has(k)) || "due";
    };
    const weekStart = () => (db.calendarWeekStart === 0 ? 0 : 1);
    let active = today(),
      expanded = false,
      inbox = false,
      limit = 50;
    let rows = [],
      listeners,
      dragging = null,
      highlight;
    const selected = () => ({ key: key(), iso: inbox ? "" : iso(active) });
    const order = (source = ctx.visible?.() || rows) =>
      ordered(source, key()).map((e) => e.row);
    function settings() {
      return ctx.navItem(
        "data-calendar-settings",
        "calendar",
        tr("Options du calendrier"),
        esc(fieldName(key())),
      );
    }
    function settingsMenu(parent) {
      const chosen = key();
      ctx.paintMenu(
        (parent ? ctx.back(tr("Options du calendrier")) : "") +
          `<div class="ndb-caption">${esc(tr("Propriété de date"))}</div>` +
          ctx.chooser(
            tr("Propriété de date"),
            "ac-field",
            dateKeys().map((k) => [
              k,
              fieldName(k),
              ctx.typeIcon(fieldType(k)),
            ]),
            chosen,
          ) +
          ctx.divider +
          `<div class="ndb-caption">${esc(tr("Premier jour de la semaine"))}</div>` +
          ctx.chooser(
            tr("Premier jour de la semaine"),
            "ac-week",
            [
              ["1", tr("Lundi")],
              ["0", tr("Dimanche")],
            ],
            String(weekStart()),
          ),
        parent,
        (d) => {
          if (d.acField && dateKeys().includes(d.acField))
            db.calendarField = d.acField;
          else if (["0", "1"].includes(d.acWeek))
            db.calendarWeekStart = Number(d.acWeek);
          else return;
          ctx.closeMenu();
          if (!ro && !ctx.schemaLocked && !ctx.isLocal()) notify();
          draw();
        },
      );
    }
    function clock(span, detail) {
      if (!span) return "";
      const { start, end } = span;
      if (start.n === end.n)
        return (
          start.time +
            (end.time && end.time !== start.time ? "–" + end.time : "") ||
          (detail ? tr("Toute la journée") : "")
        );
      if (!detail) return start.time;
      const label = (p) =>
        compact.format(p.n * DAY) + (p.time ? " " + p.time : "");
      return label(start) + " – " + label(end);
    }
    const tone = (row) =>
      esc(
        ctx.tone?.(ctx.value?.(row, "status") ?? row.status, "status") ||
          "ndb-tint-default",
      );
    function card({ row, span }, n, detail = false) {
      const name =
        (row.emoji ? row.emoji + " " : "") +
        (display(row.title) || tr("Sans titre"));
      const time =
        !span && row[key()] ? tr("Date invalide") : clock(span, detail);
      const label = time ? time + " · " + name : name;
      const draggable = !ro && (span || !row[key()]);
      const snippet = detail
        ? String(ctx.bodyText?.(row) || "")
            .trim()
            .slice(0, 160)
        : "";
      const flags =
        span && span.end.n > span.start.n && !detail
          ? (span.start.n < n ? " ac-continued" : "") +
            (span.end.n > n ? " ac-continues" : "")
          : "";
      return `<button type="button" class="ac-event${detail ? " ac-line" : ""} ${esc(ctx.rowClass?.(row) || "")}${flags}" data-ac-record="${esc(row.id)}" data-ac-origin="${span ? iso(n) : ""}" aria-label="${esc(label)}" title="${esc(label)}" aria-haspopup="dialog" draggable="${!!draggable}">
        <i class="ac-marker ${tone(row)}" aria-hidden="true"></i>
        ${time ? `<time>${esc(time)}</time>` : ""}<span><b>${esc(name)}</b>${snippet ? `<small>${esc(snippet)}</small>` : ""}</span></button>`;
    }
    function add(n) {
      return ro
        ? ""
        : ctx.iconButton(
            `data-ac-new="${iso(n)}" class="ac-new"`,
            "plus",
            tr("Ajouter le {0}", full(n)),
          );
    }
    function panel(entries, undated = false) {
      const title = undated ? tr("Sans date") : full(active);
      return `<div class="ac-panel${undated ? " ac-unscheduled" : expanded ? " ac-expanded" : ""}">
        <div class="ac-panel-head"><strong>${esc(title)}</strong><small>${entries.length}</small>
        ${undated ? "" : add(active)}
        ${ctx.iconButton('data-ac-close class="ac-close"', "close", tr("Fermer"))}</div>
        <div class="ac-agenda">${
          entries
            .slice(0, limit)
            .map((entry) => card(entry, active, true))
            .join("") || `<p>${esc(tr("Aucune fiche prévue ce jour."))}</p>`
        }
        ${entries.length > limit ? `<button type="button" data-ac-more>${esc(tr("Afficher davantage de fiches"))}</button>` : ""}</div></div>`;
    }
    function cell(n, entries, month, current) {
      if (n < min || n > max) return '<div class="ac-cell ac-out"></div>';
      const label = full(n),
        date = iso(n),
        off = new Date(n * DAY).getUTCMonth() !== month;
      const marks = entries
        .slice(0, 3)
        .map(({ row }) => `<i class="${tone(row)}"></i>`)
        .join("");
      const count = entries.length;
      return `<div class="ac-cell${off ? " ac-out" : ""}${n === active && !inbox ? " ac-selected" : ""}${n === current ? " ac-today" : ""}" data-ac-date="${date}">
        <div class="ac-top">
        <button type="button" class="ac-day" data-ac-day="${date}" aria-label="${esc(label + " · " + count)}" aria-pressed="${n === active && !inbox}" ${n === current ? 'aria-current="date"' : ""} tabindex="${n === active ? 0 : -1}">
          <span>${Number(date.slice(-2))}</span><span class="ac-dots" aria-hidden="true">${marks}</span></button>${add(n)}</div>
        <div class="ac-stack">${entries
          .slice(0, 3)
          .map((e) => card(e, n))
          .join("")}
        ${count > 3 ? `<button type="button" data-ac-overflow="${date}">${esc(tr("+ {0} de plus", count - 3))}</button>` : ""}</div></div>`;
    }
    function render(source) {
      rows = source;
      const current = today(),
        cursor = new Date(active * DAY),
        year = cursor.getUTCFullYear(),
        month = cursor.getUTCMonth();
      const first = day(year, month, 1),
        after = day(year, month + 1, 1);
      const start =
        first - ((new Date(first * DAY).getUTCDay() + 7 - weekStart()) % 7);
      const length = Math.max(35, Math.ceil((after - start) / 7) * 7);
      const buckets = Array.from({ length }, () => []);
      const k = key(),
        undated = [];
      let previous,
        next,
        hasEvents = false;
      for (const entry of ordered(source, k)) {
        if (!entry.span) {
          undated.push(entry);
          continue;
        }
        const a = entry.span.start.n,
          b = entry.span.end.n;
        if (b < first) previous = Math.max(previous ?? b, b);
        else if (a >= after) next ??= a;
        else hasEvents = true;
        // Bound every range to this month grid, even for long-running records.
        for (
          let n = Math.max(a, start);
          n <= Math.min(b, start + length - 1);
          n++
        )
          buckets[n - start].push(entry);
      }
      if (!undated.length) inbox = false;
      const nearest =
        next == null || (previous != null && first - previous < next - after)
          ? previous
          : next;
      const jump =
        !hasEvents && nearest != null
          ? `<button type="button" class="ac-jump" data-ac-jump="${iso(nearest)}">${svg(nearest < first ? "back" : "right")}${esc(tr("Aller au {0}", full(nearest)))}</button>`
          : "";
      const monthName = monthFormat.format(active * DAY);
      const nav = (delta, icon, name, disabled) =>
        ctx.iconButton(
          `data-ac-nav="${delta}"${disabled ? " disabled" : ""}`,
          icon,
          name,
        );
      let result = `<section class="atlas-calendar" aria-label="${esc(tr("Calendrier"))}">
        <div class="ac-toolbar">
          <button type="button" class="ac-switch-month" data-ac-months aria-haspopup="true" aria-expanded="false" title="${esc(tr("Choisir le mois"))}"><strong aria-live="polite">${esc(monthName)}</strong>${svg("down")}</button>
          <div class="ac-meta">
          <button type="button" data-ac-settings aria-haspopup="true" aria-expanded="false">${svg("calendar")}<span>${esc(fieldName(k))}</span>${svg("down")}</button>
          ${undated.length ? `<button type="button" data-ac-inbox aria-pressed="${inbox}">${esc(tr("Sans date"))}<small>${undated.length}</small></button>` : ""}
          </div><div class="ac-nav">${nav(-1, "back", tr("Mois précédent"), first <= min)}<button type="button" data-ac-nav="0">${esc(tr("Aujourd’hui"))}</button>${nav(1, "right", tr("Mois suivant"), after > max)}</div>
        </div>${inbox ? panel(undated, true) : ""}${jump}
        <div class="ac-grid">${buckets
          .slice(0, 7)
          .map(
            (_, i) =>
              `<div class="ac-weekday">${esc(weekday.format((start + i) * DAY))}</div>`,
          )
          .join("")}`;
      for (let i = 0; i < length; i++) {
        result += cell(start + i, buckets[i], month, current);
        if (
          i % 7 === 6 &&
          active <= start + i &&
          active > start + i - 7 &&
          !inbox
        )
          result += panel(buckets[active - start]);
      }
      return result + "</div></section>";
    }

    function clearTarget() {
      highlight?.classList.remove("ac-drop");
      highlight = null;
    }
    function cleanup() {
      listeners?.abort();
      listeners = null;
      rows = [];
      dragging = null;
      clearTarget();
    }
    function attach(source) {
      cleanup();
      const root = el.querySelector(".atlas-calendar");
      if (!root) return;
      rows = source;
      listeners = new AbortController();
      const on = (type, callback) =>
        root.addEventListener(type, callback, { signal: listeners.signal });
      const focus = (selector) =>
        el
          .querySelector(".atlas-calendar " + selector)
          ?.focus({ preventScroll: true });
      const choose = (n, show, selector) => {
        if (n == null || n < min || n > max) return;
        active = n;
        expanded = show;
        inbox = false;
        limit = 50;
        draw();
        if (selector) focus(selector);
      };
      const move = (delta) => {
        if (!delta) return today();
        const d = new Date(active * DAY);
        const y = d.getUTCFullYear(),
          m = d.getUTCMonth() + delta;
        return Math.min(day(y, m, d.getUTCDate()), day(y, m + 1, 1) - 1);
      };
      function monthMenu(year) {
        const selectedDate = new Date(active * DAY);
        const previous = ctx.iconButton(
          'data-ac-year="-1"' + (year === 1000 ? " disabled" : ""),
          "back",
          tr("Année précédente"),
        );
        const next = ctx.iconButton(
          'data-ac-year="1"' + (year === 9999 ? " disabled" : ""),
          "right",
          tr("Année suivante"),
        );
        const choices = Array.from({ length: 12 }, (_, month) => {
          const current =
            selectedDate.getUTCFullYear() === year &&
            selectedDate.getUTCMonth() === month;
          return `<button type="button" data-ac-month="${month}" aria-pressed="${current}">${esc(shortMonth.format(day(year, month, 1) * DAY))}</button>`;
        });
        ctx.paintMenu(
          `<div class="ac-year">${previous}<strong>${year}</strong>${next}</div><div class="ac-months">${choices.join("")}</div>`,
          null,
          (data) => {
            if (data.acYear) {
              const nextYear = year + Number(data.acYear);
              if (nextYear >= 1000 && nextYear <= 9999) monthMenu(nextYear);
            } else if ("acMonth" in data) {
              ctx.closeMenu();
              const month = Number(data.acMonth);
              const n = Math.min(
                day(year, month, selectedDate.getUTCDate()),
                day(year, month + 1, 1) - 1,
              );
              choose(n, false, "[data-ac-months]");
            }
          },
        );
      }
      on("click", (e) => {
        const button = e.target.closest("button");
        const cell = e.target.closest("[data-ac-date]");
        if (!button && !cell) return;
        e.stopPropagation();
        const d = button?.dataset || {};
        if ("acRecord" in d) {
          if (rows.some((r) => String(r.id) === d.acRecord))
            ctx.openRow(d.acRecord);
        } else if ("acNew" in d) {
          if (!ro && point(d.acNew)) {
            active = point(d.acNew).n;
            inbox = false;
            ctx.addDated(key(), d.acNew);
          }
        } else if ("acMonths" in d) {
          ctx.popup(button, "");
          monthMenu(new Date(active * DAY).getUTCFullYear());
        } else if ("acSettings" in d) {
          ctx.popup(button, "", true);
          settingsMenu(null);
        } else if ("acInbox" in d || "acClose" in d) {
          inbox = "acInbox" in d && !inbox;
          expanded = false;
          limit = 50;
          draw();
          focus(
            "acInbox" in d ? "[data-ac-inbox]" : '[data-ac-day][tabindex="0"]',
          );
        } else if ("acMore" in d) {
          const top = button.closest(".ac-agenda").scrollTop;
          limit += 50;
          draw();
          const agenda = el.querySelector(".atlas-calendar .ac-agenda");
          if (agenda) agenda.scrollTop = top;
          focus("[data-ac-more]");
        } else if ("acNav" in d) {
          const delta = Number(d.acNav);
          choose(move(delta), false, `[data-ac-nav="${delta}"]`);
        } else {
          const n = point(d.acJump || d.acOverflow || cell?.dataset.acDate)?.n;
          const show =
            !!d.acOverflow || !!d.acJump || n !== active || !expanded;
          choose(n, show, '[data-ac-day][tabindex="0"]');
        }
      });
      on("keydown", (e) => {
        const button = e.target.closest("[data-ac-day]");
        if (!button) return;
        const offsets = {
          ArrowLeft: -1,
          ArrowRight: 1,
          ArrowUp: -7,
          ArrowDown: 7,
        };
        let n;
        if (Object.hasOwn(offsets, e.key)) n = active + offsets[e.key];
        else if (e.key === "PageUp" || e.key === "PageDown")
          n = move(e.key === "PageUp" ? -1 : 1);
        else if (e.key === "Home" || e.key === "End") {
          const d = (new Date(active * DAY).getUTCDay() + 7 - weekStart()) % 7;
          n = active - d + (e.key === "End" ? 6 : 0);
        } else return;
        e.preventDefault();
        e.stopPropagation();
        choose(n, expanded, '[data-ac-day][tabindex="0"]');
      });
      if (ro) return;
      on("dragstart", (e) => {
        const item = e.target.closest('[data-ac-record][draggable="true"]');
        if (!item || !e.dataTransfer) return;
        e.stopPropagation();
        const row = rows.find((r) => String(r.id) === item.dataset.acRecord);
        if (!row) return;
        const k = key();
        dragging = { row, k, value: row[k], origin: item.dataset.acOrigin };
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-atlas-calendar", "record");
      });
      on("dragover", (e) => {
        if (!dragging) return;
        e.stopPropagation();
        const target = e.target.closest("[data-ac-date]");
        if (target !== highlight) {
          clearTarget();
          highlight = target;
          highlight?.classList.add("ac-drop");
        }
        if (!target) return;
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
      });
      on("dragleave", (e) => {
        if (!highlight?.contains(e.relatedTarget)) clearTarget();
      });
      on("dragend", () => {
        dragging = null;
        clearTarget();
      });
      on("drop", (e) => {
        e.preventDefault();
        e.stopPropagation();
        const target = e.target.closest("[data-ac-date]");
        clearTarget();
        const payload = dragging;
        dragging = null;
        if (!target || !payload || ctx.ro || db.view !== "calendar") return;
        const { row, k, value, origin } = payload;
        if (!db.rows.includes(row) || row[k] !== value || key() !== k) return;
        const next = shift(value, origin, target.dataset.acDate);
        if (!next || next === value) return;
        row[k] = next;
        active = point(target.dataset.acDate).n;
        expanded = false;
        inbox = false;
        limit = 50;
        notify();
        draw();
      });
    }
    return { render, attach, cleanup, order, settings, settingsMenu, selected };
  }
  window.AtlasCalendar = Object.freeze({ create, parse, shift });
})();
