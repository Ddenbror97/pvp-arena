/** node scripts/br/map-audit/run.mjs shore-profile x0 z0 x1 z1 [step]: ground, cover along a line. */
import { readFileSync } from "node:fs";
import { decodeHeightfield } from "@/lib/fps/br/heightfield";
import { decodeLandCover } from "@/lib/fps/br/landcover";
import { WORLD_ASSETS } from "@/lib/fps/br/world";
const buf = (p: string) => {
  const f = readFileSync(p);
  return f.buffer.slice(f.byteOffset, f.byteOffset + f.byteLength);
};
const hf = await decodeHeightfield(buf(`public${WORLD_ASSETS.height}`));
const lc = await decodeLandCover(buf(`public${WORLD_ASSETS.landcover}`));
const [x0, z0, x1, z1, st] = process.argv.slice(2).map(Number);
const n = Math.ceil(Math.hypot(x1! - x0!, z1! - z0!) / (st || 8));
const out: string[] = [];
for (let i = 0; i <= n; i++) {
  const x = x0! + ((x1! - x0!) * i) / n,
    z = z0! + ((z1! - z0!) * i) / n;
  out.push(
    `${x.toFixed(0)},${z.toFixed(0)} ${hf.heightAt(x, z).toFixed(1)} ${lc.classAt(x, z)[0]}`,
  );
}
console.log(out.join("\n"));
