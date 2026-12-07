window.__lab = (() => {
  const ex = window.explorer;
  const cv = document.querySelector('canvas');
  const W = cv.width, H = cv.height;
  const c2 = document.createElement('canvas'); c2.width = W; c2.height = H;
  const ctx = c2.getContext('2d', { willReadFrequently: true });
  const halfTable = new Float32Array(65536);
  for (let h = 0; h < 65536; h++) { const s = (h & 0x8000) ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; halfTable[h] = e === 0 ? s * Math.pow(2, -14) * (f / 1024) : e === 31 ? (f ? NaN : s * Infinity) : s * Math.pow(2, e - 15) * (1 + f / 1024); }
  const F = (H / 2) / Math.tan(37.5 * Math.PI / 180);
  const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]); return [v[0] / l, v[1] / l, v[2] / l]; };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const basis = (eye, look) => { const f = norm([look[0] - eye[0], look[1] - eye[1], look[2] - eye[2]]); const r = norm(cross(f, [0, 1, 0])); const u = cross(r, f); return { f, r, u }; };
  const bars = [];
  const collect = () => { ex.scene.traverse((o) => { const g = o.geometry; if (g && g.attributes && g.attributes._barA && !g.__kept) { g.__kept = [g.attributes._barA, g.attributes._barB]; bars.push(g); } }); return bars.length; };
  const setBars = (on) => { collect(); for (const g of bars) { if (on) { g.setAttribute('_barA', g.__kept[0]); g.setAttribute('_barB', g.__kept[1]); } else { g.deleteAttribute('_barA'); g.deleteAttribute('_barB'); } } return bars.length; };
  const grab = () => { ctx.drawImage(cv, 0, 0); const d = ctx.getImageData(0, 0, W, H).data; const L = new Uint8Array(W * H); for (let i = 0, k = 0; i < L.length; i++, k += 4) L[i] = (0.299 * d[k] + 0.587 * d[k + 1] + 0.114 * d[k + 2] + 0.5) | 0; return L; };
  const dist = () => { const b = atob(ex.distances()); const out = new Uint16Array(b.length / 2); for (let i = 0; i < out.length; i++) out[i] = b.charCodeAt(2 * i) | (b.charCodeAt(2 * i + 1) << 8); return out; };
  const walk = async (seq, withDist = true) => {
    const frames = seq.frames ?? 40, WARM = seq.warm ?? 8;
    const ex0 = seq.eye[0], ez0 = seq.eye[2];
    const ey0 = seq.ground === false ? seq.eye[1] : ex.groundAt(ex0, ez0) + 1.7;
    const lookY = seq.lookUp !== undefined ? ex.groundAt(seq.look[0], seq.look[2]) + seq.lookUp : seq.look[1];
    const dx = seq.look[0] - ex0, dy = lookY - ey0, dz = seq.look[2] - ez0;
    const reach = Math.hypot(dx, dz), yaw0 = Math.atan2(dx, dz);
    const L = [], D = [], cams = [];
    for (let i = -WARM; i < frames; i++) {
      const k = Math.max(0, i);
      const eye = [ex0 + (seq.step?.[0] ?? 0) * k, ey0 + (seq.step?.[1] ?? 0) * k, ez0 + (seq.step?.[2] ?? 0) * k];
      if (seq.ground !== false) eye[1] = ex.groundAt(eye[0], eye[2]) + 1.7;
      const yaw = yaw0 + ((seq.turn ?? 0) * k * Math.PI) / 180;
      const look = seq.step && !seq.turn ? [seq.look[0], lookY, seq.look[2]] : [eye[0] + Math.sin(yaw) * reach, eye[1] + dy, eye[2] + Math.cos(yaw) * reach];
      await ex.frame(eye, look, i < 0 ? 100 : 1000 / 60);
      if (i < 0) continue;
      L.push(grab());
      if (withDist) D.push(dist());
      cams.push({ eye, ...basis(eye, look) });
    }
    return { L, D, cams };
  };
  const blur = (L) => { const out = new Float32Array(W * H), tmp = new Float32Array(W * H); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; tmp[i] = 0.25 * L[y * W + Math.max(0, x - 1)] + 0.5 * L[i] + 0.25 * L[y * W + Math.min(W - 1, x + 1)]; } for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; out[i] = 0.25 * tmp[Math.max(0, y - 1) * W + x] + 0.5 * tmp[i] + 0.25 * tmp[Math.min(H - 1, y + 1) * W + x]; } return out; };
  const energy = (run, ref, boxes) => {
    const n = run.L.length, B = run.L.map(blur), c0 = ref.cams[0], D0 = ref.D[0];
    const res = {}, maps = {};
    for (const [name, [x0, y0, x1, y1]] of Object.entries(boxes)) {
      let sum = 0, pts = 0, n4 = 0, n8 = 0;
      const map = new Float32Array((x1 - x0) * (y1 - y0)).fill(-1);
      const S = new Float32Array(n);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) {
        const z0 = halfTable[D0[y * W + x]];
        if (!(z0 > 0) || z0 > 60000) continue;
        const px = ((x + 0.5 - W / 2) / F) * z0, py = (-(y + 0.5 - H / 2) / F) * z0;
        const wx = c0.eye[0] + c0.r[0] * px + c0.u[0] * py + c0.f[0] * z0, wy = c0.eye[1] + c0.r[1] * px + c0.u[1] * py + c0.f[1] * z0, wz = c0.eye[2] + c0.r[2] * px + c0.u[2] * py + c0.f[2] * z0;
        let ok = true;
        for (let t = 0; t < n && ok; t++) {
          const c = ref.cams[t]; const vx = wx - c.eye[0], vy = wy - c.eye[1], vz = wz - c.eye[2];
          const zt = vx * c.f[0] + vy * c.f[1] + vz * c.f[2];
          const u = W / 2 + (F * (vx * c.r[0] + vy * c.r[1] + vz * c.r[2])) / zt - 0.5, v = H / 2 - (F * (vx * c.u[0] + vy * c.u[1] + vz * c.u[2])) / zt - 0.5;
          if (!(u > 2 && u < W - 3 && v > 2 && v < H - 3)) { ok = false; break; }
          const dt = halfTable[ref.D[t][Math.round(v) * W + Math.round(u)]];
          if (Math.abs(dt - zt) > 0.03 * zt + 0.3) { ok = false; break; }
          const iu = Math.floor(u), iv = Math.floor(v), fu = u - iu, fv = v - iv, b = B[t], k = iv * W + iu;
          S[t] = (b[k] * (1 - fu) + b[k + 1] * fu) * (1 - fv) + (b[k + W] * (1 - fu) + b[k + W + 1] * fu) * fv;
        }
        if (!ok) continue;
        let m = 0; for (let t = 0; t < n; t++) m += S[t]; m /= n;
        let st = 0, tt = 0; for (let t = 0; t < n; t++) { const tc = t - (n - 1) / 2; st += tc * (S[t] - m); tt += tc * tc; }
        const slope = st / tt; let var_ = 0; for (let t = 0; t < n; t++) { const r = S[t] - m - slope * (t - (n - 1) / 2); var_ += r * r; }
        const sd = Math.sqrt(var_ / n);
        sum += sd; pts++; if (sd > 4) n4++; if (sd > 8) n8++;
        map[(y - y0) * (x1 - x0) + (x - x0)] = sd;
      }
      res[name] = [+(sum / Math.max(1, pts)).toFixed(3), n4, n8, pts];
      maps[name] = map;
    }
    return { res, maps };
  };
  return { W, H, F, walk, energy, setBars, collect, grab, blur };
})();

