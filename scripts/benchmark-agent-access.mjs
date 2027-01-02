// Compare only the CPU time for one access decision on the same snapshot.
// Run from the project root with node scripts/benchmark-agent-access.mjs.
import assert from "node:assert/strict";
import { agentTarget, resolveAccess } from "../worker/access.mjs";

const pages = Array.from({ length: 6000 }, (_, i) => ({
  id: "p" + i,
  parent: i ? "p" + Math.floor((i - 1) / 5) : "",
}));
const data = { pages },
  acl = { pages: {} },
  id = pages.at(-1).id;
for (let i = 15; i < 6000; i += 11)
  acl.pages[pages[i].id] = { mode: "workspace" };

function before() {
  const index = new Map(pages.map((p) => [p.id, p]));
  const role = resolveAccess(data, acl, null, "viewer")[id];
  if (role !== "viewer") throw Error("Unexpected scope");
  for (let p = index.get(id); p; p = index.get(p.parent)) {
    if (p.deleted || acl.pages[p.id]?.mode === "restricted") throw Error();
  }
  return index.get(id);
}
function measure(fn) {
  const start = performance.now();
  assert.equal(fn(), pages.at(-1));
  return performance.now() - start;
}
const samples = [[], []];
const fns = [before, () => agentTarget(data, acl, id)];
for (let i = 0; i < 35; i++)
  for (const idx of i % 2 ? [0, 1] : [1, 0]) {
    const ms = measure(fns[idx]);
    if (i >= 4) samples[idx].push(ms);
  }
const [beforeMs, afterMs] = samples.map((values) =>
  Number(values.sort((a, b) => a - b)[15].toFixed(3)),
);
console.log(
  JSON.stringify({ pages: pages.length, samples: 31, beforeMs, afterMs }),
);
