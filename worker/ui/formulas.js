// Same evaluator on the Worker and in the browser. The grammar has no JS,
// object lookup, network, or loops. Property reads are limited to this row.
((root) => {
  "use strict";
  const builtins = {
    title: ["Name", "Title", "Nom", "Titre", "Nombre", "Título"],
    status: ["Status", "Statut", "Estado"],
    priority: ["Priority", "Priorité", "Prioridad"],
    due: ["Due date", "Date limite", "Échéance", "Vencimiento", "Fecha límite"],
    assignee: ["Assignee", "Assign to", "Responsable", "Asignado a"],
  };
  const tr = (s, ...args) =>
    root.AtlasI18n?.t?.(s, ...args) ??
    s.replace(/\{(\d+)\}/g, (_, n) => args[n]);
  const priority = {
    "||": 1,
    "&&": 2,
    "==": 3,
    "!=": 3,
    "=": 3,
    ">": 4,
    "<": 4,
    "<=": 4,
    ">=": 4,
    "+": 5,
    "-": 5,
    "*": 6,
    "/": 6,
    "%": 6,
    "^": 7,
  };
  const signatures = {
    prop: 1,
    if: 3,
    concat: [1, 64],
    length: 1,
    upper: 1,
    lower: 1,
    trim: 1,
    format: 1,
    contains: 2,
    startswith: 2,
    endswith: 2,
    empty: 1,
    not: 1,
    and: [1, 64],
    or: [1, 64],
    sum: [1, 64],
    min: [1, 64],
    max: [1, 64],
    average: [1, 64],
    abs: 1,
    round: [1, 2],
    floor: 1,
    ceil: 1,
    tonumber: 1,
    now: 0,
    today: 0,
    datebetween: 3,
    dateadd: 3,
    year: 1,
    month: 1,
    day: 1,
    join: 2,
  };
  const cache = new Map();
  const fail = (key, arg) => {
    throw Object.assign(Error(key), { key, arg: arg ?? "" });
  };
  function message(err) {
    switch (err.key) {
      case "field":
        return tr("Propriété inconnue : {0}", err.arg);
      case "cycle":
        return tr("Référence circulaire");
      case "limit":
        return tr("Formule trop complexe");
      case "args":
        return tr("Vérifiez les arguments de {0}", err.arg);
      case "fn":
        return tr("Fonction inconnue : {0}", err.arg);
      case "empty":
        return tr("Saisissez une formule");
      case "zero":
        return tr("Division par zéro");
      case "number":
        return tr("Nombre attendu");
      case "date":
        return tr("Date ou unité invalide");
      default:
        return tr("Syntaxe incorrecte à la position {0}", err.arg || 1);
    }
  }
  function parse(input) {
    if (typeof input !== "string" || !input.trim()) fail("empty");
    if (input.length > 2000) fail("limit");
    if (cache.has(input)) return cache.get(input);
    const tok =
      /\s+|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\[(?:[^\]\\]|\\.)+\]|(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?|[\p{L}_][\p{L}\d_]*|&&|\|\||==|!=|>=|<=|[()!,+\-*/%^=<>]/uy;
    const tokens = [];
    let index = 0;
    while (index < input.length) {
      tok.lastIndex = index;
      const hit = tok.exec(input);
      if (!hit) fail("syntax", index + 1);
      if (!/^\s/.test(hit[0])) tokens.push({ s: hit[0], at: index });
      if (tokens.length > 320) fail("limit");
      index = tok.lastIndex;
    }
    let at = tokens[0]?.s === "=" ? 1 : 0;
    const peek = () => tokens[at]?.s;
    const invalid = () => fail("syntax", (tokens[at]?.at ?? input.length) + 1);
    const need = (c) => {
      if (peek() !== c) invalid();
      at++;
    };
    const refs = [];
    function ref(k, start, end) {
      if (!k.trim()) fail("field", k);
      const v = { key: k, start, end };
      refs.push(v);
      return v;
    }
    function expression(min = 0, depth = 0) {
      if (depth > 32) fail("limit");
      const token = tokens[at++];
      if (!token) invalid();
      const raw = token.s,
        lower = raw.toLowerCase();
      let lhs;
      if (raw === "(") {
        lhs = expression(0, depth + 1);
        need(")");
      } else if (["-", "+", "!"].includes(raw))
        lhs = { op: "unary" + raw, args: [expression(8, depth + 1)] };
      else if (/^[\d.]/.test(raw)) lhs = { literal: Number(raw) };
      else if (/^["']/.test(raw))
        lhs = {
          literal: raw
            .slice(1, -1)
            .replace(/\\(.)/g, (_, v) =>
              v === "n" ? "\n" : v === "t" ? "\t" : v,
            ),
        };
      else if (raw[0] === "[")
        lhs = ref(
          raw.slice(1, -1).replace(/\\(.)/g, "$1"),
          token.at,
          token.at + raw.length,
        );
      else if (["true", "false"].includes(lower))
        lhs = { literal: lower === "true" };
      else if (peek() === "(") {
        if (!Object.hasOwn(signatures, lower)) fail("fn", raw);
        at++;
        const args = [];
        if (peek() !== ")")
          while (true) {
            args.push(expression(0, depth + 1));
            if (peek() !== ",") break;
            at++;
          }
        need(")");
        const size = signatures[lower],
          [lo, hi] = Array.isArray(size) ? size : [size, size];
        if (args.length < lo || args.length > hi) fail("args", raw);
        if (lower === "prop") {
          if (typeof args[0].literal !== "string") fail("args", "prop");
          lhs = ref(args[0].literal, token.at, tokens[at - 1].at + 1);
        } else lhs = { op: lower, args };
      } else if (/^[\p{L}_]/u.test(raw))
        lhs = ref(raw, token.at, token.at + raw.length);
      else fail("syntax", token.at + 1);
      while (true) {
        const op = peek();
        if (!Object.hasOwn(priority, op) || priority[op] < min) break;
        at++;
        lhs = {
          op,
          args: [
            lhs,
            expression(priority[op] + (op === "^" ? 0 : 1), depth + 1),
          ],
        };
      }
      return lhs;
    }
    const ast = expression();
    if (at < tokens.length) invalid();
    const out = { ast, refs };
    if (cache.size >= 200) cache.delete(cache.keys().next().value);
    cache.set(input, out);
    return out;
  }
  const fmt = (v) => (Array.isArray(v) ? v.join(", ") : String(v ?? ""));
  const num = (v) => {
    if (!Number.isFinite(Number(v))) fail("number");
    return Number(v);
  };
  const date = (v) => {
    const s = String(v).split("/")[0];
    const d = new Date(/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(s) ? s + "Z" : s);
    if (!Number.isFinite(+d)) fail("date");
    return d;
  };
  const units = {
    minutes: 60000,
    hours: 3600000,
    days: 86400000,
    weeks: 604800000,
  };
  function calculate(op, vs) {
    const [a, b, c] = vs;
    switch (op) {
      case "unary!":
      case "not":
        return !a;
      case "unary-":
        return -num(a);
      case "unary+":
      case "tonumber":
        return num(a);
      case "+":
        return typeof a === "string" || typeof b === "string"
          ? fmt(a) + fmt(b)
          : num(a) + num(b);
      case "-":
        return num(a) - num(b);
      case "*":
        return num(a) * num(b);
      case "/":
      case "%":
        if (num(b) === 0) fail("zero");
        return op === "/" ? num(a) / num(b) : num(a) % num(b);
      case "^":
        return Math.pow(num(a), num(b));
      case "==":
      case "=":
        return a === b;
      case "!=":
        return a !== b;
      case ">":
        return a > b;
      case "<":
        return a < b;
      case ">=":
        return a >= b;
      case "<=":
        return a <= b;
      case "length":
        return Array.isArray(a) ? a.length : Array.from(fmt(a)).length;
      case "contains":
        return Array.isArray(a) ? a.includes(b) : fmt(a).includes(fmt(b));
      case "startswith":
        return fmt(a).startsWith(fmt(b));
      case "endswith":
        return fmt(a).endsWith(fmt(b));
      case "join":
        if (!Array.isArray(a) || fmt(b).length > 80) fail("args", "join");
        return a.join(fmt(b));
      case "concat":
        return vs.map(fmt).join("");
      case "format":
        return fmt(a);
      case "empty":
        return a == null || a === "" || (Array.isArray(a) && a.length === 0);
      case "lower":
        return fmt(a).toLowerCase();
      case "upper":
        return fmt(a).toUpperCase();
      case "trim":
        return fmt(a).trim();
      case "min":
      case "max":
        return Math[op](...vs.map(num));
      case "sum":
      case "average":
        return (
          vs.reduce((acc, v) => acc + num(v), 0) /
          (op === "sum" ? 1 : vs.length)
        );
      case "round": {
        const n = Math.pow(
          10,
          Math.max(-10, Math.min(10, Math.trunc(num(b ?? 0)))),
        );
        return Math.round(num(a) * n) / n;
      }
      case "ceil":
      case "floor":
      case "abs":
        return Math[op](num(a));
      case "now":
        return new Date().toISOString();
      case "today":
        return new Date().toISOString().slice(0, 10);
      case "year":
        return date(a).getUTCFullYear();
      case "month":
        return date(a).getUTCMonth() + 1;
      case "day":
        return date(a).getUTCDate();
      case "dateadd":
      case "datebetween": {
        const u = String(c).toLowerCase();
        if (!Object.hasOwn(units, u)) fail("date");
        if (op === "datebetween")
          return Math.trunc((date(a).getTime() - date(b).getTime()) / units[u]);
        const d = new Date(+date(a) + num(b) * units[u]);
        if (!Number.isFinite(+d)) fail("date");
        return d
          .toISOString()
          .slice(0, !String(a).includes("T") && units[u] >= 86400000 ? 10 : 16);
      }
      default:
        fail("syntax");
    }
  }
  const blocked = new Set([
    "__proto__",
    "prototype",
    "constructor",
    "id",
    "deleted",
    "notes",
    "notesHTML",
    "notionMedia",
    "recordSupplement",
    "attachments",
    "comments",
    "emoji",
    "background",
    "cover",
    "coverPosition",
    "coverImage",
    "coverStyle",
    "cellStyles",
    "icon",
  ]);
  function run(db, row, proposal, check = false) {
    const fields = (db.properties || []).filter(
      (f) => !blocked.has(f.id) && f.id !== proposal.id,
    );
    fields.push(proposal);
    const lookup = (name) => {
      const field =
        fields.find((f) => f.id === name) ||
        fields.find((f) => f.name === name);
      if (field) return field;
      const token = name.toLowerCase();
      const match = Object.keys(builtins).find(
        (k) =>
          k === token || builtins[k].some((v) => v.toLowerCase() === token),
      );
      if (match) return { id: match };
      fail("field", name);
    };
    const visiting = new Set(),
      memo = new Map();
    let budget = 1800;
    function read(f) {
      if (f.type !== "formula") {
        const key =
          Object.keys(builtins).find(
            (k) =>
              k !== "title" &&
              db.fieldAliases?.[k] === f.id &&
              Object.hasOwn(row, k),
          ) ?? f.id;
        const v = Object.hasOwn(row, key) ? row[key] : "";
        if (v && typeof v === "object" && !Array.isArray(v))
          fail("args", "prop");
        if (Array.isArray(v) && v.length > 1000) fail("limit");
        if (typeof v === "string" && v.length > 20000) fail("limit");
        return v ?? "";
      }
      if (visiting.has(f.id)) fail("cycle");
      if (memo.has(f.id)) return memo.get(f.id);
      if (visiting.size >= 20) fail("limit");
      visiting.add(f.id);
      const { ast, refs } = parse(f.formula);
      const result = check
        ? (refs.forEach((r) => read(lookup(r.key))), true)
        : visit(ast);
      visiting.delete(f.id);
      memo.set(f.id, result);
      return result;
    }
    function visit(n) {
      if (--budget < 0) fail("limit");
      if (n.key) return read(lookup(n.key));
      if (Object.hasOwn(n, "literal")) return n.literal;
      if (n.op === "if")
        return visit(n.args[0]) ? visit(n.args[1]) : visit(n.args[2]);
      if (n.op === "&&" || n.op === "and")
        return n.args.every((v) => !!visit(v));
      if (n.op === "||" || n.op === "or") return n.args.some((v) => !!visit(v));
      const result = calculate(n.op, n.args.map(visit));
      if (typeof result === "number" && !Number.isFinite(result))
        fail("number");
      if (typeof result === "string" && result.length > 20000) fail("limit");
      return result;
    }
    const v = read(proposal);
    if (typeof v === "number" && !Number.isFinite(v)) fail("number");
    return Array.isArray(v) ? fmt(v) : v;
  }
  function error(db, proposal) {
    try {
      run(db, {}, proposal, true);
      return "";
    } catch (err) {
      return message(err);
    }
  }
  function value(db, row, key) {
    const f = db.properties?.find((f) => f.id === key);
    if (f?.type !== "formula") return row[key] ?? "";
    try {
      return run(db, row, f);
    } catch (e) {
      return e.key === "zero"
        ? "#DIV/0!"
        : e.key === "cycle"
          ? "#CYCLE!"
          : e.key === "field"
            ? "#REF!"
            : "#ERROR!";
    }
  }
  function rename(db, oldName, newName) {
    if (!oldName || oldName === newName) return;
    for (const f of db.properties || []) {
      if (f.type !== "formula") continue;
      try {
        const refs = parse(f.formula).refs;
        for (const r of [...refs].reverse())
          if (r.key === oldName)
            f.formula =
              f.formula.slice(0, r.start) +
              "prop(" +
              JSON.stringify(newName) +
              ")" +
              f.formula.slice(r.end);
      } catch {}
    }
  }
  root.AtlasFormulas = { error, value, run, rename, message, builtins };
})(globalThis);
