// Database-wide, client-side rules run in the edit transaction. No timers,
// retries, network actions, backfill, or writes while loading a database.
(() => {
  "use strict";
  const host = typeof window === "undefined" ? globalThis : window;
  const maxRules = 32;
  const kinds = new Set(["select", "status", "checkbox"]);
  const reserved = new Set([
    "id",
    "constructor",
    "prototype",
    "__proto__",
    "title",
    "notes",
    "notesHTML",
    "icon",
    "emoji",
    "cover",
    "background",
    "comments",
    "cellStyles",
    "deleted",
    "atlasArchived",
    "createdAt",
    "updatedAt",
    "createdBy",
    "updatedBy",
    "pageId",
  ]);
  const live = (row) => row && !row.deleted && row.atlasArchived !== true;
  function create(ctx) {
    const {
      db,
      opts = {},
      ro,
      schemaLocked,
      columns,
      fieldType,
      fieldName,
      field,
      value,
      optionLabel,
      yes,
      tr,
      display,
      esc,
      svg,
      paintMenu,
      back,
      closeMenu,
      divider,
      navItem,
      chooser,
      pop,
      notify,
      draw,
    } = ctx;
    const writable = () =>
      !ro &&
      !schemaLocked &&
      !db.structureLocked &&
      !opts.readonly &&
      !opts.contentOnly;
    const keys = () =>
      columns().filter(
        (k) =>
          typeof k === "string" &&
          k &&
          !reserved.has(k) &&
          (k === "priority" ||
            k === "status" ||
            db.properties?.some((p) => p.id === k)),
      );
    const check = (key) => fieldType(key) === "checkbox";
    const choices = (key) =>
      check(key)
        ? [true, false]
        : (field(key).options || [])
            .map((o) => o.name)
            .filter((x) => typeof x === "string" && x);
    const fields = () =>
      keys().filter((key) => kinds.has(fieldType(key)) && choices(key).length);
    const list = () => {
      if (!Array.isArray(db.automations) || !db.automations.length) return [];
      const allowed = new Map(
        fields().map((key) => [key, new Set(choices(key))]),
      );
      const valid = (part) => part && allowed.get(part.key)?.has(part.value);
      return db.automations
        .slice(0, maxRules)
        .filter(
          (r) => valid(r?.when) && valid(r?.set) && r.when.key !== r.set.key,
        );
    };
    const read = (row, key) =>
      check(key) ? yes(value(row, key)) : value(row, key);
    const watched = (rules) =>
      new Set(rules.flatMap((r) => [r.when.key, r.set.key]));
    const snapshot = (row, names) => {
      const current = new Map();
      for (const key of names) current.set(key, read(row, key));
      return current;
    };
    let previous;
    function baseline() {
      previous = new WeakMap();
      if (!writable()) return;
      const names = watched(list().filter((r) => !r.disabled));
      if (!names.size) return;
      for (const row of db.rows)
        if (live(row)) previous.set(row, snapshot(row, names));
    }
    baseline();
    function apply() {
      if (!writable()) return false;
      const rules = list().filter((r) => !r.disabled);
      if (!rules.length) return false;
      const names = watched(rules);
      let changed = false;
      for (const row of db.rows) {
        if (!live(row)) {
          previous.delete(row);
          continue;
        }
        const before = previous.get(row);
        const after = snapshot(row, names);
        if (before) {
          // Explicit edits always take priority. All triggers see the same
          // input snapshot; a rule cannot trigger another rule or itself.
          const writes = new Map();
          for (const { when, set } of rules) {
            if (
              before.has(when.key) &&
              before.get(when.key) !== after.get(when.key) &&
              after.get(when.key) === when.value &&
              before.has(set.key) &&
              before.get(set.key) === after.get(set.key) &&
              !writes.has(set.key)
            )
              writes.set(set.key, set.value);
          }
          for (const [key, next] of writes) {
            if (after.get(key) === next) continue;
            row[key] = next;
            after.set(key, next);
            changed = true;
          }
        }
        previous.set(row, after);
      }
      if (changed) queueMicrotask(draw);
      return changed;
    }
    function store(next) {
      if (!writable()) return;
      if (next.length) db.automations = next;
      else delete db.automations;
      baseline();
    }
    function removeField(key) {
      if (!Array.isArray(db.automations)) return;
      store(
        db.automations.filter(
          (r) => r?.when?.key !== key && r?.set?.key !== key,
        ),
      );
    }
    function renameOption(key, from, to) {
      if (!Array.isArray(db.automations)) return;
      store(
        db.automations.flatMap((r) => {
          const part = ["when", "set"].find(
            (name) => r?.[name]?.key === key && r[name].value === from,
          );
          if (!part) return [r];
          return to ? [{ ...r, [part]: { key, value: to } }] : [];
        }),
      );
    }
    const note = (s) => '<div class="au-note">' + esc(s) + "</div>";
    const heading = tr("Automatisations");
    const aiHeading = tr("Remplissage IA");
    const label = (key, v) =>
      check(key)
        ? tr(v ? "Cochée" : "Non cochée")
        : String(display(optionLabel(key, v)));
    const desc = (part) =>
      fieldName(part.key) + " · " + label(part.key, part.value);
    const actions = (action, text) =>
      `<div class="ndb-save-row"><button type="button" data-au-back>${esc(tr("Annuler"))}</button><button type="button" class="ndb-primary" data-${action}>${esc(text)}</button></div>`;
    function menu(parent = closeMenu) {
      if (!writable()) return;
      function commit(rules) {
        if (!writable()) return;
        store(rules);
        notify();
        show();
      }
      function pick(title, exclude, goBack, onSave) {
        const available = fields().filter((k) => k !== exclude);
        const again = () => pick(title, exclude, goBack, onSave);
        paintMenu(
          back(title) +
            available
              .map((k, i) =>
                navItem(`data-au-key="${i}"`, fieldType(k), fieldName(k)),
              )
              .join(""),
          goBack,
          (d) => {
            const key = available[+d.auKey];
            if (!key) return;
            const options = choices(key);
            paintMenu(
              back(fieldName(key)) +
                chooser(
                  title,
                  "au-val",
                  options.map((v, i) => [String(i), label(key, v)]),
                ),
              again,
              (data) => {
                const v = options[+data.auVal];
                if (v !== undefined) onSave({ key, value: v });
              },
            );
          },
        );
      }
      function add() {
        pick(tr("Quand cette propriété change"), "", show, (when) =>
          pick(tr("Définir une autre propriété"), when.key, add, (set) =>
            edit({ when, set }, -1),
          ),
        );
      }
      function edit(rule, index) {
        const again = () => edit(rule, index);
        paintMenu(
          back(heading) +
            navItem(
              "data-au-trigger",
              "bolt",
              tr("Quand"),
              esc(desc(rule.when)),
            ) +
            navItem(
              "data-au-target",
              "change",
              tr("Définir"),
              esc(desc(rule.set)),
            ) +
            note(
              tr("Quand {0}, définir {1}.", desc(rule.when), desc(rule.set)),
            ) +
            (index < 0
              ? ""
              : divider +
                `<button type="button" role="switch" aria-checked="${!rule.disabled}" data-au-toggle>${svg("bolt")}<span>${esc(tr("Activée"))}</span><i class="ndb-toggle"></i></button>` +
                navItem(
                  "data-au-delete",
                  "trash",
                  tr("Supprimer la règle"),
                  "",
                  false,
                )) +
            actions("au-save", tr("Enregistrer")),
          show,
          (d) => {
            if ("auBack" in d) return show();
            if ("auTrigger" in d)
              return pick(
                tr("Quand cette propriété change"),
                rule.set.key,
                again,
                (when) => edit({ ...rule, when }, index),
              );
            if ("auTarget" in d)
              return pick(
                tr("Définir une autre propriété"),
                rule.when.key,
                again,
                (set) => edit({ ...rule, set }, index),
              );
            if ("auToggle" in d)
              return edit({ ...rule, disabled: !rule.disabled }, index);
            const rules = list();
            if ("auDelete" in d && index >= 0)
              return commit(rules.filter((_, i) => i !== index));
            if ("auSave" in d && (index >= 0 || rules.length < maxRules)) {
              rules[index < 0 ? rules.length : index] = rule;
              commit(rules);
            }
          },
        );
      }
      function show() {
        const rules = list();
        paintMenu(
          back(heading) +
            note(
              tr(
                "Pour les fiches existantes modifiées dans cette base. La première règle par propriété est prioritaire.",
              ),
            ) +
            rules
              .map(
                (r, i) =>
                  `<button type="button" class="au-rule" data-au-edit="${i}">${svg("bolt")}<span><b>${esc(desc(r.when))}</b><small>${esc(tr("Définir {0}", desc(r.set)))}</small></span>${r.disabled ? "<small>" + esc(tr("En pause")) + "</small>" : ""}${svg("right")}</button>`,
              )
              .join("") +
            (fields().length < 2
              ? note(
                  tr(
                    "Ajoutez une propriété de type sélection, statut ou case à cocher.",
                  ),
                )
              : rules.length < maxRules
                ? divider +
                  navItem(
                    "data-au-add",
                    "plus",
                    tr("Ajouter une automatisation"),
                  )
                : ""),
          parent,
          (d) => {
            if ("auAdd" in d) return add();
            if (rules[+d.auEdit]) edit(rules[+d.auEdit], +d.auEdit);
          },
        );
      }
      show();
    }

    // Only the explicit Generate button may transmit the displayed excerpt.
    // The result is a draft and applying it always requires a second click.
    function autofill(parent = closeMenu) {
      const allowed = () =>
        writable() && opts.owner && typeof opts.autofill === "function";
      if (!allowed()) return;
      const textKeys = () =>
        keys().filter(
          (k) =>
            fieldType(k) === "text" &&
            db.properties.some((p) => p.id === k && p.type === "text"),
        );
      const text = (row) =>
        [display(row.title), ctx.bodyText(row)]
          .filter(Boolean)
          .join("\n\n")
          .trim()
          .slice(0, 4000);
      const name = (row) => String(display(row.title) || tr("Sans titre"));
      const start = () => autofill(parent);
      const rows = ctx.visible().filter(live);
      const targets = textKeys();
      if (!targets.length || !rows.length)
        return paintMenu(
          back(aiHeading) +
            note(
              tr(
                !targets.length
                  ? "Ajoutez une propriété de type texte pour recevoir le résultat."
                  : "Aucune fiche dans cette vue.",
              ),
            ),
          parent,
        );
      const limit = 50;
      function listRows(search = "") {
        const matches = rows
          .filter((r) =>
            name(r).toLocaleLowerCase().includes(search.toLocaleLowerCase()),
          )
          .slice(0, limit);
        return {
          matches,
          html:
            matches
              .map((row, i) => navItem(`data-ai-row="${i}"`, "page", name(row)))
              .join("") || note(tr("Aucun résultat")),
        };
      }
      let selection = listRows();
      paintMenu(
        back(aiHeading) +
          note(tr("Choisissez une fiche à résumer ou à enrichir.")) +
          `<label class="ndb-search">${svg("search")}<input type="search" data-ai-search data-autofocus aria-label="${esc(tr("Rechercher une fiche"))}" placeholder="${esc(tr("Rechercher une fiche"))}"></label><div class="au-rows">${selection.html}</div>`,
        parent,
        (d) => {
          const row = selection.matches[+d.aiRow];
          if (!row) return;
          const choose = () =>
            paintMenu(
              back(tr("Propriété de destination")) +
                targets
                  .map((key, i) =>
                    navItem(`data-ai-key="${i}"`, "text", fieldName(key)),
                  )
                  .join(""),
              start,
              (data) => {
                const key = targets[+data.aiKey];
                if (key) compose(row, key, choose);
              },
            );
          choose();
        },
      );
      const search = pop.querySelector("[data-ai-search]");
      search.oninput = () => {
        selection = listRows(search.value);
        pop.querySelector(".au-rows").innerHTML = selection.html;
      };
      function compose(row, key, goBack) {
        const source = text(row);
        const original = row[key];
        const destination = name(row) + " · " + fieldName(key);
        const valid = () =>
          allowed() &&
          live(row) &&
          db.rows.includes(row) &&
          textKeys().includes(key) &&
          row[key] === original &&
          text(row) === source;
        const stale = () =>
          paintMenu(
            back(aiHeading) +
              note(tr("La fiche a changé. Relancez la génération.")),
            start,
          );
        if (!source)
          return paintMenu(
            back(aiHeading) + note(tr("Cette fiche est vide.")),
            goBack,
          );
        let prompt = tr("Résume en une phrase.");
        let excerpt = source;
        function draft(error = "") {
          paintMenu(
            back(aiHeading) +
              note(destination) +
              `<label class="au-label">${esc(tr("Consigne"))}<textarea rows="3" maxlength="500" data-ai-prompt>${esc(prompt)}</textarea></label>
            <label class="au-label">${esc(tr("Texte envoyé à Gemini"))}<textarea rows="4" data-ai-excerpt maxlength="4000" autocomplete="off" spellcheck="false">${esc(excerpt)}</textarea></label>` +
              note(
                tr(
                  "Générer envoie la consigne et cet extrait à Google Gemini. Vérifiez le résultat avant de l’appliquer.",
                ),
              ) +
              `<div role="alert" data-prop-error>${esc(error)}</div>` +
              actions("ai-generate", tr("Générer")),
            goBack,
            async (d) => {
              if ("auBack" in d) return goBack();
              if (!("aiGenerate" in d)) return;
              const input = pop.querySelector("[data-ai-prompt]");
              prompt = input.value.trim().slice(0, 500);
              excerpt = pop.querySelector("[data-ai-excerpt]").value.slice(0, 4000);
              if (!prompt) return input.focus();
              if (!valid()) return stale();
              paintMenu(
                back(aiHeading) +
                  `<div data-ai-wait role="status">${note(tr("Génération en cours…"))}</div>`,
                draft,
              );
              const marker = pop.querySelector("[data-ai-wait]");
              let result;
              try {
                result = await opts.autofill(excerpt, prompt);
              } catch {
                result = "";
              }
              if (
                !marker?.isConnected ||
                !pop.contains(marker) ||
                !pop.matches(":popover-open")
              )
                return;
              if (!valid()) return stale();
              if (typeof result !== "string" || !result.trim())
                return draft(tr("Génération impossible. Réessayez."));
              preview(result.trim());
            },
          );
        }
        function preview(result) {
          const replace = ctx.filled(original);
          paintMenu(
            back(aiHeading) +
              note(destination) +
              (replace
                ? note(
                    tr(
                      "La valeur « {0} » sera remplacée.",
                      String(display(original)).slice(0, 240),
                    ),
                  )
                : "") +
              `<label class="au-label">${esc(tr("Résultat proposé"))}<textarea data-ai-result rows="6">${esc(result)}</textarea></label>` +
              actions("ai-apply", tr(replace ? "Remplacer" : "Appliquer")),
            draft,
            (d) => {
              if ("auBack" in d) return draft();
              if (!("aiApply" in d)) return;
              if (!valid()) return stale();
              const input = pop.querySelector("[data-ai-result]");
              const next = input.value.trim();
              if (!next) return input.focus();
              closeMenu();
              if (next !== original) {
                row[key] = next;
                notify();
                draw();
              }
            },
          );
        }
        draft();
      }
    }
    return Object.freeze({
      menu,
      apply,
      count: () => list().length,
      autofill,
      removeField,
      renameOption,
    });
  }
  host.AtlasAutomations = Object.freeze({ create });
})();
