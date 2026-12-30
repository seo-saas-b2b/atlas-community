// Selection is scoped to the current filtered view, not just its mounted rows.
// Nothing is written until the user applies a value or confirms deletion.
(() => {
  "use strict";
  const lists = new Set([
    "select",
    "multi_select",
    "status",
    "person",
    "date",
    "datetime",
  ]);
  const inputs = new Set(["text", "number", "email", "phone", "url"]);
  const protectedKeys = new Set([
    "id",
    "title",
    "notes",
    "notesHTML",
    "notionMedia",
    "deleted",
    "attachments",
    "comments",
    "cellStyles",
    "icon",
    "coverImage",
    "coverStyle",
    "recordSupplement",
    "prototype",
    "constructor",
    "__proto__",
  ]);
  function create(ctx) {
    const {
      el,
      db,
      opts,
      ro,
      schemaLocked,
      columns,
      field,
      fieldType,
      fieldName,
      typeIcon,
      display,
      esc,
      svg,
      tr,
      notify,
      draw,
      popup,
      paintMenu,
      closeMenu,
      back,
      divider,
      iconButton,
      pop,
      splitValues,
      filled,
    } = ctx;
    const selected = new Set();
    let rows = [],
      index = new Map(),
      last = null,
      listeners,
      dock,
      pickerClose;
    const selectedRows = () => rows.filter((r) => selected.has(r.id));
    const label = () =>
      tr(
        selected.size === 1 ? "{0} sélectionnée" : "{0} sélectionnées",
        selected.size,
      );
    const slot = (r) => {
      if (!r.id || r.deleted) return "";
      const name = tr(
        "Sélectionner la fiche {0}",
        display(r.title) || tr("Sans titre"),
      );
      return `<button type="button" class="ars-select" data-ars-row="${esc(r.id)}" role="checkbox" aria-label="${esc(name)}" title="${esc(name)}" aria-checked="${selected.has(r.id)}"><span>${svg("check")}</span></button>`;
    };
    function cleanup() {
      listeners?.abort();
      listeners = null;
      rows = [];
      index.clear();
      selected.clear();
      last = null;
      pickerClose?.();
      pickerClose = null;
      if (dock?.querySelector('[aria-expanded="true"]')) closeMenu();
      dock?.remove();
      dock = null;
      el.classList.remove("ars-active");
    }
    function sync() {
      const n = selected.size;
      if (n) ctx.onSelect?.();
      el.classList.toggle("ars-active", !!n);
      for (const check of el.querySelectorAll("tbody [data-ars-row]")) {
        const value = String(selected.has(check.dataset.arsRow));
        if (check.getAttribute("aria-checked") !== value)
          check.setAttribute("aria-checked", value);
      }
      if (!n) {
        dock?.remove();
        dock = null;
        last = null;
        return;
      }
      if (!dock) {
        dock = document.createElement("div");
        dock.className = "ars-dock";
        dock.innerHTML = `<div class="ars-actions" role="group" aria-label="${esc(tr("Actions sur la sélection"))}">
         <button type="button" role="checkbox" data-ars-all><span class="ars-all-box">${svg("check")}</span><span class="ars-count" aria-live="polite"></span></button>
         ${ro ? "" : iconButton('data-ars-edit aria-haspopup="dialog"', "edit", tr("Modifier une propriété"))}
         ${!schemaLocked && ctx.formatRows ? iconButton("data-ars-format", "color", tr("Mettre en forme les cellules")) : ""}
         ${iconButton("data-ars-copy", "copy", tr("Copier les titres"))}
         ${schemaLocked || ro ? "" : iconButton('data-ars-delete aria-haspopup="dialog"', "trash", tr("Supprimer la sélection"))}
         ${iconButton("data-ars-clear", "close", tr("Désélectionner"))}
        </div>`;
        el.append(dock);
      }
      const all = dock.querySelector("[data-ars-all]"),
        isAll = n === rows.length;
      const title = isAll
        ? tr("Désélectionner")
        : tr("Sélectionner les {0} résultats", rows.length);
      all.title = title;
      all.setAttribute("aria-label", title);
      all.setAttribute("aria-checked", isAll ? "true" : "mixed");
      all.querySelector(".ars-count").textContent = label();
    }
    function select(id, range) {
      if (!index.has(id)) return;
      const start = range && index.has(last) ? index.get(last) : index.get(id);
      const end = index.get(id);
      const turnOn = !selected.has(id) || range;
      for (let pos = Math.min(start, end); pos <= Math.max(start, end); pos++) {
        if (turnOn) selected.add(rows[pos].id);
        else selected.delete(rows[pos].id);
      }
      last = id;
      sync();
    }
    function all(clear = false) {
      selected.clear();
      if (!clear) for (const r of rows) selected.add(r.id);
      sync();
    }
    function commit() {
      closeMenu();
      selected.clear();
      notify();
      draw();
    }
    // Never use stale array positions as a write target.
    function current(targets) {
      const ids = new Map(db.rows.map((r) => [r.id, r]));
      return (
        !!listeners &&
        targets.length > 0 &&
        targets.length === selected.size &&
        targets.every(
          (r) => !r.deleted && ids.get(r.id) === r && selected.has(r.id),
        )
      );
    }
    function remove(button) {
      if (ro || schemaLocked) return;
      const targets = selectedRows();
      popup(button, "", true);
      const names = targets
        .slice(0, 3)
        .map((r) => esc(display(r.title) || tr("Sans titre")));
      const count = targets.length;
      const prompt =
        count === 1
          ? tr("Supprimer cette fiche ?")
          : tr("Supprimer ces {0} fiches ?", count);
      paintMenu(
        `<div class="ars-note"><strong>${esc(prompt)}</strong><small>${names.join(" · ")}${count > 3 ? " …" : ""}</small></div>` +
          divider +
          `<button type="button" data-ars-cancel>${esc(tr("Annuler"))}</button><button type="button" class="ndb-danger" data-ars-confirm>${svg("trash")}${esc(tr("Supprimer"))}</button>`,
        null,
        (d) => {
          if ("arsCancel" in d) return closeMenu();
          if (!("arsConfirm" in d)) return;
          if (!current(targets)) return closeMenu();
          db.rows = db.rows.filter((r) => !selected.has(r.id));
          commit();
        },
      );
    }
    async function copyTitles(button) {
      const titles = selectedRows()
        .map((r) => String(display(r.title) || tr("Sans titre")))
        .join("\n");
      try {
        await navigator.clipboard.writeText(titles);
        if (!button.isConnected) return;
        button.innerHTML = svg("check");
        button.title = tr("Titres copiés");
        setTimeout(() => {
          if (button.isConnected) {
            button.innerHTML = svg("copy");
            button.title = tr("Copier les titres");
          }
        }, 1500);
      } catch {
        if (!button.isConnected) return;
        popup(
          button,
          `<textarea class="ars-titles" readonly rows="6" aria-label="${esc(tr("Copier les titres"))}">${esc(titles)}</textarea>`,
          true,
        );
        pop.querySelector("textarea").select();
      }
    }
    function canSet(key) {
      const type = fieldType(key);
      return (
        !protectedKeys.has(key) &&
        !Object.hasOwn(Object.prototype, key) &&
        (type === "checkbox" || lists.has(type) || inputs.has(type))
      );
    }
    function update(button) {
      if (ro) return;
      const targets = selectedRows();
      popup(button, "", true);
      const fields = () => {
        const keys = columns().filter(canSet);
        paintMenu(
          `<div class="ndb-caption">${esc(tr("Modifier une propriété"))} · ${targets.length}</div>` +
            `<label class="ndb-search">${svg("search")}<input type="search" data-autofocus aria-label="${esc(tr("Filtrer les propriétés"))}" placeholder="${esc(tr("Filtrer les propriétés"))}"></label>` +
            keys
              .map(
                (k) =>
                  `<button type="button" data-ars-key="${esc(k)}">${typeIcon(fieldType(k))}<span>${esc(fieldName(k))}</span>${svg("right")}</button>`,
              )
              .join("") +
            `<div class="ars-empty" hidden>${esc(tr("Aucune propriété trouvée"))}</div>`,
          null,
          (d) => {
            if (keys.includes(d.arsKey)) edit(d.arsKey);
          },
        );
        const search = pop.querySelector("input");
        const fold = (v) =>
          String(v).normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
        search.oninput = () => {
          let found = 0;
          const term = fold(search.value.trim());
          for (const node of pop.querySelectorAll("[data-ars-key]")) {
            node.hidden = !fold(node.textContent).includes(term);
            node.disabled = node.hidden;
            if (!node.hidden) found++;
          }
          pop.querySelector(".ars-empty").hidden = !!found;
        };
        search.oninput();
        search.onkeydown = (e) => {
          if (e.key === "Enter" && !e.isComposing) {
            e.preventDefault();
            e.stopPropagation();
            pop.querySelector("[data-ars-key]:not([hidden])")?.click();
          }
        };
      };
      function edit(key) {
        const f = field(key),
          type = f.type,
          multi = type === "multi_select",
          isCheck = type === "checkbox";
        const inputType =
          type === "number"
            ? "number"
            : type === "phone"
              ? "tel"
              : type === "email"
                ? "email"
                : "text";
        let mode = multi ? "add" : "set",
          draft;
        const modes = multi
          ? [
              ["add", tr("Ajouter")],
              ["remove", tr("Retirer")],
              ["set", tr("Remplacer")],
            ]
          : [];
        const control = lists.has(type)
          ? `<button type="button" data-ars-value>${typeIcon(type)}<span>${esc(tr("Choisir une valeur"))}</span>${svg("down")}</button>`
          : isCheck
            ? `<button type="button" data-ars-bool="1" aria-pressed="false">${svg("checkbox")}${esc(tr("Cocher"))}</button><button type="button" data-ars-bool="0" aria-pressed="false">${svg("close")}${esc(tr("Décocher"))}</button>`
            : `<input class="ars-input" data-autofocus type="${inputType}" step="any" placeholder="${esc(tr("Nouvelle valeur"))}" aria-label="${esc(fieldName(key))}">`;
        const applyLabel =
          targets.length === 1
            ? tr("Appliquer à la fiche")
            : tr("Appliquer aux {0} fiches", targets.length);
        paintMenu(
          back(fieldName(key)) +
            (multi
              ? `<div class="ars-modes">${modes.map(([id, text]) => `<button type="button" data-ars-mode="${id}" aria-pressed="${id === mode}">${esc(text)}</button>`).join("")}</div>`
              : "") +
            control +
            (!isCheck && !f.required
              ? `<button type="button" aria-pressed="false" data-ars-empty>${svg("close")}${esc(tr("Effacer la valeur"))}</button>`
              : "") +
            divider +
            `<button class="ndb-primary" data-ars-apply type="button" disabled>${esc(applyLabel)}</button>`,
          fields,
          (d, node) => {
            if ("arsMode" in d && modes.some(([id]) => id === d.arsMode)) {
              mode = d.arsMode;
              if (!filled(draft)) draft = undefined;
              syncDraft();
              return;
            }
            if ("arsBool" in d) {
              draft = d.arsBool === "1";
              syncDraft();
              return;
            }
            if ("arsEmpty" in d) {
              draft = multi ? [] : "";
              if (input) input.value = "";
              syncDraft();
              return;
            }
            if ("arsValue" in d) {
              pickerClose = window.AtlasPicker.open({
                anchor: node,
                field: f,
                options: f.options,
                members: opts?.members || [],
                value: draft ?? (multi ? [] : ""),
                onChange: (next) => {
                  if (!filled(next) && f.required) return;
                  draft = filled(next) ? next : undefined;
                  syncDraft();
                },
                onBack: () => node.focus({ preventScroll: true }),
                onClose: () => {
                  pickerClose = null;
                },
              });
              return;
            }
            if (!("arsApply" in d) || apply.disabled) return;
            if (
              !current(targets) ||
              !columns().includes(key) ||
              fieldType(key) !== type
            )
              return closeMenu();
            for (const r of targets) {
              if (multi) {
                const current = splitValues(r[key]);
                r[key] =
                  !draft.length || mode === "set"
                    ? [...draft]
                    : mode === "add"
                      ? [...new Set([...current, ...draft])]
                      : current.filter((item) => !draft.includes(item));
              } else r[key] = draft;
            }
            commit();
          },
        );
        const input = pop.querySelector(".ars-input");
        const apply = pop.querySelector("[data-ars-apply]");
        function syncDraft() {
          const blank = draft !== undefined && !filled(draft);
          for (const b of pop.querySelectorAll("[data-ars-mode]"))
            b.setAttribute(
              "aria-pressed",
              String(mode === b.dataset.arsMode && !blank),
            );
          for (const b of pop.querySelectorAll("[data-ars-bool]"))
            b.setAttribute(
              "aria-pressed",
              String(draft === (b.dataset.arsBool === "1")),
            );
          pop
            .querySelector("[data-ars-empty]")
            ?.setAttribute("aria-pressed", String(blank));
          const value = pop.querySelector("[data-ars-value] span");
          if (value)
            value.innerHTML = filled(draft)
              ? window.AtlasPicker.display(f, draft)
              : esc(tr("Choisir une valeur"));
          apply.disabled =
            draft === undefined ||
            !!(blank && f.required) ||
            !!(input && !input.validity.valid);
        }
        if (input) {
          input.oninput = () => {
            draft =
              input.value === ""
                ? undefined
                : type === "number"
                  ? input.valueAsNumber
                  : input.value;
            if (typeof draft === "number" && !Number.isFinite(draft))
              draft = undefined;
            syncDraft();
          };
          input.onkeydown = (e) => {
            if (e.key === "Enter" && !e.isComposing) {
              e.preventDefault();
              apply.focus();
            }
          };
        }
      }
      fields();
    }
    function attach(visibleRows) {
      rows = visibleRows.filter((r) => r.id && !r.deleted);
      index = new Map(rows.map((r, i) => [r.id, i]));
      listeners = new AbortController();
      const options = { signal: listeners.signal, capture: true };
      el.addEventListener(
        "click",
        (event) => {
          const target = event.target.closest(
            "[data-ars-row],.ars-actions button",
          );
          if (!target || target.disabled) return;
          event.preventDefault();
          event.stopPropagation();
          const d = target.dataset;
          if ("arsRow" in d) select(d.arsRow, event.shiftKey);
          else if ("arsClear" in d) all(true);
          else if ("arsAll" in d) all(selected.size === rows.length);
          else if ("arsDelete" in d) remove(target);
          else if ("arsEdit" in d) update(target);
          else if ("arsFormat" in d && !schemaLocked)
            ctx.formatRows?.(selectedRows());
          else if ("arsCopy" in d) copyTitles(target);
        },
        options,
      );
      el.addEventListener(
        "keydown",
        (event) => {
          if (
            event.defaultPrevented ||
            event.isComposing ||
            event.target.closest(
              "input,textarea,select,dialog,.ndb-pop,[contenteditable=true]",
            )
          )
            return;
          if (
            event.key === "Escape" &&
            selected.size &&
            !pop.matches(":popover-open")
          ) {
            event.preventDefault();
            event.stopPropagation();
            all(true);
          } else if (
            (event.ctrlKey || event.metaKey) &&
            event.key.toLowerCase() === "a" &&
            selected.size
          ) {
            event.preventDefault();
            all();
          } else if (event.shiftKey && event.key === " ") {
            const row = event.target.closest("tr[data-row]");
            if (row) {
              event.preventDefault();
              select(row.dataset.row, true);
            }
          }
        },
        options,
      );
    }
    return {
      attach,
      cleanup,
      slot,
      selectedRows,
      clear: () => {
        if (selected.size) all(true);
      },
    };
  }
  window.AtlasSelection = Object.freeze({ create });
})();
