/**
 * What holds the BR Worker isolate's megabytes: a heap snapshot from measure.mjs --snapshot=FILE
 * read as a dominator tree (what each object alone keeps alive, ArrayBuffers' bytes included).
 *
 *   node scripts/br/worker-memory/attribute.mjs FILE [--min=0.3] [--depth=8] [--class=NavSearch,LootWorld]
 *
 *   --min    hide holders under this many MB (default 0.3)
 *   --depth  how deep the tree is printed (default 8)
 *   --class  also count objects of these constructors and what they hold together
 *
 * (2026-12-12: the island's tables ~63 MB, the Worker's source 6.5 MB, the tree cache 5.7 MB,
 * a match about 5 MB, 3.2 of it its bots' four path searches. 2026-12-13: the collision tables
 * 42 → 13.5 MB, bake format 3; the idle isolate 100.6 → 71.9 MB.)
 */
import { readFileSync } from "node:fs";

const file = process.argv[2];
if (!file) throw new Error("usage: attribute.mjs FILE.heapsnapshot [--min=0.3]");
const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a.startsWith(`--${name}=`));
  return hit ? hit.slice(name.length + 3) : fallback;
};
const MIN = Number(arg("min", 0.3)) * 1048576,
  DEPTH = Number(arg("depth", 8)),
  CLASSES = arg("class", "").split(",").filter(Boolean);

const snap = JSON.parse(readFileSync(file, "utf8"));
const meta = snap.snapshot.meta;
const NF = meta.node_fields.length,
  EF = meta.edge_fields.length;
const nodeTypes = meta.node_types[0],
  edgeTypes = meta.edge_types[0];
const iType = meta.node_fields.indexOf("type"),
  iName = meta.node_fields.indexOf("name"),
  iSize = meta.node_fields.indexOf("self_size"),
  iEdges = meta.node_fields.indexOf("edge_count");
const eType = meta.edge_fields.indexOf("type"),
  eName = meta.edge_fields.indexOf("name_or_index"),
  eTo = meta.edge_fields.indexOf("to_node");
const { nodes, edges, strings } = snap;
const N = nodes.length / NF;
const first = new Uint32Array(N + 1);
for (let i = 0, e = 0; i < N; i++) {
  first[i] = e;
  e += nodes[i * NF + iEdges] * EF;
}
first[N] = edges.length;
const weak = edgeTypes.indexOf("weak"),
  shortcut = edgeTypes.indexOf("shortcut");
const strong = (e) => edges[e + eType] !== weak && edges[e + eType] !== shortcut;

// Predecessors over strong edges.
const predCount = new Uint32Array(N + 1);
for (let i = 0; i < N; i++)
  for (let e = first[i]; e < first[i + 1]; e += EF) if (strong(e)) predCount[edges[e + eTo] / NF]++;
const predStart = new Uint32Array(N + 1);
for (let i = 0; i < N; i++) predStart[i + 1] = predStart[i] + predCount[i];
const preds = new Uint32Array(predStart[N]);
const fill = predStart.slice(0, N);
for (let i = 0; i < N; i++)
  for (let e = first[i]; e < first[i + 1]; e += EF)
    if (strong(e)) preds[fill[edges[e + eTo] / NF]++] = i;

// Post order from the root, then dominators (Cooper, Harvey, Kennedy).
const post = new Int32Array(N).fill(-1),
  order = [],
  seen = new Uint8Array(N);
const stack = [0],
  at = [first[0]];
seen[0] = 1;
while (stack.length) {
  const v = stack.at(-1);
  let e = at.at(-1),
    pushed = false;
  while (e < first[v + 1]) {
    const w = edges[e + eTo] / NF,
      ok = strong(e);
    e += EF;
    if (ok && !seen[w]) {
      seen[w] = 1;
      at[at.length - 1] = e;
      stack.push(w);
      at.push(first[w]);
      pushed = true;
      break;
    }
  }
  if (!pushed) {
    stack.pop();
    at.pop();
    post[v] = order.length;
    order.push(v);
  }
}
const idom = new Int32Array(N).fill(-1);
idom[0] = 0;
const meet = (a, b) => {
  while (a !== b) {
    while (post[a] < post[b]) a = idom[a];
    while (post[b] < post[a]) b = idom[b];
  }
  return a;
};
for (let changed = true; changed;) {
  changed = false;
  for (let k = order.length - 2; k >= 0; k--) {
    const v = order[k];
    let d = -1;
    for (let p = predStart[v]; p < predStart[v + 1]; p++) {
      const u = preds[p];
      if (post[u] < 0 || idom[u] < 0) continue;
      d = d < 0 ? u : meet(u, d);
    }
    if (d >= 0 && idom[v] !== d) {
      idom[v] = d;
      changed = true;
    }
  }
}
const kept = new Float64Array(N);
for (const v of order) {
  kept[v] += nodes[v * NF + iSize];
  if (v !== 0) kept[idom[v]] += kept[v];
}

const MB = (b) => (b / 1048576).toFixed(2).padStart(7);
const label = (i) =>
  `${nodeTypes[nodes[i * NF + iType]]} ${String(strings[nodes[i * NF + iName]])
    .split("\n")[0]
    .slice(0, 50)}`;
const via = (from, to) => {
  for (let e = first[from]; e < first[from + 1]; e += EF)
    if (edges[e + eTo] / NF === to) {
      const t = edgeTypes[edges[e + eType]],
        n = edges[e + eName];
      return t === "element" || t === "hidden" ? `[${n}]` : String(strings[n]).slice(0, 40);
    }
  return "…";
};
const children = new Map();
for (const v of order) {
  if (v === 0) continue;
  const d = idom[v];
  if (!children.has(d)) children.set(d, []);
  children.get(d).push(v);
}
console.log(`${file}: ${MB(kept[0]).trim()} MB held`);
const print = (v, depth) => {
  const list = (children.get(v) ?? [])
    .filter((c) => kept[c] >= MIN)
    .sort((a, b) => kept[b] - kept[a]);
  for (const c of list) {
    const name = label(c);
    // (A buffer's bytes sit one level under it: shown on the buffer's own line.)
    if (name.startsWith("native system / JSArrayBufferData")) continue;
    console.log(`${MB(kept[c])} ${"  ".repeat(depth)}${via(v, c)} → ${name}`);
    if (depth < DEPTH) print(c, depth + 1);
  }
};
print(0, 0);
for (const c of CLASSES) {
  let n = 0,
    sum = 0;
  for (const v of order)
    if (
      String(strings[nodes[v * NF + iName]]) === c &&
      nodeTypes[nodes[v * NF + iType]] === "object"
    ) {
      n++;
      sum += kept[v];
    }
  console.log(`${c}: ${n} holding ${MB(sum).trim()} MB`);
}
