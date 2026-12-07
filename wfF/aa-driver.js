// One page's AA comparison: building walls, the airfield walk's ground and band, GPU time at three views.
window.__all = null; window.__allErr = null;
(async () => {
  try {
    const ex = window.explorer, lab = window.__lab, V = window.__views, out = { walls: [], ground: [], gpu: {} };
    const jobs = [["rural-store-1",[3297,3852],"+x",30],["rural-store-1",[3297,3852],"+z",30],["rural-quonset",[3291,3799],"-z",30],["warehouse",[3352,3728],"+z",40]];
    for (const [m, near, side, dist] of jobs) { let r; for (let k = 0; k < 2; k++) r = await V.run(m, near, side, dist); out.walls.push(r.slice(0, 7)); }
    for (let k = 0; k < 2; k++) { const r = await lab.walk(window.__seqs.fwd); const e = lab.energy(r, r, { ground: [0, Math.round(lab.H * 0.62), lab.W, lab.H - 4], band: [0, Math.round(lab.H * 0.36), lab.W, Math.round(lab.H * 0.58)] }); if (k === 1) out.ground = e.res; }
    const p = V.find("rural-store-1", [3297, 3852]); const q = V.seq(p, "+x", 30);
    const at = (e, l) => [[e[0], ex.groundAt(e[0], e[2]) + 1.7, e[2]], [l[0], l[1] ?? ex.groundAt(l[0], l[2]) + 2, l[2]]];
    const f = window.__seqs.fwd;
    const views = { store: [[q.eye[0], ex.groundAt(q.eye[0], q.eye[2]) + 1.7, q.eye[2]], q.look], airfield: [[f.eye[0], ex.groundAt(f.eye[0], f.eye[2]) + 1.7, f.eye[2]], [f.look[0], ex.groundAt(f.look[0], f.look[2]) - 3, f.look[2]]], downtown: [[1438.6, ex.groundAt(1438.6, 362.9) + 1.7, 362.9], [1300, ex.groundAt(1300, 420.3) + 5, 420.3]] };
    for (const [name, [eye, look]] of Object.entries(views)) {
      const ms = [];
      for (let i = 0; i < 45; i++) { await ex.view(eye, look); await new Promise((r) => requestAnimationFrame(() => r())); const g = ex.gpuMs(); if (i >= 10 && g != null) ms.push(g); }
      ms.sort((a, b) => a - b);
      out.gpu[name] = ms.length ? [+(ms[Math.floor(ms.length / 2)]).toFixed(2), +(ms[Math.floor(ms.length * 0.9)]).toFixed(2), ms.length] : null;
    }
    window.__all = out;
  } catch (e) { window.__allErr = String(e && e.stack || e); }
})();
