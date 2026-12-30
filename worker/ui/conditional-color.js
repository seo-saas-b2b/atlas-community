// Conditional color is view presentation. Never change record backgrounds,
// option colors, or the database query when evaluating or editing a rule.
(() => {
  "use strict";
  const host = typeof window === "undefined" ? globalThis : window;
  const maxRules = 32;
  function create(ctx) {
    const {
      db,
      palette,
      swatch,
      tr,
      esc,
      fieldName,
      navItem,
      iconButton,
      back,
      divider,
      paintMenu,
      closeMenu,
      chooser,
      notify,
      draw,
    } = ctx;
    const condition = (ctx.rules || host.AtlasQueryRules.create(ctx)).condition;
    const colors = Object.keys(palette).filter((name) => name !== "default");
    const isColor = (name) => colors.includes(name);
    const title = tr("Couleur conditionnelle");
    const list = () =>
      Array.isArray(db.conditionalColors)
        ? condition.validate(
            db.conditionalColors
              .slice(0, maxRules)
              .filter((r) => isColor(r?.color) && !r.rules),
          )
        : [];

    // Build the comparisons once per render. Evaluate cell values live, even
    // when an editor updates in place and the focused row stays mounted.
    let cached,
      propertySet,
      expires = 0,
      compiled = [];
    function className(row) {
      if (!db.conditionalColors?.length) return "";
      if (
        cached !== db.conditionalColors ||
        propertySet !== db.properties ||
        Date.now() >= expires
      ) {
        const now = new Date();
        cached = db.conditionalColors;
        propertySet = db.properties;
        compiled = list().map((r) => ({
          matches: condition.predicate(r, now),
          css: "ndb-painted ndb-conditional ndb-tint-" + r.color,
        }));
        expires = new Date(
          now.getFullYear(),
          now.getMonth(),
          now.getDate() + 1,
        ).getTime();
      }
      return compiled.find((rule) => rule.matches(row))?.css || "";
    }
    function refresh(content) {
      if (!content || (!db.conditionalColors?.length && !compiled.length))
        return;
      cached = null;
      compiled = [];
      const rows = new Map(db.rows.map((row) => [String(row.id), row]));
      for (const node of content.querySelectorAll(
        "[data-row], [data-ac-record]",
      )) {
        const row = rows.get(node.dataset.row ?? node.dataset.acRecord);
        if (!row) continue;
        const css = className(row);
        if (!css && !node.classList.contains("ndb-conditional")) continue;
        const next =
          css ||
          (isColor(row.background)
            ? "ndb-painted ndb-tint-" + row.background
            : "");
        if (css && next.split(" ").every((c) => node.classList.contains(c)))
          continue;
        for (const c of [...node.classList]) {
          if (
            c === "ndb-painted" ||
            c === "ndb-conditional" ||
            c.startsWith("ndb-tint-")
          )
            node.classList.remove(c);
        }
        if (next) node.classList.add(...next.split(" "));
      }
    }

    function store(next) {
      if (next.length) db.conditionalColors = next;
      else delete db.conditionalColors;
    }
    // Called alongside schema edits, including inactive saved views. The
    // caller synchronizes the entire database in a single transaction.
    function renameOption(key, from, to) {
      if (!Array.isArray(db.conditionalColors)) return;
      store(
        db.conditionalColors.flatMap((rule) =>
          rule?.key === key && rule.value === from
            ? to
              ? [{ ...rule, value: to }]
              : []
            : [rule],
        ),
      );
    }
    function removeField(key) {
      if (!Array.isArray(db.conditionalColors)) return;
      store(db.conditionalColors.filter((rule) => rule?.key !== key));
    }

    function item() {
      if (db.view === "chart") return "";
      const count = list().length;
      return navItem(
        "data-conditional-color",
        "color",
        title,
        count ? String(count) : "",
      );
    }
    function menu(parent = closeMenu) {
      const caption = (text) => '<div class="cc-note">' + esc(text) + "</div>";
      const label = (r) => fieldName(r.key) + " · " + condition.clause(r);
      function commit(next) {
        store(next);
        if (!ctx.schemaLocked && !ctx.isLocal?.()) notify();
        draw();
        if (next.length) show();
        else parent();
      }
      function editCondition(start, goBack, onSave) {
        condition.editor(start, goBack, onSave, {
          value: tr("Valeur de la condition"),
          hint: tr("Choisissez une autre condition pour modifier cette règle."),
        });
      }
      function chooseColor(rule, goBack, onSave) {
        paintMenu(
          back(tr("Couleur")) +
            caption(label(rule)) +
            chooser(
              tr("Couleur"),
              "cc-color",
              colors.map((name) => [name, tr(palette[name]), swatch(name)]),
              rule.color,
            ),
          goBack,
          (d) => {
            if (isColor(d.ccColor)) onSave({ ...rule, color: d.ccColor });
          },
        );
      }
      function add() {
        condition.pick(title, list().length ? show : parent, (start) => {
          const edit = (draft) =>
            editCondition(draft, add, (rule) =>
              chooseColor(
                rule,
                () => edit(rule),
                (next) => {
                  const rules = list();
                  if (rules.length < maxRules) commit([...rules, next]);
                },
              ),
            );
          edit(start);
        });
      }
      function edit(index) {
        const rules = list();
        const rule = rules[index];
        if (!rule) return show();
        const again = () => edit(index);
        const change = (next) => {
          rules[index] = { ...next, color: next.color || rule.color };
          commit(rules);
        };
        const property = () =>
          condition.pick(title, again, (start) =>
            editCondition(start, property, change),
          );
        paintMenu(
          back(title) +
            navItem(
              "data-cc-property",
              "change",
              tr("Propriété"),
              esc(fieldName(rule.key)),
            ) +
            navItem(
              "data-cc-condition",
              "filter",
              tr("Condition"),
              esc(condition.clause(rule)),
            ) +
            navItem(
              "data-cc-paint",
              "color",
              tr("Couleur"),
              swatch(rule.color) + esc(tr(palette[rule.color])),
            ) +
            divider +
            navItem(
              "data-cc-delete",
              "trash",
              tr("Supprimer la règle"),
              "",
              false,
            ),
          show,
          (d) => {
            if ("ccProperty" in d) return property();
            if ("ccCondition" in d) return editCondition(rule, again, change);
            if ("ccPaint" in d) return chooseColor(rule, again, change);
            if ("ccDelete" in d) commit(rules.filter((_, i) => i !== index));
          },
        );
      }
      function show() {
        const rules = list();
        if (!rules.length) return add();
        const move = (i, step) => {
          const j = i + step;
          if (!rules[i] || !rules[j]) return;
          [rules[i], rules[j]] = [rules[j], rules[i]];
          commit(rules);
        };
        const row = (r, i) => {
          const name = fieldName(r.key);
          const desc = esc(label(r) + " · " + tr(palette[r.color]));
          return `<div class="qr-rule cc-rule">
            <button type="button" data-cc-edit="${i}" title="${desc}" aria-label="${desc}">
              ${swatch(r.color)}<span><b>${esc(name)}</b><small>${esc(condition.clause(r))}</small></span>
            </button>
            ${i ? iconButton(`data-cc-up="${i}"`, "down", tr("Remonter la règle {0}", name)) : ""}
            ${i + 1 < rules.length ? iconButton(`data-cc-down="${i}"`, "down", tr("Descendre la règle {0}", name)) : ""}
            ${iconButton(`data-cc-remove="${i}"`, "close", tr("Supprimer la règle {0}", name))}
          </div>`;
        };
        paintMenu(
          back(title) +
            (rules.length > 1
              ? caption(
                  tr("La première règle correspondante détermine la couleur."),
                )
              : "") +
            rules.map(row).join("") +
            (rules.length < maxRules
              ? divider +
                navItem("data-cc-add", "plus", tr("Ajouter une règle"))
              : ""),
          parent,
          (d) => {
            if ("ccAdd" in d) return add();
            if ("ccEdit" in d) return edit(+d.ccEdit);
            if ("ccUp" in d) return move(+d.ccUp, -1);
            if ("ccDown" in d) return move(+d.ccDown, 1);
            if ("ccRemove" in d)
              commit(rules.filter((_, i) => i !== +d.ccRemove));
          },
        );
      }
      show();
    }
    return Object.freeze({
      className,
      item,
      menu,
      refresh,
      removeField,
      renameOption,
    });
  }
  host.AtlasConditionalColor = Object.freeze({ create });
})();
