/**
 * The wear's means over its mask (building-weather.ts WEAR_MEAN): what each weight the shader
 * works out from the mask pixel by pixel comes to over a whole wall, and the three curves
 * fitted to the ones that depend on the building (how far gone its paint is, a wall's height
 * above its base, its district's damp).
 *
 *   node scripts/br/map-audit/run.mjs wear-mean
 *
 * Prints WEAR_MEAN as it should stand. Run it when the mask (maskPixels) or the wear's
 * thresholds change: tests/br-one-look.test.ts fails until the constants agree with the mask
 * again.
 */
import { maskPixels } from "@/lib/fps/br/building-weather";

const px = maskPixels();
const N = px.length / 4;
const ss = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const E = (f: (r: number, g: number, b: number, a: number) => number) => {
  let s = 0;
  for (let i = 0; i < N; i++)
    s += f(px[i * 4]! / 255, px[i * 4 + 1]! / 255, px[i * 4 + 2]! / 255, px[i * 4 + 3]! / 255);
  return s / N;
};
/** Least squares: y ≈ Σ c[k] · basis[k](x). */
function fit(xs: number[], ys: number[], basis: Array<(x: number) => number>) {
  const n = basis.length;
  const A = Array.from({ length: n }, () => new Array<number>(n + 1).fill(0));
  xs.forEach((x, p) => {
    const b = basis.map((f) => f(x));
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) A[i]![j]! += b[i]! * b[j]!;
      A[i]![n]! += b[i]! * ys[p]!;
    }
  });
  for (let i = 0; i < n; i++) {
    let pivot = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(A[r]![i]!) > Math.abs(A[pivot]![i]!)) pivot = r;
    [A[i], A[pivot]] = [A[pivot]!, A[i]!];
    for (let r = 0; r < n; r++)
      if (r !== i) {
        const f = A[r]![i]! / A[i]![i]!;
        for (let c = i; c <= n; c++) A[r]![c]! -= f * A[i]![c]!;
      }
  }
  return A.map((row, i) => row[n]! / row[i]!);
}
const range = (a: number, b: number, n: number) =>
  Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));
const pm = (lo: number, hi: number) => E((r, _g, b) => ss(lo, hi, r * 0.8 + b * 0.2));

// How far gone the paint is (edge = 0.86 − 0.2 · gone): the peeled share, and the rim round it.
const gone = range(0, 1, 21);
const peel = fit(
  gone,
  gone.map((g) => pm(0.86 - 0.2 * g, 0.89 - 0.2 * g)),
  [(x) => x, (x) => x * x, (x) => x * x * x],
);
const rim = fit(
  gone,
  gone.map((g) => pm(0.82 - 0.2 * g, 0.86 - 0.2 * g) - pm(0.86 - 0.2 * g, 0.89 - 0.2 * g)),
  [() => 1, (x) => x, (x) => x * x],
);
// The dirt line by height: the smoothstep nearest the mean of the mask's.
const heights = range(0, 1.3, 53);
const dirtAt = heights.map((h) => E((_r, _g, _b, a) => 1 - ss(0.04, 0.3 + a, h)));
let dirt = [0, 1, Infinity];
for (let lo = -0.1; lo <= 0.15; lo += 0.005)
  for (let hi = 0.6; hi <= 1.2; hi += 0.005) {
    const off = heights.reduce((s, h, i) => s + (1 - ss(lo, hi, h) - dirtAt[i]!) ** 2, 0);
    if (off < dirt[2]!) dirt = [lo, hi, off];
  }
// The moss by damp, and the tone of what is mossed (its grain there).
const damp = range(0, 1, 21);
const mossAt = (d: number, tone: boolean) =>
  E(
    (_r, _g, b, a) =>
      ss(0.62 - 0.25 * d, 0.9 - 0.25 * d, a * 0.6 + b * 0.4) * (tone ? 0.7 + 0.6 * a : 1),
  );
const moss = fit(
  damp,
  damp.map((d) => mossAt(d, false)),
  [() => 1, (x) => x, (x) => x * x],
);
const mossTone = fit(
  damp,
  damp.map((d) => mossAt(d, true) / mossAt(d, false)),
  [() => 1, (x) => x],
);
const n = (x: number) => Number(x.toFixed(4));
console.log(
  JSON.stringify(
    {
      blotch: n(E((r) => r) - 0.5),
      bleach: n(E((_r, _g, _b, a) => ss(0.5, 0.2, a))),
      drift: n(E((_r, _g, _b, a) => ss(0.45, 0.8, a))),
      streak: n(E((_r, g, _b, a) => ss(0.5, 0.82, g) * (0.4 + 0.6 * ss(0.45, 0.8, a)))),
      peel: peel.map(n),
      rim: rim.map(n),
      // (Where the paint has peeled about half way gone: 0.82 + 0.36 · the drifts there.)
      under: n(
        E((r, _g, b, a) => ss(0.76, 0.79, r * 0.8 + b * 0.2) * (0.82 + 0.36 * a)) / pm(0.76, 0.79),
      ),
      dirt: [n(dirt[0]!), n(dirt[1]!)],
      moss: moss.map(n),
      mossTone: mossTone.map(n),
    },
    null,
    1,
  ),
);
