// Selections belong to the visible table. Styling travels with record and field IDs.
(() => {
  "use strict";
  function create(ctx) {
    const {
      el,
      opts,
      notify,
      draw,
      value,
      esc,
      fieldType,
      fieldName,
      iconButton,
      svg,
      tr,
      knownColor,
      colorChoices,
      back,
      paintMenu,
      closeMenu,
      popup,
      pop,
      schemaLocked,
    } = ctx;
    let active;
    function cleanup() {
      active?.dispose();
      active = null;
    }
    function attach(rows, keys) {
      cleanup();
      const table = el.querySelector(".tc-table");
      if (!table) return;
      const controller = new AbortController(),
        indexes = new Map(rows.map((r, i) => [r.id, i]));
      const on = (target, name, handler, capture = false) =>
        target.addEventListener(name, handler, {
          capture,
          signal: controller.signal,
        });
      const pos = (i, j) => i * keys.length + j;
      const coords = (n) => [Math.floor(n / keys.length), n % keys.length];
      const point = (target) => {
        const td = target?.closest?.("tr[data-row] > td");
        if (!td || !table.contains(td) || td.cellIndex >= keys.length) return;
        const i = indexes.get(td.parentNode.dataset.row);
        if (i != null) return [i, td.cellIndex];
      };
      let selected = new Set(),
        marked = new Set(),
        origin,
        headerOrigin,
        pendingMove,
        dock,
        drag,
        suppress = false,
        longTouch = false;
      const hasComment = !!opts.cellComment && opts.canComment !== false;
      const flag = (name, label, icon = name) =>
        iconButton(`data-ct="${name}"`, icon, label);
      const styleOf = (r, k) =>
        Object.hasOwn(r?.cellStyles || {}, k) ? r.cellStyles[k] || {} : {};
      const getStyle = (n) => {
        const [i, j] = coords(n);
        return styleOf(rows[i], keys[j]);
      };
      function classes(td, style) {
        const fg = knownColor(style.color),
          bg = knownColor(style.background);
        const remove = Array.from(td.classList).filter(
          (x) => x.startsWith("ct-font-") || x.startsWith("ct-bg-"),
        );
        if (remove.length) td.classList.remove(...remove);
        if (fg !== "default") td.classList.add("ct-font-tone", "ct-font-" + fg);
        if (bg !== "default") td.classList.add("ct-bg-" + bg);
        for (const styleName of ["bold", "italic", "underline", "strike"])
          td.classList.toggle(
            "ct-font-" + styleName,
            style[styleName] === true,
          );
      }
      function decorate(tr, style) {
        const i = indexes.get(tr.dataset?.row);
        if (i === undefined) return;
        const row = rows[i];
        for (let j = 0; j < keys.length; j++) {
          const td = tr.cells[j];
          if (!td) continue;
          if (style) classes(td, styleOf(row, keys[j]));
          const active = selected.has(pos(i, j));
          if (active !== td.classList.contains("ct-mark")) {
            td.classList.toggle("ct-mark", active);
            if (active) td.setAttribute("aria-selected", "true");
            else td.removeAttribute("aria-selected");
          }
        }
      }
      function sync(styled = false) {
        for (const tr of table.tBodies[0].rows) decorate(tr, styled);
        for (const th of table.tHead.rows[0].cells)
          th.classList.toggle("ct-whole", marked.has(th.dataset.tc));
        table.classList.toggle("ct-active", !!selected.size);
        if (!selected.size) {
          dock?.remove();
          dock = null;
          return;
        }
        if (!dock) {
          dock = document.createElement("div");
          dock.className = "ct-dock";
          dock.innerHTML = `<div class="ct-actions" role="group" aria-label="${esc(tr("Actions sur la sélection"))}">
      <span class="ct-count" aria-live="polite"></span>
      ${schemaLocked ? "" : flag("bold", tr("Gras")) + flag("italic", tr("Italique")) + flag("underline", tr("Souligné")) + flag("strike", tr("Barré")) + flag("paint", tr("Couleur du texte et du fond"), "color") + flag("erase", tr("Effacer la mise en forme"))}
      ${!schemaLocked ? flag("exchange", tr("Échanger les cellules"), "change") : ""}
      ${flag("copy", tr("Copier les cellules"))}
      ${writable() ? flag("paste", tr("Coller les cellules")) : ""}
      ${hasComment ? flag("comment", tr("Commenter la cellule"), "comments") : ""}
      ${flag("left", tr("Vers la gauche"), "back") + flag("right", tr("Vers la droite"))}
      ${flag("clear", tr("Désélectionner"), "close")}</div>`;
          dock.onclick = (e) => {
            const target = e.target.closest("[data-ct]");
            if (target) action(target.dataset.ct, target);
          };
          el.append(dock);
        }
        const count = marked.size
          ? tr("{0} col.", marked.size)
          : tr("{0} cel.", selected.size);
        dock.querySelector(".ct-count").textContent = pendingMove
          ? tr("Choisir la destination")
          : count;
        dock.classList.toggle("ct-moving", !!pendingMove);
        for (const button of dock.querySelectorAll("[data-ct]")) {
          const name = button.dataset.ct;
          if (name === "left" || name === "right")
            button.hidden = ![...marked].some((k) => k !== "title");
          if (name === "paste") button.hidden = !pasteAllowed();
          if (name === "comment") button.hidden = selected.size !== 1;
          if (name === "exchange") {
            const p = coords(selected.values().next().value);
            button.hidden =
              selected.size !== 1 ||
              !p[1] ||
              fieldType(keys[p[1]]) === "formula";
          }
          if (["bold", "italic", "underline", "strike"].includes(name))
            button.setAttribute(
              "aria-pressed",
              Array.from(selected).every((n) => getStyle(n)[name] === true),
            );
        }
      }
      function clear() {
        origin = headerOrigin = pendingMove = null;
        longTouch = false;
        marked.clear();
        if (selected.size) {
          selected.clear();
          sync();
        }
      }
      function box(a, b, initial = []) {
        const set = new Set(initial);
        for (let i = Math.min(a[0], b[0]); i <= Math.max(a[0], b[0]); i++)
          for (let j = Math.min(a[1], b[1]); j <= Math.max(a[1], b[1]); j++)
            set.add(pos(i, j));
        return set;
      }
      function select(point, options = {}) {
        if (!point) return;
        ctx.clearRows();
        marked.clear();
        headerOrigin = pendingMove = null;
        if (options.shiftKey && origin) {
          selected = box(
            origin,
            point,
            options.ctrlKey || options.metaKey ? selected : [],
          );
        } else {
          origin = point;
          const n = pos(...point);
          if (!options.ctrlKey && !options.metaKey) selected.clear();
          if (selected.has(n)) selected.delete(n);
          else selected.add(n);
        }
        sync();
      }
      function selectColumn(k, options = {}) {
        if (!rows.length || !keys.includes(k)) return;
        ctx.clearRows();
        const j = keys.indexOf(k);
        if (!options.ctrlKey && !options.metaKey && !longTouch) marked.clear();
        if (options.shiftKey && headerOrigin != null) {
          for (
            let n = Math.min(headerOrigin, j);
            n <= Math.max(headerOrigin, j);
            n++
          )
            marked.add(keys[n]);
        } else {
          headerOrigin = j;
          if (marked.has(k)) marked.delete(k);
          else marked.add(k);
        }
        origin = pendingMove = null;
        selected.clear();
        for (let i = 0; i < rows.length; i++)
          for (const key of marked) selected.add(pos(i, keys.indexOf(key)));
        longTouch =
          marked.size > 0 && window.matchMedia?.("(pointer:coarse)").matches;
        sync();
      }
      function selectRows(chosen) {
        ctx.clearRows();
        marked.clear();
        selected.clear();
        origin = pendingMove = headerOrigin = null;
        for (const row of chosen) {
          const i = indexes.get(row.id);
          if (i == null || row !== rows[i]) continue;
          for (let j = 0; j < keys.length; j++) selected.add(pos(i, j));
        }
        sync();
      }
      function current() {
        const valid = new Map(ctx.db.rows.map((r) => [r.id, r]));
        const all = new Set(["title", ...ctx.columns()]);
        return (
          active?.table === table &&
          table.isConnected &&
          selected.size > 0 &&
          Array.from(selected).every((n) => {
            const [i, j] = coords(n);
            return (
              all.has(keys[j]) &&
              rows[i] &&
              !rows[i].deleted &&
              valid.get(rows[i].id) === rows[i]
            );
          })
        );
      }
      function writeStyle(row, key, style) {
        const bag = { ...row.cellStyles };
        if (Object.keys(style).length)
          Object.defineProperty(bag, key, {
            value: style,
            enumerable: true,
            configurable: true,
            writable: true,
          });
        else delete bag[key];
        if (Object.keys(bag).length) row.cellStyles = bag;
        else delete row.cellStyles;
      }
      function format(name, v) {
        if (schemaLocked || !current()) return;
        if (!v && name !== "erase")
          v = !Array.from(selected).every((n) => getStyle(n)[name] === true);
        for (const n of selected) {
          const [i, j] = coords(n);
          const style = name === "erase" ? {} : { ...getStyle(n) };
          if (name !== "erase") {
            if (v === "default" || v === false) delete style[name];
            else style[name] = v;
          }
          writeStyle(rows[i], keys[j], style);
        }
        notify();
        sync(true);
      }
      async function comment(n) {
        if (!hasComment || n == null) return;
        const [i, j] = coords(n);
        closeMenu();
        if ((await opts.flush?.()) === false || active?.table !== table) return;
        return opts.cellComment(rows[i], keys[j], fieldName(keys[j]));
      }
      function paint(button) {
        if (schemaLocked) return;
        popup(button, "", true);
        const shade = (key) =>
          knownColor(getStyle(selected.values().next().value)[key]);
        const menu = () =>
          paintMenu(
            `<button data-tone="color">${svg("text")}<span>${tr("Couleur du texte")}</span>${svg("right")}</button><button data-tone="background">${svg("color")}<span>${tr("Arrière-plan")}</span>${svg("right")}</button>`,
            null,
            ({ tone }) => {
              if (!tone) return;
              paintMenu(
                back(
                  tone === "color"
                    ? tr("Couleur du texte")
                    : tr("Arrière-plan"),
                ) + colorChoices("ct-color", shade(tone)),
                menu,
                ({ ctColor }) => {
                  closeMenu();
                  format(tone, knownColor(ctColor));
                },
              );
            },
          );
        menu();
      }
      async function copy() {
        if (!current()) return;
        const lines = new Set(),
          cols = new Set();
        for (const n of selected) {
          const [i, j] = coords(n);
          lines.add(i);
          cols.add(j);
        }
        const sorted = (set) => [...set].sort((a, b) => a - b);
        const columns = sorted(cols);
        const tsv = sorted(lines)
          .map((i) =>
            columns
              .map((j) => {
                if (!selected.has(pos(i, j))) return "";
                const v = value(rows[i], keys[j]);
                let s = String(
                  Array.isArray(v) ? v.join(", ") : (v ?? ""),
                ).replace(/[\r\n\t]+/g, " ");
                if (typeof v !== "number" && /^\s*[=@+\-]/.test(s)) s = "'" + s;
                return s;
              })
              .join("\t"),
          )
          .join("\n");
        try {
          await navigator.clipboard.writeText(tsv);
          ctx.toast?.(tr("Cellules copiées"));
        } catch {
          ctx.toast?.(tr("Copie indisponible"));
        }
      }
      const writable = () => !ctx.ro && !opts.readonly;
      const pasteAllowed = () =>
        writable() &&
        Array.from(selected).every(
          (n) => fieldType(keys[coords(n)[1]]) !== "formula",
        );
      function pasteCells(source) {
        if (!writable() || !current()) return;
        const fail = (message) => ctx.toast?.(message);
        if (!source || !source.trim())
          return fail(tr("Aucune valeur à coller."));
        if (source.length > 1024 * 1024 || source.includes("\0"))
          return fail(tr("Collage trop volumineux"));
        if (!pasteAllowed())
          return fail(tr("Les formules sont en lecture seule."));
        const raw = source
          .replace(/^\uFEFF/, "")
          .replace(/\r\n?/g, "\n")
          .replace(/\n$/, "");
        const mismatch = tr(
          "La plage copiée ne correspond pas à la sélection.",
        );
        const lines = raw.split("\n");
        if (lines.length > 1000 || selected.size > 50000)
          return fail(tr("Collage trop volumineux"));
        // Preserve empty lines as offsets. Never shift later records into their
        // places, even when a spreadsheet includes a blank row.
        let cells;
        if (/[\n\t]/.test(raw) && /(^|[\n\t])"/.test(raw)) {
          try {
            const data = window.AtlasCSV.parse(raw, "\t", false);
            if (
              data.rows.length !== lines.length ||
              data.rows.some((r, i) => r.line !== i + 1)
            )
              return fail(mismatch);
            cells = data.rows.map((r) => r.cells);
          } catch {
            return fail(mismatch);
          }
        } else cells = lines.map((r) => r.split("\t"));
        const width = cells[0].length;
        if (width > 100 || cells.length * width > 50000)
          return fail(tr("Collage trop volumineux"));
        if (cells.some((r) => r.length !== width)) return fail(mismatch);
        const ids = [...selected].sort((a, b) => a - b);
        const [top, left] = coords(ids[0]);
        const scalar = width === 1 && cells.length === 1;
        const targets = [];
        if (scalar) {
          if (
            ids.length > 1000 ||
            cells[0][0].length * ids.length > 1024 * 1024
          )
            return fail(tr("Collage trop volumineux"));
          for (const id of ids) targets.push([...coords(id), cells[0][0]]);
        } else {
          if (top + cells.length > rows.length || left + width > keys.length)
            return fail(mismatch);
          if (ids.length > 1 && ids.length !== width * cells.length)
            return fail(mismatch);
          for (let y = 0; y < cells.length; y++)
            for (let x = 0; x < width; x++) {
              const i = top + y,
                j = left + x;
              if (ids.length > 1 && !selected.has(pos(i, j)))
                return fail(mismatch);
              targets.push([i, j, cells[y][x]]);
            }
        }
        // Validate the entire matrix against the current view before changing
        // any row. Paste never creates records, new choices or assignments by email.
        const live = new Map(ctx.db.rows.map((r) => [r.id, r]));
        const columns = new Set(["title", ...ctx.columns()]);
        const converters = new Map(),
          writes = [];
        for (const [i, j, rawCell] of targets) {
          const row = rows[i],
            key = keys[j],
            kind = fieldType(key);
          if (
            !row ||
            row.deleted ||
            live.get(row.id) !== row ||
            !columns.has(key) ||
            ctx.hidden.has(key) ||
            [
              "id",
              "constructor",
              "__proto__",
              "prototype",
              "cellStyles",
              "deleted",
              "notes",
              "notesHTML",
              "comments",
              "attachments",
            ].includes(key)
          )
            return fail(mismatch);
          if (kind === "formula")
            return fail(tr("Les formules sont en lecture seule."));
          const invalid = () =>
            fail(tr("Valeur incompatible avec {0}.", fieldName(key)));
          // Copy shields international phone numbers against spreadsheet
          // formula execution. Strip that prefix only for a typed phone field.
          const text =
            kind === "phone"
              ? rawCell.trim().replace(/^'(?=\+)/, "")
              : rawCell.trim();
          if (!text) continue;
          if (
            rawCell.length > 20000 ||
            (key === "title" && rawCell.length > 500)
          )
            return invalid();
          if (!converters.has(key))
            converters.set(key, window.AtlasCSV.converter(ctx, key));
          const val = converters.get(key)(kind === "text" ? rawCell : text);
          if (val === null) return invalid();
          if (
            kind === "person" &&
            !opts.members?.some((m) => (m.name || m) === val) &&
            !ctx.db.rows.some((r) => !r.deleted && r[key] === val)
          )
            return invalid();
          if (
            kind === "phone" &&
            (!/\d/.test(val) ||
              !/^\+?[\d ()\-.]{3,48}(?: ?(?:x|ext\.?) ?\d+)?$/i.test(val))
          )
            return invalid();
          if (JSON.stringify(row[key]) !== JSON.stringify(val))
            writes.push({ row, key, val });
        }
        if (!writes.length) return;
        for (const { row, key, val } of writes) row[key] = val;
        notify();
        draw();
        ctx.toast?.(tr("Cellules collées · {0}", writes.length));
      }
      async function pasteFromMenu() {
        if (!pasteAllowed() || !current()) return;
        const selection = [...selected];
        const same = () =>
          current() &&
          writable() &&
          selection.length === selected.size &&
          selection.every((n) => selected.has(n));
        let text;
        try {
          text = await navigator.clipboard.readText();
        } catch {
          if (!same()) return;
          // Mobile or privacy settings may require a native long-press paste.
          const dialog = document.createElement("dialog");
          dialog.className = "ct-paste";
          dialog.innerHTML =
            '<form method="dialog"><label>' +
            esc(tr("Coller les cellules")) +
            '<textarea required autofocus></textarea></label><div><button type="button" class="act">' +
            esc(tr("Annuler")) +
            '</button><button type="submit" class="act blue">' +
            esc(tr("Coller")) +
            "</button></div></form>";
          const field = dialog.querySelector("textarea");
          dialog.querySelector("button").onclick = () => dialog.close();
          dialog.querySelector("form").onsubmit = (e) => {
            e.preventDefault();
            dialog.close();
            if (same()) pasteCells(field.value);
          };
          dialog.onclose = () => dialog.remove();
          controller.signal.addEventListener("abort", () => dialog.remove(), {
            once: true,
          });
          el.append(dialog);
          dialog.showModal();
          field.focus();
          return;
        }
        if (same()) pasteCells(text);
      }
      on(document, "paste", (e) => {
        if (
          e.defaultPrevented ||
          !writable() ||
          !table.isConnected ||
          e.clipboardData?.files?.length ||
          e.target.closest?.(
            "input,textarea,select,dialog,[contenteditable=true],.ndb-pop",
          )
        )
          return;
        if (
          !table.contains(e.target) &&
          !dock?.contains(e.target) &&
          !(selected.size && e.target === document.body)
        )
          return;
        const p = point(e.target);
        if (!selected.size && (!p || !e.target.closest(".ndb-cell"))) return;
        const text = e.clipboardData?.getData("text/plain");
        if (!text) return;
        e.preventDefault();
        if (!selected.size) select(p);
        pasteCells(text);
      });
      function action(code, button) {
        if (code === "clear") {
          closeMenu();
          clear();
          return;
        }
        if (code === "exchange" && selected.size === 1 && !schemaLocked) {
          pendingMove = coords(selected.values().next().value);
          sync();
          return;
        }
        if (code === "copy") return copy();
        if (code === "paste") return pasteFromMenu();
        if (code === "paint") return paint(button);
        if (code === "comment" && selected.size === 1)
          return comment(selected.values().next().value);
        if (code === "left" || code === "right")
          return ctx.moveColumns([...marked], code === "left" ? -1 : 1);
        if (["bold", "italic", "underline", "strike", "erase"].includes(code))
          format(code);
      }
      function menu(td, event) {
        const p = point(td);
        if (!p) return;
        if (!selected.has(pos(...p))) select(p);
        const [i, j] = p;
        const key = keys[j];
        const trigger = td.querySelector(".ndb-cell") || td;
        popup(trigger, "", false, event);
        const item = (act, icon, label) =>
          `<button data-cell-action="${act}">${svg(icon)}<span>${esc(label)}</span></button>`;
        paintMenu(
          `<div class="ndb-caption">${esc(fieldName(key))}</div>` +
            item("peek", "peek", tr("Aperçu latéral")) +
            (hasComment
              ? item("comment", "comments", tr("Commenter la cellule"))
              : "") +
            (schemaLocked || !j || fieldType(key) === "formula"
              ? ""
              : item("exchange", "change", tr("Échanger les cellules"))) +
            item("copy", "copy", tr("Copier les cellules")) +
            (pasteAllowed()
              ? item("paste", "paste", tr("Coller les cellules"))
              : "") +
            ctx.divider +
            item("range", "range", tr("Sélection multiple")) +
            item("column", "table", tr("Sélectionner la colonne")) +
            item("row", "list", tr("Sélectionner la ligne")) +
            (schemaLocked
              ? ""
              : ctx.divider +
                item("paint", "color", tr("Couleur du texte et du fond")) +
                item("bold", "bold", tr("Gras")) +
                item("erase", "erase", tr("Effacer la mise en forme"))),
          null,
          ({ cellAction: a }) => {
            closeMenu();
            if (a === "peek") {
              clear();
              ctx.openRow(rows[i].id);
            } else if (a === "range") {
              longTouch = true;
              sync();
            } else if (a === "exchange") {
              select(p);
              action(a);
            } else if (a === "comment") comment(pos(...p));
            else if (a === "column") selectColumn(key);
            else if (a === "row") selectRows([rows[i]]);
            else action(a, trigger);
          },
        );
      }
      const actionLayer = document.createElement("span");
      actionLayer.className = "ct-extras";
      function hover(td) {
        const p = point(td);
        if (!p || drag?.moved) return;
        if (td.querySelector("input,textarea")) {
          actionLayer.remove();
          return;
        }
        const j = p[1];
        if (actionLayer.parentElement === td) return;
        const movable =
          !schemaLocked && fieldType(keys[j]) !== "formula" && j > 0;
        actionLayer.innerHTML =
          (movable ? flag("move", tr("Déplacer la cellule"), "grip") : "") +
          (hasComment
            ? flag("thread", tr("Commenter la cellule"), "comments")
            : "");
        if (actionLayer.childElementCount) td.append(actionLayer);
        else actionLayer.remove();
      }
      function hint(target) {
        const td = target.closest("td");
        if (!point(td)) {
          actionLayer.remove();
          return;
        }
        hover(td);
      }
      on(table, "pointerover", (e) => {
        if (e.pointerType !== "touch") hint(e.target);
      });
      on(table, "pointerleave", () => {
        if (!drag && !actionLayer.contains(document.activeElement))
          actionLayer.remove();
      });
      on(table, "focusin", (e) => hint(e.target));
      on(table, "focusout", (e) => {
        if (!e.relatedTarget?.closest?.("td")) actionLayer.remove();
      });
      function swap(from, dest) {
        if (schemaLocked || !from || !dest || pos(...from) === pos(...dest))
          return;
        const [i, j] = from,
          [h, k] = dest,
          first = keys[j],
          second = keys[k];
        const a = rows[i],
          b = rows[h];
        if (
          !a ||
          !b ||
          a.deleted ||
          b.deleted ||
          !ctx.db.rows.includes(a) ||
          !ctx.db.rows.includes(b)
        )
          return;
        const type = fieldType(first);
        // Swap values and their local styles only. Never copy a status into
        // an unrelated option set or drop a raw value into a computed field.
        if (
          !first ||
          !second ||
          !j ||
          !k ||
          fieldType(second) !== type ||
          type === "formula" ||
          (first !== second &&
            ["status", "select", "multi_select"].includes(type))
        ) {
          ctx.toast?.(tr("Choisissez une cellule de même type."));
          return;
        }
        const v = a[first],
          w = b[second],
          x = styleOf(a, first),
          y = styleOf(b, second);
        if (w === undefined) delete a[first];
        else a[first] = w;
        if (v === undefined) delete b[second];
        else b[second] = v;
        writeStyle(a, first, y);
        writeStyle(b, second, x);
        notify();
        draw();
      }
      function finish(cancel) {
        if (!drag) return;
        const done = drag;
        drag = null;
        clearTimeout(done.timer);
        table.classList.remove("ct-drag");
        done.mark?.classList.remove("ct-drop");
        if (done.moved) {
          suppress = true;
          setTimeout(() => {
            suppress = false;
          }, 0);
        }
        if (!cancel && done.moved && done.swap) swap(done.start, done.end);
      }
      on(table, "pointerdown", (e) => {
        if (
          e.button !== 0 ||
          e.isPrimary === false ||
          drag ||
          e.target.closest(
            "input,textarea,[data-handle],[data-ars-row],[data-ct=thread],.ndb-open",
          )
        )
          return;
        const p = point(e.target);
        if (!p) return;
        const swap = !!e.target.closest("[data-ct=move]");
        if (swap || e.shiftKey || e.ctrlKey || e.metaKey) e.preventDefault();
        const state = (drag = {
          start: p,
          end: p,
          id: e.pointerId,
          x: e.clientX,
          y: e.clientY,
          swap,
          moved: false,
          original: e.ctrlKey || e.metaKey ? new Set(selected) : new Set(),
        });
        if (e.pointerType === "touch") {
          state.timer = setTimeout(() => {
            if (state !== drag) return;
            longTouch = true;
            state.moved = true;
            select(p, { ctrlKey: true });
          }, 475);
        }
      });
      on(window, "pointermove", (e) => {
        if (!drag || e.pointerId !== drag.id) return;
        if (
          Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 5 &&
          !drag.moved
        )
          return;
        clearTimeout(drag.timer);
        if (e.pointerType === "touch" && !drag.moved) {
          finish(true);
          return;
        }
        const where =
          document.elementFromPoint?.(e.clientX, e.clientY) || e.target;
        const p = point(where);
        if (!p) {
          if (drag.swap) {
            drag.end = null;
            drag.mark?.classList.remove("ct-drop");
          }
          return;
        }
        if (drag.moved && drag.end && pos(...p) === pos(...drag.end)) return;
        drag.moved = true;
        table.classList.add("ct-drag");
        if (e.cancelable) e.preventDefault();
        drag.end = p;
        if (drag.swap) {
          drag.mark?.classList.remove("ct-drop");
          drag.mark = where.closest("td");
          drag.mark.classList.add("ct-drop");
        } else {
          ctx.clearRows();
          marked.clear();
          origin = drag.start;
          pendingMove = null;
          selected = box(origin, p, drag.original);
          sync();
        }
      });
      on(
        window,
        "pointerup",
        (e) => {
          if (drag?.id === e.pointerId) finish(false);
        },
        true,
      );
      on(window, "pointercancel", () => finish(true));
      on(window, "blur", () => finish(true));
      on(table, "contextmenu", (e) => {
        const td = e.target.closest("td");
        if (!point(td) || e.target.closest("input,textarea,[data-handle]"))
          return;
        actionLayer.remove();
        e.preventDefault();
        e.stopPropagation();
        finish(true);
        menu(td, e);
      });
      on(
        table,
        "click",
        (e) => {
          if (suppress) {
            e.preventDefault();
            e.stopPropagation();
            suppress = false;
            return;
          }
          const b = e.target.closest("[data-ct]");
          if (b) {
            const p = point(b);
            e.preventDefault();
            e.stopPropagation();
            if (!p) return;
            if (b.dataset.ct === "thread") comment(pos(...p));
            else if (b.dataset.ct === "move") select(p, { ctrlKey: true });
            return;
          }
          if (
            e.target.closest(
              "[data-ars-row],[data-handle],.ndb-open,input,textarea",
            )
          )
            return;
          const th = e.target.closest("th[data-tc]");
          if (th && longTouch && marked.size) {
            e.preventDefault();
            e.stopPropagation();
            selectColumn(th.dataset.tc, { ctrlKey: true });
            return;
          }
          const p = point(e.target);
          if (p && pendingMove) {
            e.preventDefault();
            e.stopPropagation();
            const from = pendingMove;
            clear();
            swap(from, p);
            return;
          }
          if (p && (e.ctrlKey || e.metaKey || e.shiftKey || longTouch)) {
            e.preventDefault();
            e.stopPropagation();
            select(p, longTouch ? { ctrlKey: true } : e);
            if (!selected.size) longTouch = false;
          } else if (!th) {
            if (selected.size) clear();
            if (p) origin = p;
          }
        },
        true,
      );
      on(
        el,
        "keydown",
        (e) => {
          if (
            e.defaultPrevented ||
            e.isComposing ||
            e.target.closest(
              "input,textarea,dialog,.ndb-pop,select,[contenteditable=true]",
            )
          )
            return;
          const p = point(e.target);
          const mod = e.ctrlKey || e.metaKey;
          if (p && pendingMove && e.key === "Enter") {
            e.preventDefault();
            e.stopPropagation();
            const from = pendingMove;
            clear();
            swap(from, p);
            return;
          }
          if (
            p &&
            ((e.shiftKey && e.key === "F10") || e.key === "ContextMenu")
          ) {
            e.preventDefault();
            e.stopPropagation();
            menu(e.target.closest("td"));
            return;
          }
          if (p && mod && e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            selectColumn(keys[p[1]], e);
            return;
          }
          if (p && e.shiftKey && e.key.startsWith("Arrow")) {
            const dest = ctx.nextCell(e.target, e.key);
            if (!dest) return;
            e.preventDefault();
            e.stopPropagation();
            origin ??= p;
            select(point(dest), { shiftKey: true });
            ctx.focusCell(dest);
            return;
          }
          if (
            !selected.size &&
            p &&
            mod &&
            e.key.toLowerCase() === "c" &&
            e.target.closest(".ndb-cell")
          )
            select(p);
          if (!selected.size) return;
          const key = e.key.toLowerCase();
          if (key === "escape" && !pop.matches(":popover-open")) {
            e.preventDefault();
            e.stopPropagation();
            clear();
          } else if (mod && ["b", "i", "u", "c"].includes(key)) {
            e.preventDefault();
            e.stopPropagation();
            action({ b: "bold", i: "italic", u: "underline", c: "copy" }[key]);
          }
        },
        true,
      );
      on(
        document,
        "pointerdown",
        (e) => {
          if (selected.size && !el.contains(e.target)) clear();
        },
        true,
      );
      for (const row of table.tBodies[0].rows)
        if (rows[indexes.get(row.dataset.row)]?.cellStyles) decorate(row, true);
      const observer = new MutationObserver((records) => {
        for (const r of records)
          for (const tr of r.addedNodes) decorate(tr, true);
      });
      observer.observe(table.tBodies[0], { childList: true });
      active = {
        table,
        clear,
        selectColumn,
        selectRows,
        markedColumns: () => [...marked],
        dispose() {
          finish(true);
          controller.abort();
          observer.disconnect();
          dock?.remove();
          actionLayer.remove();
        },
      };
    }
    return {
      attach,
      cleanup,
      clear: () => active?.clear(),
      selectColumn: (...args) => active?.selectColumn(...args),
      selectRows: (rows) => active?.selectRows(rows),
      markedColumns: () => active?.markedColumns() || [],
    };
  }
  window.AtlasCellTools = Object.freeze({ create });
})();
