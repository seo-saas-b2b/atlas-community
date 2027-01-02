import "./ui/formulas.js";
// Public workspace model shared by the REST and MCP adapters. Never serialize
// a full database (which contains imported markup, attachments and metadata).
export const types = [
  "text",
  "number",
  "select",
  "multi_select",
  "status",
  "person",
  "date",
  "datetime",
  "checkbox",
  "url",
  "email",
  "phone",
  "formula",
];
export const colors = [
  "default",
  "gray",
  "brown",
  "orange",
  "yellow",
  "green",
  "blue",
  "purple",
  "pink",
  "red",
];
export const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const choices = new Set(["select", "multi_select", "status"]);
const defaults = [
  { id: "title", name: "Nom", type: "text" },
  {
    id: "status",
    name: "Statut",
    type: "status",
    options: [
      { name: "À faire", color: "gray" },
      { name: "En cours", color: "blue" },
      { name: "En revue", color: "yellow" },
      { name: "Terminé", color: "green" },
      { name: "Sans statut", color: "default" },
    ],
  },
  {
    id: "priority",
    name: "Priorité",
    type: "select",
    options: [
      { name: "Haute", color: "red" },
      { name: "Moyenne", color: "orange" },
      { name: "Basse", color: "blue" },
      { name: "Non définie", color: "default" },
    ],
  },
  { id: "due", name: "Échéance", type: "date" },
  { id: "assignee", name: "Responsable", type: "person" },
];
const builtIn = new Set(defaults.map((f) => f.id));
const internal = new Set([
  "__proto__",
  "constructor",
  "prototype",
  "id",
  "deleted",
  "atlasArchived",
  "nextOffset",
  "notesHTML",
  "notionMedia",
  "recordSupplement",
  "comments",
  "attachments",
  "notes",
  "emoji",
  "icon",
  "cover",
  "coverPosition",
  "coverImage",
  "coverPhoto",
  "coverStyle",
  "cellStyles",
  "background",
]);
const customFields = (db) =>
  (Array.isArray(db.properties) ? db.properties : []).filter(
    (f) =>
      typeof f?.id === "string" && !internal.has(f.id) && !builtIn.has(f.id),
  );
