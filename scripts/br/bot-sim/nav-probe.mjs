/**
 * node scripts/br/bot-sim/nav-probe.mjs [seed] [items] — loot reachability (nav-probe.ts);
 * node scripts/br/bot-sim/nav-probe.mjs routes [model] — the authored building routes planned.
 */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "nav-probe-")), "probe.mjs");
await build({
  entryPoints: [path.join(ROOT, "scripts/br/bot-sim/nav-probe.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: out,
  alias: { "@": path.join(ROOT, "src") },
  logLevel: "error",
});
process.chdir(ROOT);
const { probe, routes, stepDebug } = await import(pathToFileURL(out).href);
if (process.argv[2] === "routes") await routes(process.argv[3]);
else if (process.argv[2] === "step") await stepDebug(process.argv[3], Number(process.argv[4] ?? 0));
else await probe(Number(process.argv[2] ?? 11), Number(process.argv[3] ?? 300));
