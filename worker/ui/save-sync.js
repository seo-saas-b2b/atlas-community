// An open editor must retain its nodes and cursor. The last acknowledged local
// snapshot remains the common ancestor until the merged version can be displayed.
(() => {
  "use strict";
  const unpack = (map) => Array.from(map.values(), (s) => JSON.parse(s));
  const pack = (rows) => new Map(rows.map((p) => [p.id, JSON.stringify(p)]));
  const conflict = (details = {}) =>
    Object.assign(Error("Conflit de versions"), { status: 409, ...details });
  async function persist({
    api,
    request,
    baseline,
    snapshot,
    baseMeta,
    roles,
    role,
    needsRefresh,
    changes,
    active,
  }) {
    if (!needsRefresh) {
      try {
        return await api("save", request);
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
    const mine = unpack(snapshot),
      before = unpack(baseline);
    for (let tries = 0; tries < 2; tries++) {
      if (!active()) throw conflict();
      const remote = await api("load", { id: request.id });
      if (
        !active() ||
        remote.id !== request.id ||
        role !== remote.role ||
        request.accessVersion !== remote.accessVersion ||
        !remote.roles ||
        Object.keys(roles || {}).some((k) => remote.roles[k] !== roles[k])
      )
        throw conflict();
      const settings = {};
      for (const key of ["name", "icon"]) {
        if (
          baseMeta[key] !== remote[key] &&
          request[key] !== baseMeta[key] &&
          remote[key] !== request[key]
        )
          throw conflict();
        settings[key] =
          request[key] === baseMeta[key] ? remote[key] : request[key];
      }
      const result = window.AtlasReconcile.merge(
        before,
        mine,
        remote.data.pages,
      );
      if (result.conflicts.length)
        throw conflict({
          conflicts: result.conflicts,
          mine,
          other: remote.data.pages,
        });
      const rows = result.pages,
        base = pack(remote.data.pages),
        snap = pack(rows);
      const patch = {
        id: remote.id,
        version: remote.version,
        accessVersion: remote.accessVersion,
        ...settings,
        ...changes(rows, base, snap),
        order: rows.map((x) => x.id),
      };
      const sameOrder =
        rows.length === remote.data.pages.length &&
        rows.every((x, i) => x.id === remote.data.pages[i].id);
      if (
        !patch.changes.length &&
        !patch.recordChanges.length &&
        sameOrder &&
        settings.name === remote.name &&
        settings.icon === remote.icon
      )
        return { version: remote.version, merged: true };
      try {
        return { ...(await api("save", patch)), merged: true };
      } catch (e) {
        if (e.status !== 409) throw e;
      }
    }
    throw conflict();
  }
  window.AtlasSaveSync = Object.freeze({ persist });
})();
