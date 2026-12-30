(() => {
  const engine = window.AtlasFormulas;
  engine.editor = ({ db, proposal, host, fieldName, onChange }) => {
    if (!host) return;
    const tr = window.AtlasI18n.t;
    function append(parent, tag, cls, label) {
      const el = document.createElement(tag);
      el.className = "af-" + cls;
      if (label !== undefined) el.textContent = label;
      parent.append(el);
      return el;
    }
    const wrap = append(host, "div", "form"),
      input = append(wrap, "textarea", "source");
    input.rows = 3;
    input.spellcheck = false;
    input.maxLength = 2000;
    input.setAttribute("aria-label", tr("Expression de la formule"));
    input.placeholder =
      'if(empty(prop("due")), "—", dateBetween(prop("due"), today(), "days"))';
    input.value = proposal.formula || "";
    const bar = append(wrap, "div", "bar"),
      picker = append(bar, "select", "picker");
    picker.setAttribute("aria-label", tr("Insérer dans la formule"));
    append(
      picker,
      "option",
      "pick",
      tr("Insérer une propriété ou une fonction"),
    ).value = "";
    const fields = append(picker, "optgroup", "fields");
    fields.label = tr("Propriétés");
    const names = new Set();
    const aliases = new Set(Object.values(db.fieldAliases || {}));
    const custom = (db.properties || []).filter(
      (f) => f.id !== proposal.id && !aliases.has(f.id),
    );
    const options = [
      ...custom.map((f) => [f.id, f.name]),
      ...Object.keys(engine.builtins).map((k) => [k, fieldName(k)]),
    ];
    for (const [id, label] of options) {
      const option = append(
        fields,
        "option",
        "field",
        names.has(label) ? label + " · " + id : label,
      );
      names.add(label);
      const name =
        Object.hasOwn(engine.builtins, id) ||
        custom.filter((f) => f.name === label).length > 1
          ? id
          : label;
      option.value = "prop(" + JSON.stringify(name) + ")";
    }
    const fns = append(picker, "optgroup", "functions");
    fns.label = tr("Fonctions");
    for (const name of [
      "if",
      "empty",
      "round",
      "sum",
      "min",
      "max",
      "average",
      "abs",
      "ceil",
      "floor",
      "toNumber",
      "format",
      "concat",
      "contains",
      "length",
      "upper",
      "lower",
      "trim",
      "startsWith",
      "endsWith",
      "join",
      "and",
      "or",
      "not",
      "now",
      "today",
      "dateAdd",
      "dateBetween",
      "year",
      "month",
      "day",
    ])
      append(fns, "option", "function", name + "()").value = name + "()";
    const result = append(wrap, "div", "preview");
    result.setAttribute("aria-live", "polite");
    const help = append(wrap, "details", "help");
    append(help, "summary", "toggle", tr("Exemples de formules"));
    function update() {
      const formula = input.value,
        field = { ...proposal, type: "formula", formula };
      const err = engine.error(db, field);
      onChange(formula, err);
      result.textContent = "";
      result.classList.remove("af-invalid");
      input.setAttribute("aria-invalid", String(!!err && !!formula));
      if (!formula) return;
      if (err) {
        result.classList.add("af-invalid");
        result.textContent = err;
        return;
      }
      const sample = db.rows?.find((r) => !r.deleted);
      if (!sample) {
        result.textContent = tr("Formule valide");
        return;
      }
      try {
        const v = engine.run(db, sample, field);
        result.textContent =
          tr("Aperçu de la première fiche") +
          " · " +
          (v === "" ? tr("Vide") : String(v));
      } catch (e) {
        result.classList.add("af-invalid");
        result.textContent =
          tr("Aperçu de la première fiche") + " · " + engine.message(e);
      }
    }
    const ref = (f) => "prop(" + JSON.stringify(f.name) + ")";
    const [one, two] = custom.filter((f) => f.type === "number");
    for (const formula of [
      one
        ? "round(" + ref(one) + " * " + (two ? ref(two) : "1.2") + ", 2)"
        : "round(125 * 1.2, 2)",
      'if(empty(prop("due")), "—", dateBetween(prop("due"), today(), "days"))',
      'upper(prop("title"))',
      'concat(prop("title"), " · ", prop("status"))',
    ]) {
      const b = append(help, "button", "example", formula);
      b.type = "button";
      b.onclick = () => {
        input.value = formula;
        help.open = false;
        update();
        input.focus();
      };
    }
    picker.onchange = () => {
      const text = picker.value;
      if (!text) return;
      input.setRangeText(text, input.selectionStart, input.selectionEnd, "end");
      if (text.endsWith("()") && !["now()", "today()"].includes(text))
        input.setSelectionRange(input.selectionEnd - 1, input.selectionEnd - 1);
      picker.selectedIndex = 0;
      input.focus();
      update();
    };
    input.onkeydown = (e) => {
      if (e.key !== "Escape") e.stopPropagation();
    };
    input.oninput = update;
    update();
  };
})();