window.__boxes = { cwin: [598, 255, 712, 324], house2: [980, 240, 1092, 324], tree: [740, 205, 830, 300], row: [0, 235, 1384, 326] };
window.__seqs = {
  fwd: { eye: [3192, 0, 401], look: [3292, 0, 401], lookUp: -3, ground: true, step: [0.1, 0, 0.01], turn: 0.04, frames: 40 },
  pan: { eye: [3192, 0, 401], look: [3292, 0, 401], lookUp: -3, ground: true, turn: 0.25, frames: 40 },
};
window.__run = async (name, seq, all) => {
  window.brDoorLinings.all = !!all;
  const r = await window.__lab.walk(window.__seqs[seq], true);
  const e = window.__lab.energy(r, r, window.__boxes);
  (window.__res ||= {})[name] = e.res;
  (window.__maps ||= {})[name] = e.maps;
  window.__last = r;
  return e.res;
};
// Views of a building's walls, and the flicker on it (with lab2's walk and energy).
window.__views = (() => {
  const lab = window.__lab, ex = window.explorer;
  const SIZES = { "rural-store-1": [8.3, 6.1, 12.6], "rural-store-5": [8.4, 6.1, 20.1], "rural-quonset": [9.4, 4.8, 12.6], garage: [7, 4, 7], warehouse: [16, 5, 46.3], "rural-diner": [12, 5, 9] };
  const find = (model, near) => ex.layout().filter((p) => p.model === model).sort((a, b) => Math.hypot(a.x - near[0], a.z - near[1]) - Math.hypot(b.x - near[0], b.z - near[1]))[0];
  // side: +x, -x, +z, -z of the world box; dist: metres from the wall; strafe along it, the aim held on its middle.
  const seq = (p, side, dist, frames = 40) => {
    const s = SIZES[p.model], odd = p.turn % 2 === 1, hx = (odd ? s[2] : s[0]) / 2, hz = (odd ? s[0] : s[2]) / 2;
    const axis = side[1], sign = side[0] === "+" ? 1 : -1;
    const wall = axis === "x" ? [p.x + sign * hx, p.z] : [p.x, p.z + sign * hz];
    const eye = axis === "x" ? [wall[0] + sign * dist, 0, wall[1]] : [wall[0], 0, wall[1] + sign * dist];
    const along = axis === "x" ? [0, 0, 0.09] : [0.09, 0, 0];
    const yMid = ex.groundAt(p.x, p.z) + s[1] / 2;
    return { eye, look: [wall[0], yMid, wall[1]], step: along, frames, box3: [p.x - hx, yMid - s[1] / 2, p.z - hz, p.x + hx, yMid + s[1] / 2, p.z + hz] };
  };
  const project = (cam, pt) => { const vx = pt[0] - cam.eye[0], vy = pt[1] - cam.eye[1], vz = pt[2] - cam.eye[2]; const z = vx * cam.f[0] + vy * cam.f[1] + vz * cam.f[2]; return [lab.W / 2 + (lab.F * (vx * cam.r[0] + vy * cam.r[1] + vz * cam.r[2])) / z, lab.H / 2 - (lab.F * (vx * cam.u[0] + vy * cam.u[1] + vz * cam.u[2])) / z]; };
  const boxOf = (cam, b) => { let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9; for (const x of [b[0], b[3]]) for (const y of [b[1], b[4]]) for (const z of [b[2], b[5]]) { const [u, v] = project(cam, [x, y, z]); x0 = Math.min(x0, u); x1 = Math.max(x1, u); y0 = Math.min(y0, v); y1 = Math.max(y1, v); } return [Math.max(3, Math.floor(x0) - 2), Math.max(3, Math.floor(y0) - 2), Math.min(lab.W - 4, Math.ceil(x1) + 2), Math.min(lab.H - 4, Math.ceil(y1) + 2)]; };
  const run = async (model, near, side, dist) => {
    const p = find(model, near);
    const q = seq(p, side, dist);
    // (lab2's walk puts the eye 1.7 m over the ground and steps it; the aim stays on the wall when "step" and no "turn".)
    // (Stand there first: the near LODs come over the network.)
    const e0 = [q.eye[0], ex.groundAt(q.eye[0], q.eye[2]) + 1.7, q.eye[2]];
    for (let i = 0; i < 40; i++) { await ex.frame(e0, q.look, 100); await new Promise((res) => setTimeout(res, 75)); }
    const r = await lab.walk({ eye: q.eye, look: q.look, step: q.step, frames: q.frames });
    const box = boxOf(r.cams[0], q.box3);
    const { res } = lab.energy(r, r, { b: box });
    return [model, side, dist, ...res.b, box.join("/")];
  };
  return { find, seq, run };
})();
