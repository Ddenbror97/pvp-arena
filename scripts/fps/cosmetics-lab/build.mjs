/**
 * Build the 1v1 / 5v5 cosmetics lab (entry.ts) into one module: node scripts/fps/cosmetics-lab/build.mjs <outDir>
 */
import { build } from "esbuild";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../../..");
const outDir = path.resolve(process.argv[2] ?? "art/build/cosmetics-lab");
fs.mkdirSync(outDir, { recursive: true });
await build({
  entryPoints: [path.join(HERE, "entry.ts")],
  bundle: true,
  outfile: path.join(outDir, "lab.js"),
  format: "esm",
  target: "es2022",
  minify: true,
  loader: { ".webp": "empty", ".png": "empty", ".jpg": "empty", ".svg": "empty", ".css": "empty" },
  alias: { "@": path.join(ROOT, "src") },
  logLevel: "error",
});
console.log(path.join(outDir, "lab.js"), (fs.statSync(path.join(outDir, "lab.js")).size / 1048576).toFixed(2), "MB");