// Only declared cell fields may participate in reads, including formulas and
// saved view predicates. Leave the stored schema intact for editor saves.
export function readDatabase(db) {
  return {
    ...db,
    properties: customFields(db).map((field) => ({
      ...field,
      name: typeof field.name === "string" ? field.name : field.id,
      type: typeof field.type === "string" ? field.type : "text",
      formula: typeof field.formula === "string" ? field.formula : "",
    })),
    rows: db.rows.filter((row) => !row.deleted && !row.atlasArchived),
  };
}
function aliases(db) {
  const custom = new Set(customFields(db).map((f) => f.id));
  return Object.fromEntries(
    Object.entries(db.fieldAliases || {}).filter(
      ([id, k]) => builtIn.has(id) && id !== "title" && custom.has(k),
    ),
  );
}
const plainObject = (x) => x && typeof x === "object" && !Array.isArray(x);
// Validate grants against the current schema, never against display names.
export function validateWriteFields(db, value) {
  if (value == null) return null;
  if (
    !Array.isArray(db?.rows) ||
    !Array.isArray(value) ||
    !value.length ||
    new TextEncoder().encode(JSON.stringify(value)).length > 16384
  )
    fail("Liste de champs modifiables invalide.");
  const fields = customFields(db);
  const ids = new Set([...builtIn, "notes", "emoji", "background"]);
  const aliasIds = new Set(Object.values(aliases(db)));
  for (const field of fields) {
    if (
      !aliasIds.has(field.id) &&
      types.includes(field.type) &&
      field.type !== "formula"
    )
      ids.add(field.id);
  }
  // Ambiguous or malformed schemas must not grant an unexpected field.
  const counts = new Map();
  for (const field of fields)
    counts.set(field.id, (counts.get(field.id) || 0) + 1);
  if (
    value.some(
      (id) => typeof id !== "string" || !ids.has(id) || counts.get(id) > 1,
    ) ||
    new Set(value).size !== value.length
  )
    fail("Liste de champs modifiables invalide.");
  return [...value];
}
// Read grants use the same canonical cell IDs as write grants, excluding
// decorations and record content. Revalidate against the current schema.
export function validateReadFields(db, value) {
  if (value == null) return null;
  const fields = validateWriteFields(db, value);
  if (fields.some((id) => ["notes", "emoji", "background"].includes(id)))
    fail("Liste de champs lisibles invalide.");
  return fields;
}
const optionColor = (c) => (colors.includes(c) ? c : "default");
function colorValue(c) {
  if (!colors.includes(c))
    fail("Couleur invalide. Valeurs autorisées : " + colors.join(", ") + ".");
  return c;
}
function nameValue(name) {
  if (
    typeof name !== "string" ||
    !name ||
    name !== name.trim() ||
    name.length > 120 ||
    /[\u0000-\u001f<>]/.test(name)
  )
    fail("Nom de propriété ou d’option invalide (1 à 120 caractères).");
  return name;
}
function describe(db, field) {
  const { id, name, type } = field;
  const result = {
    id,
    name,
    type,
    color: optionColor(db.fieldColors?.[id] ?? field.color),
  };
  if (type === "formula") {
    result.formula = String(field.formula || "");
    result.readOnly = true;
  }
  if (choices.has(type)) {
    const options = new Map();
    const source =
      builtIn.has(id) && db.fieldOptions?.[id]?.length
        ? db.fieldOptions[id]
        : field.options;
    if (Array.isArray(source))
      for (const opt of source) {
        const label = typeof opt === "string" ? opt : opt?.name;
        if (typeof label === "string" && label)
          options.set(label, {
            name: label,
            color: optionColor(opt?.color),
            ...(id === "status" && typeof opt.done === "boolean"
              ? { done: opt.done }
              : {}),
          });
      }
    // Existing selected values remain visible even in older imports without a catalog.
    for (const row of db.rows) {
      if (row.deleted || row.atlasArchived) continue;
      for (const value of Array.isArray(row[id]) ? row[id] : [row[id]]) {
        if (typeof value === "string" && value && !options.has(value))
          options.set(value, { name: value, color: "default" });
      }
    }
    result.options = [...options.values()];
  }
  return result;
}
export function schema(p, version) {
  const { db } = p;
  if (!Array.isArray(db?.rows))
    fail("Cette page ne contient pas de base de données.");
  const links = aliases(db);
  const builtins = defaults.map((f) => describe(db, f));
  const fields = customFields(db).map((f) => {
    const alias = builtins.find((b) => links[b.id] === f.id);
    return alias
      ? { ...alias, id: f.id, name: f.name, aliasOf: alias.id }
      : describe(db, f);
  });
  return {
    id: p.id,
    title: typeof p.title === "string" ? p.title : "",
    version,
    rows: db.rows.filter((r) => !r.deleted && !r.atlasArchived).length,
    aliases: links,
    builtins,
    fields,
  };
}
// Older imports sometimes store a person or label as an object together with
// account IDs, addresses, resource links and other private provider metadata.
// Only expose its display value. Keep scalar cells and multi-selects typed.
export function cellValue(value, pages, person = false) {
  const display = (v) => {
    if (v !== null && typeof v === "object")
      v =
        [v.plain_text, v.name, v.title].find((s) => typeof s === "string") ??
        "";
    if (typeof v !== "string" || !pages) return v;
    if (person && /^\s*\[\s*\{/.test(v)) {
      try {
        const people = JSON.parse(v);
        if (Array.isArray(people))
          return people
            .map((item) => item?.name ?? item?.plain_text)
            .filter((name) => typeof name === "string")
            .join(", ");
      } catch {
        // A non-JSON label is an ordinary display name.
      }
    }
    return v.includes("user://") ? globalThis.cleanAtlasText(v, pages) : v;
  };
  return Array.isArray(value) ? value.map(display) : display(value);
}
export function customValues(db, row, pages) {
  const values = {};
  const formulas = [];
  for (const f of customFields(db)) {
    if (f.type === "formula") formulas.push(f.id);
    else if (Object.hasOwn(row, f.id))
      values[f.id] = cellValue(row[f.id], pages, f.type === "person");
  }
  for (const [main, key] of Object.entries(aliases(db)))
    if (Object.hasOwn(row, main))
      values[key] = cellValue(row[main], pages, main === "assignee");
  // Compute derived values from the same projected cells, including aliases.
  // An imported person field, for instance, may contain a full directory entry.
  if (formulas.length) {
    const input = { ...values };
    for (const key of builtIn)
      if (Object.hasOwn(row, key))
        input[key] = cellValue(row[key], pages, key === "assignee");
    for (const key of formulas)
      values[key] = globalThis.AtlasFormulas.value(db, input, key);
  }
  return values;
}
// Option changes are additive: omitting a label can never remove it or rewrite cells.
function mergeOptions(field, patch) {
  if (!choices.has(field.type))
    fail("Les options sont réservées aux sélections et aux statuts.");
  if (!Array.isArray(patch) || !patch.length || patch.length > 200)
    fail("Fournissez entre 1 et 200 options.");
  const byName = new Map((field.options ?? []).map((o) => [o.name, o]));
  const seen = new Set();
  for (const opt of patch) {
    if (
      !plainObject(opt) ||
      Object.keys(opt).some((k) => !["name", "color"].includes(k))
    )
      fail("Chaque option doit contenir un nom et, si besoin, une couleur.");
    const name = nameValue(opt.name);
    if (seen.has(name)) fail("Nom d’option en double.");
    seen.add(name);
    const color = Object.hasOwn(opt, "color")
      ? colorValue(opt.color)
      : (byName.get(name)?.color ?? "default");
    byName.set(name, { ...byName.get(name), name, color });
  }
  return [...byName.values()];
}
export function writeField(db, args, creating) {
  const fields = [...defaults, ...customFields(db)];
  const links = aliases(db);
  const target =
    Object.keys(links).find((k) => links[k] === args.propertyId) ??
    args.propertyId;
  const current = creating ? null : fields.find((f) => f.id === target);
  if (!creating && !current) fail("Propriété introuvable.", 404);
  if (
    !creating &&
    args.color === undefined &&
    args.name === undefined &&
    args.formula === undefined &&
    args.options === undefined
  )
    fail("Indiquez le nom, les options ou la couleur à modifier.");
  if (creating && !types.includes(args.type))
    fail("Type de propriété inconnu.");
  if (creating || args.name !== undefined) {
    const name = nameValue(args.name);
    if (current && builtIn.has(current.id))
      fail("Le nom des propriétés intégrées est fixe.");
    if (
      fields.some(
        (f) =>
          f !== current && String(f.name).toLowerCase() === name.toLowerCase(),
      )
    )
      fail("Une propriété porte déjà ce nom.", 409);
  }
  const field = current
    ? { ...current }
    : { id: crypto.randomUUID(), type: args.type, name: args.name };
  if (args.name !== undefined) field.name = args.name;
  if (args.formula !== undefined && field.type !== "formula")
    fail("Cette propriété ne contient pas de formule.");
  if (field.type === "formula" && (creating || args.formula !== undefined)) {
    field.formula = args.formula;
    const err = globalThis.AtlasFormulas.error(db, field);
    if (err) fail(err);
  }
  if (args.color !== undefined) colorValue(args.color);
  if (args.options !== undefined) {
    const base = describe(db, field);
    const saved = builtIn.has(field.id) && db.fieldOptions?.[field.id];
    // Do not turn legacy fallback choices into new kanban columns.
    if (Array.isArray(saved) && saved.length && base.options) {
      const byName = new Map(
        base.options.map((option) => [option.name, option]),
      );
      base.options = saved
        .map((x) => byName.get(typeof x === "string" ? x : x.name))
        .filter(Boolean);
    }
    field.options = mergeOptions(base, args.options);
  } else if (creating && choices.has(field.type)) field.options = [];
  if (current && field.name !== current.name)
    globalThis.AtlasFormulas.rename(db, current.name, field.name);
  if (creating) (db.properties ??= []).push(field);
  else if (!builtIn.has(field.id)) Object.assign(current, field);
  else if (args.options !== undefined)
    (db.fieldOptions ??= {})[field.id] = field.options;
  if (args.color !== undefined) (db.fieldColors ??= {})[field.id] = args.color;
  if (links[field.id]) {
    const alias = fields.find((f) => f.id === links[field.id]);
    if (args.options !== undefined) alias.options = field.options;
    if (args.color !== undefined) db.fieldColors[alias.id] = args.color;
  }
  return describe(db, defaults.find((f) => f.id === field.id) ?? field);
}
function dateValue(value) {
  const parts = value.split("/");
  if (parts.length > 2) return false;
  const times = [];
  for (const part of parts) {
    const match = /^(\d{4})-(\d\d)-(\d\d)(?:T([01]\d|2[0-3]):([0-5]\d))?$/.exec(
      part,
    );
    if (!match || match[1] === "0000") return false;
    const day = part.slice(0, 10),
      ms = Date.parse(day + "T00:00:00Z");
    if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== day)
      return false;
    times.push(
      ms + (Number(match[4] || 0) * 60 + Number(match[5] || 0)) * 60000,
    );
  }
  return parts.length === 1 || times[1] >= times[0];
}
function validate(field, value) {
  const { type, name } = field;
  const invalid = (message) => fail("Propriété « " + name + " » : " + message);
  const known = (v) => field.options?.some((o) => o.name === v);
  if (type === "formula") invalid("Résultat calculé en lecture seule.");
  if (type === "checkbox") {
    if (typeof value !== "boolean") invalid("booléen attendu.");
    return;
  }
  if (type === "number") {
    if (value !== null && !Number.isFinite(value))
      invalid("nombre attendu, ou null pour effacer.");
    return;
  }
  if (type === "multi_select") {
    if (
      !Array.isArray(value) ||
      value.length > 100 ||
      new Set(value).size !== value.length ||
      value.some((v) => !known(v))
    )
      invalid(
        "tableau d’options distinctes attendu. Consultez get_schema ou complétez les options via update_property.",
      );
    return;
  }
  if (typeof value !== "string" || value.length > 20000)
    invalid("texte attendu, 20 000 caractères maximum.");
  if (value === "") {
    if (field.id === "status" || field.id === "priority")
      invalid("option requise.");
    return;
  }
  if (choices.has(type) && !known(value))
    invalid(
      "option inconnue. Consultez get_schema ou complétez les options via update_property.",
    );
  if ((type === "date" || type === "datetime") && !dateValue(value))
    invalid(
      "date locale AAAA-MM-JJ ou AAAA-MM-JJTHH:mm attendue, avec une fin facultative après /.",
    );
  if (type === "url") {
    let url;
    try {
      url = new URL(value);
    } catch {}
    if (!url || !/^https?:\/\//i.test(value) || /[\s<>]/.test(value))
      invalid("URL HTTP ou HTTPS attendue.");
  }
  if (type === "email" && !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value))
    invalid("adresse e-mail attendue.");
}
export function validateRow(db, row, writeFields = null) {
  if (!plainObject(row) || !Object.keys(row).length)
    fail("Une ligne avec au moins une valeur est requise.");
  const fields = new Map(
    [...defaults, ...customFields(db)].map((f) => [f.id, f]),
  );
  const links = aliases(db);
  if (writeFields != null) {
    const allowed = new Set(validateWriteFields(db, writeFields));
    if (Object.keys(row).some((key) => !allowed.has(key)))
      fail("Modification de ce champ non autorisée.", 403);
  }
  row = { ...row };
  for (const [primary, alias] of Object.entries(links)) {
    if (!Object.hasOwn(row, alias)) continue;
    if (Object.hasOwn(row, primary) && row[primary] !== row[alias])
      fail("Valeurs contradictoires pour une propriété et son alias.");
    row[primary] = row[alias];
    delete row[alias];
  }
  for (const [key, value] of Object.entries(row)) {
    if (key === "notes" || key === "emoji") {
      const limit = key === "notes" ? 80000 : 64;
      if (typeof value !== "string" || value.length > limit)
        fail(
          "Texte attendu pour " + key + " (" + limit + " caractères maximum).",
        );
    } else if (key === "background") colorValue(value);
    else {
      const field = fields.get(key);
      if (!field)
        fail(
          "Champ inconnu ou réservé. Utilisez les identifiants de get_schema.",
        );
      // Clients using the first import still send translated status/priority labels.
      // Keep those writes compatible without adding phantom groups to get_schema.
      const schemaField = describe(db, field);
      if (links[key] && field.options && builtIn.has(key)) {
        schemaField.options = [...schemaField.options, ...field.options];
      }
      validate(schemaField, value);
    }
  }
  return mirror(db, row, writeFields);
}
function mirror(db, row, writeFields = null) {
  for (const [primary, alias] of Object.entries(aliases(db)))
    if (
      Object.hasOwn(row, primary) &&
      (writeFields == null ||
        customFields(db).find((field) => field.id === alias)?.type !==
          "formula")
    )
      row[alias] = row[primary];
  return row;
}
export function newRow(db, row, writeFields = null) {
  function initial(key, fallback) {
    const values = db.fieldOptions?.[key];
    if (!Array.isArray(values) || !values.length) return fallback;
    const names = values.map((o) => o.name || o);
    const preferred =
      key === "status"
        ? /^(?:not started|to do|to-do|todo|à faire|backlog)$/i
        : /^(?:medium|normal|moyenne)$/i;
    return names.find((s) => preferred.test(s)) || names[0] || fallback;
  }
  return mirror(
    db,
    {
      title: "Sans titre",
      status: initial("status", "À faire"),
      priority: initial("priority", "Moyenne"),
      ...row,
      id: crypto.randomUUID(),
    },
    writeFields,
  );
}
