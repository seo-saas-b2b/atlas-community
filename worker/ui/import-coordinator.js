// Files stay on the user's device until Start import. Only selected pages and
// referenced attachments cross the network. A checkpoint never contains a token.
(() => {
  "use strict";
  const requireThat = (value, message) => {
    if (!value) throw new Error(message);
  };
  const encoded = (s) => new TextEncoder().encode(s);
  async function digest(value) {
    const data = typeof value === "string" ? encoded(value) : value;
    const hash = await crypto.subtle.digest("SHA-256", data);
    return Array.from(new Uint8Array(hash), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("");
  }
  const summarize = (skip) =>
    skip.map((item) => ({
      path: item.path,
      message: item.message || item.reason,
    }));
  function create({ api, onProgress = () => {} }) {
    let source,
      plan,
      paused = false,
      running = false,
      workspaceId;
    async function inspect(file) {
      requireThat(!running, "Pause before choosing a different export.");
      plan = null;
      source = await window.AtlasNotionArchive.parse(file, {
        onProgress: (p) => onProgress({ ...p, phase: "Reading files" }),
      });
      const roots = source.pages
        .filter((p) => !p.parent)
        .map((p) => ({
          id: p.id,
          path: p.importPath,
          name: p.title || p.importPath,
        }));
      requireThat(
        roots.length,
        "Choose a Notion Markdown & CSV export that includes pages.",
      );
      return {
        roots,
        counts: { ...source.stats, teamspaces: source.teamspaces.length },
        issues: summarize(source.skipped),
        workspaceName: "Notion import",
      };
    }
    async function preview({ roots, workspaceName, teamspaces = false }) {
      requireThat(source && !running, "Select your export first.");
      plan = null;
      workspaceId = null;
      const name = workspaceName.trim();
      requireThat(
        name && name.length <= 80,
        "Choose a workspace name up to 80 characters.",
      );
      const selected = new Set(roots);
      const included = new Set(),
        folders = new Map(
          teamspaces ? source.teamspaces.map((t) => [t.pageId, t.name]) : [],
        );
      const rows = [],
        pages = [],
        paths = new Map(),
        files = [];
      const issues = summarize(source.skipped);
      const counts = {
        pages: 0,
        databases: 0,
        rows: 0,
        teamspaces: 0,
        media: 0,
        skipped: source.stats.skipped,
        missing: source.stats.missing,
      };
      // The parser emits parents first. Do not select a child of an excluded parent.
      let pageBytes = 0;
      for (const page of source.pages) {
        if (page.parent ? !included.has(page.parent) : !selected.has(page.id))
          continue;
        included.add(page.id);
        const { importPath, ...p } = page;
        paths.set(p.id, importPath);
        if (folders.has(p.id)) {
          p.teamspace = folders.get(p.id);
          counts.teamspaces++;
        }
        const size = encoded(JSON.stringify(p)).length;
        requireThat(
          size <= 950000,
          importPath +
            " is too big to stage. Split it into pages under 950 KB.",
        );
        pageBytes += size;
        pages.push({ p, size });
        counts.pages++;
        if (p.db) {
          counts.databases++;
          counts.rows += p.db.rows.length;
        }
        rows.push({
          path: importPath,
          kind: p.db ? "Database" : p.teamspace ? "Teamspace" : "Page",
          status: "Create",
          detail: p.db ? p.db.rows.length + " records" : p.title,
        });
      }
      requireThat(
        pages.length,
        "Choose one or more top-level pages or folders.",
      );
      for (const { p } of pages) {
        const links = JSON.stringify(p).matchAll(/#page=([a-z0-9_-]+)/gi);
        const seen = new Set();
        for (const [, id] of links)
          if (!included.has(id) && !seen.has(id)) {
            seen.add(id);
            issues.push({
              path: paths.get(p.id),
              message:
                "A link points outside your selection. Include the linked page to keep it working.",
            });
          }
      }
      for (const m of source.media) {
        if (!included.has(m.pageId)) continue;
        const hash = await digest(await m.file.arrayBuffer());
        files.push({ ...m, hash });
        counts.media++;
        rows.push({
          path: m.path,
          kind: "File",
          status: "Upload",
          detail: paths.get(m.pageId),
        });
      }
      const total = pages.length + files.length;
      requireThat(
        total <= 8000 && pageBytes + files.length * 900 <= 11500000,
        "Choose fewer folders or split the export into smaller teamspaces.",
      );
      const fingerprint = await digest(
        JSON.stringify({
          version: 1,
          name,
          pages: pages.map((e) => e.p),
          files: files.map((f) => [f.pageId, f.placeholder, f.name, f.hash]),
        }),
      );
      plan = { name, pages, files, paths, total, counts, issues, fingerprint };
      return { rows, issues, counts };
    }
    async function upload(f) {
      const params = new URLSearchParams({
        workspaceId,
        pid: f.pageId,
        placeholder: f.placeholder,
        digest: f.hash,
      });
      const response = await fetch("/api/importFile?" + params, {
        method: "POST",
        mode: "same-origin",
        referrerPolicy: "origin",
        redirect: "error",
        headers: {
          ...window.AtlasDocumentHeaders,
          "X-Atlas-Upload": "1",
          "X-Atlas-File-Name": encodeURIComponent(f.name),
          "Content-Type": f.file.type || "application/octet-stream",
        },
        body: f.file,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => ({}));
        throw new Error(result.error || "Upload interrupted. Retry to resume.");
      }
    }
    function report(status) {
      const counts = { ...plan.counts, ...status.counts };
      const verified =
        !!status.verified &&
        ["pages", "databases", "rows", "media", "teamspaces"].every(
          (k) => status.counts?.[k] === plan.counts[k],
        );
      const issues = [...plan.issues, ...(status.issues || [])];
      if (status.verified && !verified)
        issues.push({
          path: plan.name,
          message:
            "The stored counts differ from the local preview. Review this workspace.",
        });
      return { ...status, verified, counts, issues };
    }
    async function verify() {
      requireThat(workspaceId && plan, "Start your import before verifying.");
      return report(await api("importStatus", { workspaceId }));
    }
    async function run() {
      requireThat(plan && !running, "Preview your import before starting.");
      paused = false;
      running = true;
      const { pages, files, paths, total, name, fingerprint } = plan;
      let done = 0;
      const progress = (phase, current) =>
        onProgress({ phase, current, done, total });
      const checkpoint = () =>
        report({ workspaceId, done, total, paused: true });
      try {
        progress("Looking for checkpoints", name);
        const job = await api("importStart", {
          mode: "archive",
          source: fingerprint,
          name,
          total,
        });
        workspaceId = job.workspaceId;
        if (job.complete) return report(job);
        const known = new Set(job.ids);
        done = known.size;
        const pending = pages.filter(({ p }) => !known.has(p.id));
        for (let i = 0; i < pending.length;) {
          if (paused) return checkpoint();
          const items = [];
          let size = 0;
          while (i < pending.length && items.length < 20) {
            const entry = pending[i];
            if (items.length && size + entry.size > 850000) break;
            size += entry.size;
            items.push(entry.p);
            i++;
          }
          progress("Staging pages", paths.get(items[0].id));
          const staged = await api("importStage", { workspaceId, items });
          done = staged.done;
          progress("Saved checkpoint", paths.get(items.at(-1).id));
        }
        for (const f of files) {
          if (known.has("file:" + f.placeholder)) continue;
          if (paused) return checkpoint();
          progress("Checking file", f.name);
          await upload(f);
          done++;
          progress("Saved file", f.name);
        }
        if (paused) return checkpoint();
        progress("Verifying structure", name);
        const review = await api("importPreview", { workspaceId });
        requireThat(
          review.staged === total &&
            ["pages", "rows", "databases", "teamspaces", "media"].every(
              (k) => review.counts[k] === plan.counts[k],
            ),
          "Staged items differ from your preview. No workspace was created.",
        );
        if (paused) return checkpoint();
        progress("Creating workspace", name);
        await api("importCommit", { workspaceId, receipt: review.receipt });
        progress("Reading back saved content", name);
        return await verify();
      } finally {
        running = false;
      }
    }
    return {
      inspect,
      preview,
      run,
      pause() {
        paused = true;
      },
      resume: run,
      retry: run,
      verify,
    };
  }
  const connection = async (response) => ({
    ...(await response),
    url: location.origin + "/v1/mcp",
  });
  window.AtlasImport = Object.freeze({
    create,
    mcp: (api, name) => connection(api("importStart", { mode: "mcp", name })),
    pending: (api) => api("importList", {}),
    status: (api, workspaceId) =>
      connection(api("importStatus", { workspaceId })),
    rotate: (api, workspaceId) =>
      connection(api("importRotate", { workspaceId })),
    revoke: (api, workspaceId) => api("importRevoke", { workspaceId }),
  });
})();
