/**
 * node scripts/br/vehicle-markers-bench/run.mjs [--drivers=40] [--seconds=60] [--rooms=1]
 *
 * The minimap's enemy vehicle markers (vehicle-markers.ts) at the room's worst case: 100 seats
 * all sent views, packed into 1.6 km of the island, `drivers` of them at the wheel of every
 * vehicle near there and driving circles at 30 m/s (rows change every snapshot). Times the
 * views (15 a second, as the room) and counts their JSON. Uses only brViewFor's public shape,
 * so the same script measures a tree without the markers (the "before").
 */
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../..");
const arg = (n, d) => Number(process.argv.find((a) => a.startsWith(`--${n}=`))?.split("=")[1] ?? d);
const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "br-vm-")), "bench.mjs");
await build({
  entryPoints: [path.join(ROOT, "scripts/br/vehicle-markers-bench/entry.ts")],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: out,
  alias: { "@": path.join(ROOT, "src") },
  logLevel: "error",
});
process.chdir(ROOT);
const { bench } = await import(pathToFileURL(out).href);
console.log(JSON.stringify(await bench(arg("drivers", 40), arg("seconds", 60), arg("rooms", 1))));
