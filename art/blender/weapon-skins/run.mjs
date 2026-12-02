/** Bundles and runs a weapon-skins TypeScript tool: node art/blender/weapon-skins/run.mjs <tool> [args]. */
import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const [tool, ...rest] = process.argv.slice(2);
const out = path.join(ROOT, "node_modules/.cache/weapon-skins", `${tool}.mjs`);
await build({
  entryPoints: [
    path.join(ROOT, "art/blender/weapon-skins", `${tool === "dump" ? "dump_gun" : tool}.ts`),
  ],
  bundle: true,
  platform: "node",
  format: "esm",
  outfile: out,
  logLevel: "error",
  packages: "external",
});
process.argv = [process.argv[0], out, ...rest];
await import(pathToFileURL(out).href);
