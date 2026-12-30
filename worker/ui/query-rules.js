// Database view predicates. Values are original field IDs and option names,
// never translated display strings. Only write a new query on explicit edits.
(() => {
  "use strict";
  const limits = { sorts: 32, filters: 64 };
  const dates = new Set(["date", "datetime"]);
  const choices = new Set(["select", "multi_select", "status", "person"]);
  const emptyOps = ["empty", "filled"];
  const relative = [
    "today",
    "tomorrow",
    "yesterday",
    "past7",
    "next7",
    "week",
    "month",
  ];
  const noOperand = new Set([...emptyOps, ...relative, "checked", "unchecked"]);
  const labels = {
    eq: "Est égal à",
    neq: "Est différent de",
    contains: "Contient",
    excludes: "Ne contient pas",
    starts: "Commence par",
    ends: "Se termine par",
    empty: "Est vide",
    filled: "N’est pas vide",
    gt: "Est supérieur à",
    gte: "Est supérieur ou égal à",
    lt: "Est inférieur à",
    lte: "Est inférieur ou égal à",
    between: "Est compris entre",
    before: "Avant le",
    after: "Après le",
    until: "Au plus tard le",
    since: "À partir du",
    on: "Le jour du",
    notOn: "À une autre date",
    today: "Aujourd’hui",
    yesterday: "Hier",
    tomorrow: "Demain",
    week: "Cette semaine",
    month: "Ce mois-ci",
    next7: "Les 7 prochains jours",
    past7: "Les 7 derniers jours",
    checked: "Cochée",
    unchecked: "Non cochée",
    includes: "Inclut",
    omits: "Exclut",
  };
  const operators = (type) => {
    if (type === "checkbox") return ["checked", "unchecked"];
    if (type === "number")
      return ["eq", "neq", "gt", "gte", "lt", "lte", "between", ...emptyOps];
    if (dates.has(type))
      return [
        "on",
        "notOn",
        "before",
        "after",
        "until",
        "since",
        "between",
        ...relative,
        ...emptyOps,
      ];
    if (type === "multi_select") return ["includes", "omits", ...emptyOps];
    if (choices.has(type)) return ["eq", "neq", ...emptyOps];
    return ["contains", "excludes", "eq", "neq", "starts", "ends", ...emptyOps];
  };
  const dateKey = (d) =>
    [
      String(d.getFullYear()).padStart(4, "0"),
      String(d.getMonth() + 1).padStart(2, "0"),
      String(d.getDate()).padStart(2, "0"),
    ].join("-");
  function toDay(raw) {
    const s = String(raw).split("/")[0];
    if (!/^\d{4}-\d{2}-\d{2}(?:$|T)/.test(s)) return "";
    const calendar = s.slice(0, 10),
      day = new Date(calendar + "T12:00:00");
    if (!Number.isFinite(day.getTime()) || calendar !== dateKey(day)) return "";
    if (s.length === 10) return calendar;
    const d = new Date(s);
    return Number.isFinite(d.getTime()) ? dateKey(d) : "";
  }
  function bounds(op, now) {
    const day = (offset) =>
      dateKey(
        new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset),
      );
    if (op === "week") {
      const monday = -((now.getDay() + 6) % 7);
      return [day(monday), day(monday + 6)];
    }
    if (op === "month")
      return [
        day(1 - now.getDate()),
        dateKey(new Date(now.getFullYear(), now.getMonth() + 1, 0)),
      ];
    if (op === "past7") return [day(-6), day(0)];
    if (op === "next7") return [day(0), day(6)];
    const d = day(op === "tomorrow" ? 1 : op === "yesterday" ? -1 : 0);
    return [d, d];
  }
  const list = (arr) => (Array.isArray(arr) ? arr : []);
  const isScalar = (x) => ["number", "boolean", "string"].includes(typeof x);
  const usable = (x) => isScalar(x) && String(x).trim() !== "";
  const mode = (x) => (x === "or" ? "or" : "and");
  function create(ctx) {
    const {
      db,
      schemaLocked,
      columns,
      field,
      fieldType,
      fieldName,
      value,
      display,
      esc,
      svg,
      typeIcon,
      tr,
      locale,
      yes,
      filled,
      splitValues,
      optionLabel,
      notify,
      draw,
      paintMenu,
      closeMenu,
      navItem,
      back,
      divider,
      iconButton,
      chooser,
      pop,
    } = ctx;
    const keys = () => ["title", ...columns()];
    const collator = new Intl.Collator(locale, {
      numeric: true,
      sensitivity: "base",
    });
    const fold = (x) =>
      String(x ?? "")
        .normalize("NFD")
        .replace(/\p{M}/gu, "")
        .toLocaleLowerCase(locale);
    const usableField = (k) =>
      typeof k === "string" &&
      k !== "__proto__" &&
      k !== "constructor" &&
      k !== "prototype";
    const option = (key, v) => String(display(optionLabel(key, v)) ?? "");
    const hasValue = (x) => filled(x) && !(typeof x === "string" && !x.trim());
    const validOperand = (type, x) =>
      usable(x) &&
      (type !== "number" || Number.isFinite(Number(x))) &&
      (!dates.has(type) || !!toDay(x));
    function current(q = db.query) {
      if (!q) return { logic: "and", filters: [], sorts: [] };
      const valid = new Set(keys().filter(usableField));
      const validRule = (r) => {
        if (!valid.has(r?.key)) return false;
        const type = fieldType(r.key);
        return (
          operators(type).includes(r.op) &&
          (noOperand.has(r.op) ||
            (validOperand(type, r.value) &&
              (r.op !== "between" || validOperand(type, r.value2))))
        );
      };
      const filters = [];
      let remaining = limits.filters;
      for (const rule of list(q.filters).slice(0, limits.filters)) {
        if (!remaining) break;
        if (rule?.rules) {
          const rules = list(rule.rules).slice(0, remaining).filter(validRule);
          remaining -= rules.length;
          if (rules.length) filters.push({ logic: mode(rule.logic), rules });
        } else if (validRule(rule)) {
          filters.push(rule);
          remaining--;
        }
      }
      const seen = new Set(),
        sorts = [];
      for (const sort of list(q.sorts).slice(0, limits.sorts)) {
        if (valid.has(sort?.key) && !seen.has(sort.key)) {
          seen.add(sort.key);
          sorts.push({
            key: sort.key,
            dir: sort.dir === "desc" ? "desc" : "asc",
          });
        }
      }
      return { logic: mode(q.logic), filters, sorts };
    }
    function commit(q, shouldNotify = true) {
      if (!q.filters.length && !q.sorts.length) {
        if (!Object.hasOwn(db, "query")) return;
        delete db.query;
      } else db.query = q;
      if (shouldNotify && !schemaLocked && !ctx.isLocal?.()) notify();
    }
    function updateRules(transform, sortTest = () => true) {
      if (!db.query) return;
      const q = current();
      const filters = q.filters
        .map((rule) => {
          if (!rule.rules) return transform(rule);
          const rules = rule.rules.map(transform).filter(Boolean);
          return rules.length ? { ...rule, rules } : null;
        })
        .filter(Boolean);
      commit({ ...q, filters, sorts: q.sorts.filter(sortTest) }, false);
    }
    function renameOption(key, from, to) {
      updateRules((r) =>
        r.key === key && r.value === from
          ? to
            ? { ...r, value: to }
            : null
          : r,
      );
    }
    function removeField(key) {
      updateRules(
        (r) => (r.key === key ? null : r),
        (s) => s.key !== key,
      );
    }
    const comparator = (op, x, a, b) => {
      switch (op) {
        case "eq":
        case "on":
          return x === a;
        case "neq":
        case "notOn":
          return x !== a;
        case "lt":
        case "before":
          return x < a;
        case "lte":
        case "until":
          return x <= a;
        case "gt":
        case "after":
          return x > a;
        case "gte":
        case "since":
          return x >= a;
        case "between":
          return x >= a && x <= b;
        case "contains":
          return x.includes(a);
        case "excludes":
          return !x.includes(a);
        case "starts":
          return x.startsWith(a);
        case "ends":
          return x.endsWith(a);
        default:
          return false;
      }
    };
    function predicate(r, now) {
      if (r.rules) return combine(r.rules, r.logic, now);
      const { key, op, value: a, value2: b } = r,
        type = fieldType(key);
      if (emptyOps.includes(op))
        return (row) => hasValue(value(row, key)) === (op === "filled");
      if (type === "checkbox")
        return (row) => yes(value(row, key)) === (op === "checked");
      if (dates.has(type)) {
        const dynamic = relative.includes(op);
        const [from, to] = dynamic ? bounds(op, now) : [toDay(a), toDay(b)];
        return (row) => {
          const x = toDay(value(row, key));
          return !!x && comparator(dynamic ? "between" : op, x, from, to);
        };
      }
      if (type === "number")
        return (row) => {
          const x = value(row, key);
          return (
            hasValue(x) &&
            Number.isFinite(Number(x)) &&
            comparator(op, Number(x), Number(a), Number(b))
          );
        };
      if (choices.has(type))
        return (row) => {
          const x = value(row, key);
          return (
            hasValue(x) &&
            splitValues(x).some((v) => String(v) === String(a)) ===
              (op === "eq" || op === "includes")
          );
        };
      const target = fold(a);
      return (row) => {
        const x = value(row, key);
        return hasValue(x) && comparator(op, fold(display(x)), target);
      };
    }
    function combine(rules, logic, now) {
      const tests = rules.map((r) => predicate(r, now));
      return logic === "or" && tests.length
        ? (row) => tests.some((test) => test(row))
        : (row) => tests.every((test) => test(row));
    }
    // Calculate each sort key once per row. Empties stay last in both directions.
    function apply(rows) {
      const q = current();
      const answer = q.filters.length
        ? rows.filter(combine(q.filters, q.logic, new Date()))
        : rows.slice();
      if (!q.sorts.length || answer.length < 2) return answer;
      const specs = q.sorts.map(({ key, dir }) => {
        const type = fieldType(key);
        const ordered = ["select", "status"].includes(type)
          ? new Map((field(key).options || []).map((o, i) => [o.name, i]))
          : null;
        function extract(row) {
          const x = value(row, key);
          if (type === "checkbox") return Number(yes(x));
          if (!hasValue(x)) return null;
          if (type === "formula" && typeof x === "number") return x;
          if (type === "number")
            return Number.isFinite(Number(x)) ? Number(x) : null;
          if (dates.has(type)) {
            const d = String(x).split("/")[0];
            const stamp = Date.parse(d.length === 10 ? d + "T00:00:00" : d);
            return Number.isFinite(stamp) ? stamp : null;
          }
          if (ordered?.has(x)) return ordered.get(x);
          return String(display(Array.isArray(x) ? x.join(", ") : x));
        }
        return { asc: dir === "asc", extract };
      });
      return answer
        .map((row) => ({ row, keys: specs.map((s) => s.extract(row)) }))
        .sort((a, b) => {
          for (let i = 0; i < specs.length; i++) {
            const x = a.keys[i],
              y = b.keys[i];
            if (x === y) continue;
            if (x === null || y === null) return x === null ? 1 : -1;
            const cmp =
              typeof x === "number" && typeof y === "number"
                ? x - y
                : typeof x !== typeof y
                  ? typeof x === "number"
                    ? -1
                    : 1
                  : collator.compare(x, y);
            if (cmp) return specs[i].asc ? cmp : -cmp;
          }
          return 0;
        })
        .map((r) => r.row);
    }
    function defaults() {
      const q = current(),
        values = new Map(),
        skip = new Set();
      const walk = (rules, logic) => {
        if (logic === "or" && rules.length > 1) return;
        for (const rule of rules) {
          if (rule.rules) {
            walk(rule.rules, rule.logic);
            continue;
          }
          const { key, op } = rule;
          if (
            key === "title" ||
            skip.has(key) ||
            ![
              "eq",
              "includes",
              "checked",
              "unchecked",
              "on",
              "today",
              "tomorrow",
              "yesterday",
            ].includes(op)
          )
            continue;
          const type = fieldType(key);
          const next =
            op === "checked" || op === "unchecked"
              ? op === "checked"
              : relative.includes(op)
                ? bounds(op, new Date())[0]
                : type === "number"
                  ? Number(rule.value)
                  : rule.value;
          if (type === "multi_select")
            values.set(key, [
              ...new Set([...(values.get(key) || []), String(next)]),
            ]);
          else if (values.has(key) && values.get(key) !== next) {
            skip.add(key);
            values.delete(key);
          } else values.set(key, next);
        }
      };
      walk(q.filters, q.logic);
      return Object.fromEntries(values);
    }
    const countRules = (q) =>
      q.filters.reduce((total, rule) => total + (rule.rules?.length || 1), 0);
    const getSort = (key) =>
      current().sorts.find((s) => s.key === key)?.dir || null;
    function sortBy(key, descending = false) {
      if (!usableField(key) || !keys().includes(key)) return;
      const q = current(),
        dir = descending ? "desc" : "asc";
      const sorts = [
        { key, dir },
        ...q.sorts.filter((s) => s.key !== key),
      ].slice(0, limits.sorts);
      commit({ ...q, sorts });
    }
    const dateFormat = new Intl.DateTimeFormat(locale, {
      day: "numeric",
      month: "short",
      year: "numeric",
    });
    const numFormat = new Intl.NumberFormat(locale, {
      maximumFractionDigits: 12,
    });
    const chipText = (key, v) =>
      dates.has(fieldType(key)) && toDay(v)
        ? dateFormat.format(new Date(toDay(v) + "T00:00:00"))
        : fieldType(key) === "number"
          ? numFormat.format(Number(v))
          : option(key, v);
    const clause = (r) =>
      tr(labels[r.op]) +
      (noOperand.has(r.op)
        ? ""
        : " " +
          chipText(r.key, r.value) +
          (r.op === "between" ? " – " + chipText(r.key, r.value2) : ""));
    function filterLabel() {
      const q = current(),
        n = countRules(q);
      if (n !== 1) return n ? esc(tr("{0} filtres", n)) : "";
      const r = q.filters[0].rules?.[0] || q.filters[0];
      return esc(
        fieldName(r.key) +
          " · " +
          (["eq", "includes"].includes(r.op)
            ? chipText(r.key, r.value)
            : clause(r)),
      );
    }
    function sortLabel() {
      const { sorts } = current();
      if (!sorts.length) return "";
      return esc(
        sorts.length === 1
          ? fieldName(sorts[0].key) +
              " · " +
              tr(sorts[0].dir === "asc" ? "Croissant" : "Décroissant")
          : tr("{0} tris", sorts.length),
      );
    }

    const caption = (s) => `<div class="ndb-caption">${esc(s)}</div>`;
    const fieldButton = (attr, key, trailing = "") =>
      `<button type="button" ${attr}>${typeIcon(fieldType(key))}<span>${esc(fieldName(key))}</span>${trailing}${svg("right")}</button>`;
    const searchBar = (placeholder) =>
      `<label class="ndb-search">${svg("search")}<input type="search" data-rule-search data-autofocus aria-label="${esc(placeholder)}" placeholder="${esc(placeholder)}"></label>`;
    function attachSearch(selector) {
      const search = pop.querySelector("[data-rule-search]");
      if (!search) return;
      const nodes = Array.from(pop.querySelectorAll(selector)),
        terms = nodes.map((b) => fold(b.textContent));
      search.oninput = () => {
        const needle = fold(search.value.trim());
        let n = 0;
        nodes.forEach((b, i) => {
          b.hidden = !terms[i].includes(needle);
          b.disabled = b.hidden;
          if (!b.hidden) n++;
        });
        const empty = pop.querySelector("[data-rule-none]");
        if (empty) empty.hidden = !!n;
      };
      search.onkeydown = (e) => {
        if (e.isComposing || !["Enter", "ArrowDown"].includes(e.key)) return;
        e.stopPropagation();
        e.preventDefault();
        const hit = nodes.find((b) => !b.hidden);
        if (e.key === "Enter") hit?.click();
        else hit?.focus();
      };
    }
    const noMatch = () =>
      `<div data-rule-none hidden class="ndb-caption">${esc(tr("Aucun résultat"))}</div>`;
    function pickField(isSort, available, goBack, pick, heading) {
      const title = heading || tr(isSort ? "Trier par" : "Filtrer par");
      const attr = isSort ? "sort-key" : "criterion";
      paintMenu(
        back(title) +
          (available.length > 7
            ? searchBar(tr("Rechercher une propriété…"))
            : "") +
          available
            .map((key) => fieldButton(`data-${attr}="${esc(key)}"`, key))
            .join("") +
          noMatch(),
        goBack,
        (d) => {
          const k = d[isSort ? "sortKey" : "criterion"];
          if (available.includes(k)) pick(k);
        },
      );
      attachSearch(`[data-${attr}]`);
    }
    const countMatches = (n) => tr(n === 1 ? "{0} fiche" : "{0} fiches", n);
    function editor(start, goBack, save, copy = {}) {
      const rule = { ...start },
        k = rule.key,
        type = fieldType(k),
        isDate = dates.has(type),
        isNumber = type === "number";
      const available = operators(type);
      const optionMap = new Map(
        (field(k).options || []).map((o) => [String(o.name), o.color]),
      );
      if (choices.has(type)) {
        for (const row of db.rows)
          for (const x of splitValues(value(row, k)))
            if (usable(x) && !optionMap.has(String(x)))
              optionMap.set(String(x), "gray");
      }
      const options = [...optionMap.keys()];
      const inputType = isDate ? "date" : isNumber ? "number" : "text";
      function input(key) {
        const title =
          rule.op !== "between"
            ? copy.value || tr("Valeur du filtre")
            : tr(key === "value" ? "De" : "À");
        return `<label><span>${esc(title)}</span><input type="${inputType}" data-rule-input="${key}" ${isNumber ? 'step="any" inputmode="decimal"' : ""} ${key === "value" ? "data-autofocus" : ""} required maxlength="1000" value="${esc(rule[key] ?? "")}"></label>`;
      }
      function chip(v) {
        const color = optionMap.get(v);
        const tone =
          /^(gray|brown|orange|yellow|green|blue|purple|pink|red|default)$/.test(
            color,
          )
            ? color
            : "gray";
        return `<span class="qr-pill ndb-tint-${tone}">${type === "status" ? "<i></i>" : ""}${esc(option(k, v))}</span>`;
      }
      function operatorsMenu() {
        paintMenu(
          back(tr("Condition")) +
            chooser(
              tr("Condition"),
              "rule-op",
              available.map((op) => [op, tr(labels[op])]),
              rule.op,
            ),
          paint,
          (d) => {
            if (!available.includes(d.ruleOp)) return;
            rule.op = d.ruleOp;
            if (noOperand.has(rule.op)) {
              save({ key: k, op: rule.op });
              return;
            }
            if (rule.op !== "between") delete rule.value2;
            paint();
          },
        );
      }
      function paint() {
        const selected = choices.has(type),
          check = type === "checkbox";
        const valueFree = noOperand.has(rule.op);
        let body = back(fieldName(k));
        if (check) {
          body += chooser(
            tr("Condition"),
            "rule-op",
            available.map((op) => [op, tr(labels[op]), svg("checkbox")]),
            rule.op,
          );
        } else {
          body +=
            navItem("data-rule-operator", "filter", tr(labels[rule.op])) +
            divider;
          if (selected && !valueFree) {
            body +=
              (options.length > 7
                ? searchBar(tr("Rechercher une valeur…"))
                : "") +
              options
                .map(
                  (v, i) =>
                    `<button type="button" data-filter-value="${i}" aria-pressed="${rule.value === v}">${chip(v)}${rule.value === v ? svg("check") : ""}</button>`,
                )
                .join("") +
              (options.length
                ? noMatch()
                : caption(tr("Aucune valeur disponible")));
          } else if (!valueFree) {
            body += `<div class="qr-values">${input("value")}${rule.op === "between" ? input("value2") : ""}<div role="alert" data-prop-error></div></div>
             <div class="ndb-save-row"><button type="button" data-rule-cancel>${esc(tr("Annuler"))}</button><button type="button" data-rule-save class="ndb-primary">${esc(tr("Appliquer"))}</button></div>`;
            if (isDate) {
              body +=
                caption(tr("Dates relatives")) +
                relative
                  .map((op) =>
                    navItem(
                      `data-relative="${op}"`,
                      "calendar",
                      tr(labels[op]),
                      "",
                      false,
                    ),
                  )
                  .join("");
            }
          } else
            body += caption(
              copy.hint ||
                tr("Choisissez une autre condition pour modifier ce filtre."),
            );
        }
        function submit() {
          const next = { key: k, op: rule.op };
          const info = pop.querySelector("[data-prop-error]");
          if (!info) return;
          info.textContent = "";
          for (const el of pop.querySelectorAll("[data-rule-input]")) {
            const x = el.value.trim();
            if (!validOperand(type, x)) {
              info.textContent = tr("Saisissez une valeur valide.");
              el.focus();
              return;
            }
            next[el.dataset.ruleInput] = isNumber ? Number(x) : x;
          }
          if (next.op === "between" && next.value > next.value2) {
            info.textContent = tr(
              "La seconde valeur doit être supérieure ou égale à la première.",
            );
            return;
          }
          save(next);
        }
        paintMenu(body, goBack, (d) => {
          if ("ruleOperator" in d) return operatorsMenu();
          if ("filterValue" in d && options[+d.filterValue] != null)
            return save({
              key: k,
              op: rule.op,
              value: options[+d.filterValue],
            });
          if ("relative" in d && relative.includes(d.relative))
            return save({ key: k, op: d.relative });
          if (check && available.includes(d.ruleOp))
            return save({ key: k, op: d.ruleOp });
          if ("ruleSave" in d) return submit();
          if ("ruleCancel" in d) return goBack();
        });
        if (selected) attachSearch("[data-filter-value]");
        for (const el of pop.querySelectorAll("[data-rule-input]")) {
          el.oninput = () => {
            rule[el.dataset.ruleInput] = el.value;
          };
          el.onkeydown = (e) => {
            if (e.key === "Enter" && !e.isComposing) {
              e.preventDefault();
              e.stopPropagation();
              submit();
            }
          };
        }
      }
      paint();
    }
    function filterMenu(parentFn, key) {
      const parent = parentFn || closeMenu;

      const matchMode = (
        logic,
      ) => `<div class="qr-logic" role="group" aria-label="${esc(tr("Combiner les conditions"))}">
       <button type="button" data-logic="and" aria-pressed="${logic === "and"}">${esc(tr("Toutes (ET)"))}</button>
       <button type="button" data-logic="or" aria-pressed="${logic === "or"}">${esc(tr("Au moins une (OU)"))}</button>
     </div>`;
      const item = (r, i) => {
        const group = !!r.rules;
        const name = group ? tr("Groupe de filtres") : fieldName(r.key);
        const details = group
          ? r.rules
              .map((x) => fieldName(x.key) + " " + clause(x))
              .join(r.logic === "or" ? tr(" ou ") : tr(" et "))
          : clause(r);
        return `<div class="qr-rule"><button type="button" data-edit-filter="${i}" title="${esc(name + " · " + details)}">${group ? svg("filter") : typeIcon(fieldType(r.key))}<span><b>${esc(name)}</b><small>${esc(details)}</small></span></button>${iconButton(`data-remove-filter="${i}"`, "close", tr("Retirer le filtre {0}", name))}</div>`;
      };
      function root() {
        const q = current();
        if (!q.filters.length)
          return pickField(false, keys(), parent, (k) => first(k, root));
        return show();
      }
      function first(k, goBack) {
        const initial = { key: k, op: operators(fieldType(k))[0] };
        editor(initial, goBack, (r) => {
          const q = current();
          commit({ ...q, filters: [...q.filters, r] });
          draw();
          parent();
        });
      }
      function show(index = null) {
        const q = current(),
          nested = index !== null;
        const collection = nested ? q.filters[index] : q;
        if (!collection) return root();
        const rules = nested ? collection.rules : q.filters;
        const again = () => show(index);
        const persist = (next, logic = collection.logic) => {
          if (nested) {
            const filters = q.filters.slice();
            if (next.length) filters[index] = { logic, rules: next };
            else filters.splice(index, 1);
            commit({ ...q, filters });
          } else commit({ ...q, logic, filters: next });
          draw();
          if (!next.length) return nested ? root() : parent();
          again();
        };
        const add = () =>
          pickField(false, keys(), again, (k) =>
            editor({ key: k, op: operators(fieldType(k))[0] }, add, (r) =>
              persist([...rules, r]),
            ),
          );
        const addGroup = () =>
          pickField(false, keys(), again, (k) =>
            editor(
              { key: k, op: operators(fieldType(k))[0] },
              addGroup,
              (r) => {
                commit({
                  ...q,
                  filters: [
                    ...rules,
                    { logic: q.logic === "or" ? "and" : "or", rules: [r] },
                  ],
                });
                draw();
                show(rules.length);
              },
            ),
          );
        const total = countRules(q);
        paintMenu(
          back(tr(nested ? "Groupe de filtres" : "Filtres")) +
            (rules.length > 1 || nested ? matchMode(collection.logic) : "") +
            rules.map(item).join("") +
            divider +
            (total < limits.filters
              ? navItem("data-add-filter", "plus", tr("Ajouter un filtre")) +
                (!nested
                  ? navItem("data-add-group", "filter", tr("Ajouter un groupe"))
                  : "")
              : "") +
            navItem(
              "data-clear-filters",
              "close",
              tr(nested ? "Supprimer le groupe" : "Effacer les filtres"),
              "",
              false,
            ) +
            `<div class="qr-count">${esc(countMatches((ctx.visible ? ctx.visible() : apply(db.rows)).length))}</div>`,
          nested ? root : parent,
          (d) => {
            if ("logic" in d && collection.logic !== d.logic)
              return persist(rules, mode(d.logic));
            if ("clearFilters" in d) return persist([]);
            if ("addFilter" in d) return add();
            if ("addGroup" in d) return addGroup();
            if ("removeFilter" in d)
              return persist(rules.filter((_, i) => i !== +d.removeFilter));
            if ("editFilter" in d) {
              const idx = +d.editFilter,
                selected = rules[idx];
              if (selected?.rules) return show(idx);
              if (selected)
                editor(selected, again, (edited) =>
                  persist(rules.map((r, i) => (i === idx ? edited : r))),
                );
            }
          },
        );
      }
      if (key && keys().includes(key)) {
        const q = current();
        const matches = q.filters
          .flatMap((rule) => rule.rules || [rule])
          .filter((rule) => rule.key === key);
        if (matches.length > 1) return root();
        if (matches.length === 1) {
          const [selected] = matches;
          return editor(selected, parent, (next) => {
            const replace = (rule) => (rule === selected ? next : rule);
            const filters = q.filters.map((rule) =>
              rule.rules
                ? { ...rule, rules: rule.rules.map(replace) }
                : replace(rule),
            );
            commit({ ...q, filters });
            draw();
            parent();
          });
        }
        if (countRules(q) < limits.filters) return first(key, parent);
      }
      return root();
    }
    function sortMenu(parentFn) {
      const parent = parentFn || closeMenu;
      const direction = (dir) =>
        tr(dir === "desc" ? "Décroissant" : "Croissant");
      const arrow = (up) =>
        `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${up ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"}"/></svg>`;
      const move = (i, key, up) => {
        const title = esc(
          tr(
            up ? "Remonter le tri {0}" : "Descendre le tri {0}",
            fieldName(key),
          ),
        );
        return `<button type="button" data-sort-${up ? "up" : "down"}="${i}" title="${title}" aria-label="${title}">${arrow(up)}</button>`;
      };
      function edit(key, goBack) {
        const q = current(),
          index = q.sorts.findIndex((s) => s.key === key);
        paintMenu(
          back(fieldName(key)) +
            chooser(
              tr("Ordre"),
              "direction",
              ["asc", "desc"].map((dir) => [
                dir,
                direction(dir),
                arrow(dir === "asc"),
              ]),
              q.sorts[index]?.dir,
            ),
          goBack,
          (d) => {
            if (!["asc", "desc"].includes(d.direction)) return;
            const next = { key, dir: d.direction },
              sorts = q.sorts.slice();
            if (index < 0) sorts.push(next);
            else sorts[index] = next;
            commit({ ...q, sorts });
            draw();
            if (!q.sorts.length) return parent();
            root();
          },
        );
      }
      function root() {
        const q = current(),
          sorts = q.sorts,
          available = keys().filter((k) => !sorts.some((s) => s.key === k));
        const add = () =>
          pickField(true, available, sorts.length ? root : parent, (k) =>
            edit(k, add),
          );
        if (!sorts.length) return add();
        const persist = (next) => {
          commit({ ...q, sorts: next });
          draw();
          if (next.length) root();
          else parent();
        };
        const step = (index, direction) => {
          const next = sorts.slice();
          next.splice(index + direction, 0, next.splice(index, 1)[0]);
          persist(next);
        };
        paintMenu(
          back(tr("Tris")) +
            sorts
              .map(
                ({ key, dir }, i) =>
                  `<div class="qr-rule"><button type="button" data-edit-sort="${i}"><strong>${i + 1}</strong><span><b>${esc(fieldName(key))}</b><small>${esc(direction(dir))}</small></span></button>${i ? move(i, key, true) : ""}${i < sorts.length - 1 ? move(i, key, false) : ""}${iconButton(`data-remove-sort="${i}"`, "close", tr("Retirer le tri {0}", fieldName(key)))}</div>`,
              )
              .join("") +
            divider +
            (available.length && sorts.length < limits.sorts
              ? navItem("data-add-sort", "plus", tr("Ajouter un tri"))
              : "") +
            navItem(
              "data-clear-sorts",
              "close",
              tr("Effacer les tris"),
              "",
              false,
            ),
          parent,
          (d) => {
            if ("editSort" in d) edit(sorts[+d.editSort].key, root);
            else if ("addSort" in d) add();
            else if ("removeSort" in d)
              persist(sorts.filter((s, i) => i !== +d.removeSort));
            else if ("sortUp" in d) step(+d.sortUp, -1);
            else if ("sortDown" in d) step(+d.sortDown, 1);
            else if ("clearSorts" in d) persist([]);
          },
        );
      }
      root();
    }
    return Object.freeze({
      // View colors use exactly the same typed comparisons as filters without
      // reading or writing db.query, or applying its sorting and matching mode.
      condition: Object.freeze({
        clause,
        predicate,
        editor,
        validate: (filters) => current({ filters }).filters,
        pick: (heading, goBack, choose) =>
          pickField(
            false,
            keys().filter(usableField),
            goBack,
            (key) => choose({ key, op: operators(fieldType(key))[0] }),
            heading,
          ),
      }),
      apply,
      filterMenu,
      sortMenu,
      sortBy,
      getSort,
      renameOption,
      removeField,
      clear: () => commit({ logic: "and", filters: [], sorts: [] }),
      clearSorts: () => commit({ ...current(), sorts: [] }),
      count: () => {
        const q = current();
        return countRules(q) + q.sorts.length;
      },
      hasFilters: () => !!current().filters.length,
      hasSorts: () => !!current().sorts.length,
      filterLabel,
      sortLabel,
      defaults,
    });
  }
  (typeof window === "undefined" ? globalThis : window).AtlasQueryRules =
    Object.freeze({ create });
})();
