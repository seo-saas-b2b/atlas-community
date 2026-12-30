(() => {
  "use strict";
  const list = (a) => (Array.isArray(a) ? a : []);
  const colors = {
    gray: "Gris",
    brown: "Marron",
    orange: "Orange",
    yellow: "Jaune",
    green: "Vert",
    blue: "Bleu",
    purple: "Violet",
    pink: "Rose",
    red: "Rouge",
  };
  const privateKey =
    /^(?:__.*|prototype|constructor|id|title|notes(?:html)?|icon|emoji|color|background|thread.*|comment.*|history.*|attachments?|files?|media|permissions?|access|ownerid|source.*|notion.*|created.*|updated.*|edited.*|tracking.*|audit.*|deleted.*|archived.*)$/i;
  const privateRef =
    /(?:\/media\/|notion-file-block:|user:\/\/|#(?:page=|notion-block-)|(?:notion\.so|notion\.com)\/[^\s]*[\da-f-]{32})/i;
  const choices = new Set(["status", "select", "multi_select"]);
  const text = (v) =>
    typeof v === "string" && v.trim() && !privateRef.test(v) ? v : "";
  function create(ctx) {
    const {
      db,
      ro,
      schemaLocked,
      columns,
      field,
      fieldType,
      fieldName,
      optionLabel,
      display,
      yes,
      uid,
      tr,
      locale,
      esc,
      back,
      divider,
      navItem,
      closeMenu,
      paintMenu,
      popup,
      pop,
      addTemplate,
      notify,
      draw,
    } = ctx;
    const locked = ro || schemaLocked;
    const presets = [
      [
        "starter-meeting",
        "Notes de réunion",
        "calendar",
        ["Ordre du jour", "Décisions", "Actions et responsables"],
      ],
      [
        "starter-brief",
        "Fiche projet",
        "board",
        [
          "Objectif",
          "Périmètre et livrables",
          "Critères de réussite",
          "Prochaines étapes",
        ],
      ],
      [
        "starter-issue",
        "Rapport de bug",
        "list",
        [
          "Étapes pour reproduire",
          "Résultat attendu",
          "Résultat observé",
          "Environnement",
        ],
      ],
    ].map(([id, label, icon, sections]) => {
      const headings = sections.map((s) => tr(s));
      return {
        id,
        name: tr(label),
        icon,
        values: {
          notes: headings.join("\n"),
          notesHTML: headings
            .map((h) => "<h2>" + esc(h) + "</h2><p><br></p>")
            .join(""),
        },
      };
    });
    const builtin = (id) => presets.find((item) => item.id === id);
    const custom = () =>
      list(db.templates).filter(
        (item) =>
          item &&
          typeof item.id === "string" &&
          item.id &&
          !builtin(item.id) &&
          typeof item.name === "string" &&
          item.values &&
          typeof item.values === "object",
      );
    const find = (id) => builtin(id) || custom().find((item) => item.id === id);
    // Always use the editor's sanitizer. Remove files and references to imported
    // records even if a template was originally written by an API client.
    function content(row) {
      if (!row.notesHTML && !row.notes) return {};
      const source = window.rowContentHTML(row, ctx.opts?.pages || []);
      const safe = window.safeHTML
        ? window.safeHTML(source)
        : window.cleanAtlasHTML(source);
      const notesHTML = safe
        .replace(
          /<!--[\s\S]*?-->|<figure\b[^>]*>[\s\S]*?<\/figure>|<img\b[^>]*>/gi,
          "",
        )
        .replace(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi, (whole, attrs, body) => {
          if (/\sdata-file\b|\/media\/|notion-file-block:/i.test(attrs))
            return "";
          if (privateRef.test(attrs)) return privateRef.test(body) ? "" : body;
          return whole.replace(/ title="[^"]*"/i, "");
        })
        .replace(/ data-atlas-label="[^"]*"/gi, "");
      const notes = window.rowContentText(notesHTML);
      return notes ? { notesHTML, notes } : {};
    }
    function normalize(key, type, v, p) {
      if (v == null || v === "" || (typeof v === "object" && !Array.isArray(v)))
        return;
      if (choices.has(type)) {
        const declared = p?.options || db.fieldOptions?.[key];
        const allowed = new Set(
          list(declared?.length ? declared : field(key).options).map(
            (o) => o?.name ?? o,
          ),
        );
        const values = [
          ...new Set(
            (Array.isArray(v) ? v : [v]).filter(
              (x) => text(x) && allowed.has(x),
            ),
          ),
        ];
        if (values.length) return type === "multi_select" ? values : values[0];
        return;
      }
      if (type === "checkbox") return yes(v);
      if (type === "number") {
        if ((typeof v === "number" || text(v)) && Number.isFinite(Number(v)))
          return Number(v);
        return;
      }
      if (!text(v)) return;
      if (type === "date" || type === "datetime") {
        const parts = v.split("/");
        if (
          parts.length <= 2 &&
          parts.every(
            (s) =>
              /^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(
                s,
              ) && Number.isFinite(Date.parse(s)),
          )
        )
          return v;
      } else if (type === "url") {
        if (/^https?:\/\/[^\s]+$/i.test(v)) return v;
      } else if (["text", "person", "email", "phone"].includes(type)) return v;
    }
    function capture(row, originalTypes) {
      const values = content(row),
        types = {};
      if (
        typeof row.background === "string" &&
        Object.hasOwn(colors, row.background)
      )
        values.background = row.background;
      if (
        text(row.emoji) &&
        row.emoji.length <= 24 &&
        !/[<>\s]/.test(row.emoji)
      )
        values.emoji = row.emoji;
      const props = new Map(list(db.properties).map((p) => [p.id, p]));
      for (const key of columns()) {
        if (
          typeof key !== "string" ||
          privateKey.test(key) ||
          !Object.hasOwn(row, key)
        )
          continue;
        const p = props.get(key);
        if (ctx.opts?.imported && p?.name === "url") continue;
        const type = fieldType(key);
        if (originalTypes && originalTypes[key] !== type) continue;
        const result = normalize(key, type, row[key], p);
        if (result === undefined) continue;
        values[key] = result;
        types[key] = type;
      }
      return { values, types };
    }
    function valuesFor(item) {
      if (!item) return {};
      if (builtin(item.id)) return { ...item.values };
      return capture(item.values, item.types).values;
    }
    function defaults() {
      return ro ? {} : valuesFor(find(db.defaultTemplate));
    }
    // Called alongside the field editor's own save, so no extra write here.
    function renameOption(key, from, to) {
      if (locked || !Array.isArray(db.templates) || privateKey.test(key))
        return;
      db.templates = custom().map((item) => {
        if (!Object.hasOwn(item.values, key)) return item;
        const values = { ...item.values },
          types = { ...item.types },
          v = values[key];
        if (from === undefined) delete values[key];
        else if (Array.isArray(v)) {
          const next = [
            ...new Set(
              v.map((name) => (name === from ? to : name)).filter(Boolean),
            ),
          ];
          if (next.length) values[key] = next;
          else delete values[key];
        } else if (v === from) {
          if (to) values[key] = to;
          else delete values[key];
        }
        if (!Object.hasOwn(values, key)) delete types[key];
        return { ...item, values, types };
      });
    }
    function commit() {
      notify();
      draw();
    }
    function apply(item) {
      if (ro) return;
      closeMenu();
      addTemplate(valuesFor(item));
    }
    const caption = (name) =>
      '<div class="ndb-caption">' + esc(name) + "</div>";
    const note = (name) => '<p class="rt-note">' + esc(name) + "</p>";
    const action = (attr, title, danger = false) =>
      `<button type="button" class="${danger ? "ndb-danger" : "ndb-primary"} rt-action" ${attr}>${esc(title)}</button>`;
    function preview(values, editing = false) {
      const entries = [];
      if (values.notesHTML)
        entries.push([
          "notes",
          tr("Contenu de la fiche"),
          ctx.bodyText(values),
        ]);
      if (values.emoji || values.background)
        entries.push([
          "background",
          tr("Icône et arrière-plan"),
          [values.emoji, values.background && tr(colors[values.background])]
            .filter(Boolean)
            .join(" · "),
        ]);
      for (const [key, v] of Object.entries(values)) {
        if (["notes", "notesHTML", "emoji", "background"].includes(key))
          continue;
        const label =
          typeof v === "boolean"
            ? tr(v ? "Oui" : "Non")
            : []
                .concat(v)
                .map((x) => display(optionLabel(key, x)))
                .join(", ");
        entries.push([key, fieldName(key), label]);
      }
      return (
        '<div class="rt-preview">' +
        entries
          .map(([key, title, detail]) => {
            const tag = editing ? "label" : "div";
            const optIn = ["date", "datetime", "person"].includes(
              fieldType(key),
            );
            const swatch =
              key === "background" && values.background
                ? `<i class="ndb-swatch ndb-tint-${values.background}" aria-hidden="true"></i> `
                : "";
            return `<${tag} class="rt-line">${editing ? `<input type="checkbox" data-rt-key="${esc(key)}" ${optIn ? "" : "checked"}>` : ""}<span><b>${esc(title)}</b><small>${swatch}${esc(detail)}</small></span></${tag}>`;
          })
          .join("") +
        "</div>"
      );
    }
    function form(item, row, goBack) {
      if (locked) return;
      const saving = !!row,
        title = tr(saving ? "Enregistrer comme modèle" : "Renommer le modèle");
      const data = saving ? capture(row) : null;
      const name = (saving ? text(display(row.title)) : item.name)
        .trim()
        .slice(0, 100);
      paintMenu(
        back(title) +
          `<label class="rt-name">${esc(tr("Nom du modèle"))}<input data-rt-name data-autofocus maxlength="100" required value="${esc(name)}"></label>` +
          (saving
            ? note(
                tr(
                  "Partagé avec la base. Choisissez les éléments à reprendre. Le titre, les commentaires et les fichiers sont exclus.",
                ),
              ) + preview(data.values, true)
            : "") +
          '<div role="alert" data-prop-error></div>' +
          `<div class="ndb-save-row"><button type="button" data-rt-cancel>${esc(tr("Annuler"))}</button><button type="button" data-rt-save class="ndb-primary">${esc(tr("Enregistrer"))}</button></div>`,
        goBack,
        (d) => {
          if ("rtCancel" in d) return goBack();
          if ("rtSave" in d) save();
        },
      );
      const input = pop.querySelector("[data-rt-name]");
      const error = (message) => {
        pop.querySelector("[data-prop-error]").textContent = tr(message);
      };
      function save() {
        const name = input.value.trim();
        if (!name) return error("Donnez un nom au modèle.");
        const same = (x) =>
          x.id !== item?.id &&
          x.name.toLocaleLowerCase(locale) === name.toLocaleLowerCase(locale);
        if ([...custom(), ...presets].some(same))
          return error("Ce nom de modèle est déjà utilisé.");
        if (saving) {
          const { values, types } = data;
          const keep = {};
          for (const input of pop.querySelectorAll("[data-rt-key]:checked")) {
            const key = input.dataset.rtKey;
            if (!Object.hasOwn(values, key) && key !== "background") continue;
            if (Object.hasOwn(values, key)) keep[key] = values[key];
            if (key === "notes") keep.notesHTML = values.notesHTML;
            if (key === "background" && values.emoji) keep.emoji = values.emoji;
          }
          const snapshot = capture(keep, types);
          if (!Object.keys(snapshot.values).length)
            return error("Sélectionnez au moins un élément à inclure.");
          db.templates = [...custom(), { id: uid(), name, ...snapshot }];
        } else
          db.templates = custom().map((entry) =>
            entry.id === item.id ? { ...entry, name } : entry,
          );
        closeMenu();
        commit();
        ctx.toast?.(tr("Modèle enregistré"));
      }
      input.onkeydown = (e) => {
        if (e.key === "Enter" && !e.isComposing) {
          e.preventDefault();
          e.stopPropagation();
          save();
        }
      };
      if (input === pop.ownerDocument?.activeElement) input.select();
    }
    function saveFrom(button, row, goBack) {
      if (locked || !row) return;
      if (button) popup(button, "", true);
      form(null, row, goBack || closeMenu);
    }
    function menu(button, parent = null) {
      if (ro) return;
      if (!parent) popup(button, "", true);
      function root() {
        const mine = custom();
        const render = (item) =>
          navItem(
            `data-rt-item="${esc(item.id)}"`,
            builtin(item.id)?.icon || "page",
            item.name,
            item.id === db.defaultTemplate ? esc(tr("Par défaut")) : "",
          );
        paintMenu(
          (parent
            ? back(tr("Modèles de fiches"))
            : caption(tr("Modèles de fiches"))) +
            navItem("data-rt-blank", "plus", tr("Fiche vide"), "", false) +
            (mine.length
              ? divider + caption(tr("Cette base")) + mine.map(render).join("")
              : "") +
            divider +
            caption(tr("Pour commencer")) +
            presets.map(render).join("") +
            (!locked && !mine.length
              ? note(
                  tr(
                    "Dans le menu d’une fiche, choisissez « Enregistrer comme modèle ».",
                  ),
                )
              : ""),
          parent,
          (d) => {
            if ("rtBlank" in d) return apply();
            if ("rtItem" in d) details(d.rtItem);
          },
        );
      }
      function details(id) {
        const item = find(id);
        if (!item) return root();
        const values = valuesFor(item),
          active = db.defaultTemplate === id;
        const again = () => details(id);
        const manageable = !locked && !builtin(id);
        paintMenu(
          back(item.name) +
            (Object.keys(values).length
              ? preview(values)
              : note(tr("Aucune propriété compatible avec cette base."))) +
            action("data-rt-use", tr("Utiliser ce modèle")) +
            (!locked
              ? divider +
                navItem(
                  "data-rt-default",
                  "check",
                  tr(
                    active
                      ? "Retirer le modèle par défaut"
                      : "Définir par défaut",
                  ),
                  "",
                  false,
                )
              : "") +
            (manageable
              ? navItem("data-rt-rename", "edit", tr("Renommer")) +
                navItem(
                  'data-rt-remove class="ndb-danger"',
                  "trash",
                  tr("Supprimer le modèle"),
                )
              : ""),
          root,
          (d) => {
            if ("rtUse" in d) return apply(find(id));
            if (locked) return;
            if ("rtDefault" in d) {
              if (active) delete db.defaultTemplate;
              else db.defaultTemplate = id;
              commit();
              root();
            }
            if (!manageable) return;
            if ("rtRename" in d) return form(item, null, again);
            if ("rtRemove" in d)
              paintMenu(
                back(tr("Supprimer le modèle")) +
                  note(
                    tr(
                      "Supprimer « {0} » ? Les fiches existantes seront conservées.",
                      item.name,
                    ),
                  ) +
                  action("data-rt-confirm", tr("Supprimer le modèle"), true),
                again,
                (d) => {
                  if (!("rtConfirm" in d)) return;
                  db.templates = custom().filter((x) => x.id !== id);
                  if (db.defaultTemplate === id) delete db.defaultTemplate;
                  commit();
                  root();
                },
              );
          },
        );
      }
      root();
    }
    return {
      menu,
      saveFrom,
      defaults,
      renameOption,
      removeField: (key) => renameOption(key),
    };
  }
  window.AtlasTemplates = { create };
})();
