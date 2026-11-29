/**
 * node scripts/br/painkiller-lab/lab.mjs bake            solve, check, write public/fps/br/models/painkillers-pov.bin
 * node scripts/br/painkiller-lab/lab.mjs sheet pov|at|close|body …   working contact sheets into art/br/build/painkiller-lab
 * node scripts/br/painkiller-lab/lab.mjs evidence [views|timeline|fov|film]   the review's pictures and films, both arm dresses
 * node scripts/br/painkiller-lab/lab.mjs game            the game's own viewmodel: the gun down and back, a use stopped part way
 * node scripts/br/painkiller-lab/lab.mjs perf            what the hands cost
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { openLab, ROOT } from "./serve.mjs";

const OUT = path.join(ROOT, "art/br/build/painkiller-lab");
const CLIP = path.join(ROOT, "public/fps/br/models/painkillers-pov.bin");
fs.mkdirSync(OUT, { recursive: true });
const [mode, ...rest] = process.argv.slice(2);
const args = rest;
const lab = await openLab("scripts/br/painkiller-lab/entry.ts");
const { page } = lab;

if (mode === "bake") {
  const r = await page.evaluate(() => window.bake());
  const bytes = Buffer.from(r.clip, "base64");
  fs.writeFileSync(CLIP, bytes);
  delete r.clip;
  // The checks' report beside the lab, with the clip's own hash: the clip in the game is the
  // one that was checked (tests/br-painkillers-pov.test.ts).
  r.sha256 = createHash("sha256").update(bytes).digest("hex");
  fs.writeFileSync(
    path.join(ROOT, "scripts/br/painkiller-lab/report.json"),
    JSON.stringify(r, null, 1) + "\n",
  );
  const short = (w) =>
    w && typeof w === "object" && "value" in w
      ? `${(+w.value).toFixed(4)}@${(+w.t).toFixed(2)}`
      : w;
  for (const rep of r.reports) {
    console.log(`== ${rep.dress}: ${rep.failures.length ? "FAIL" : "pass"}`);
    for (const f of rep.failures) console.log("   ✗", f);
    console.log(
      "   sink",
      short(rep.sink.R),
      short(rep.sink.L),
      "grip",
      JSON.stringify(rep.gripGap),
    );
    console.log(
      "   pinch gap",
      short(rep.pinchGap),
      "solve",
      rep.pinchSolveError,
      "near",
      short(rep.near),
      "hands",
      short(rep.handsApart),
      "forearms",
      short(rep.forearmsApart),
    );
    for (const s of ["R", "L"])
      console.log(
        `   ${s} wrist ext ${short(rep.wrist[s].extension)} flex ${short(rep.wrist[s].flexion)} radial ${short(rep.wrist[s].radial)} ulnar ${short(rep.wrist[s].ulnar)} elbow ${(-rep.elbowMin[s].value).toFixed(0)}–${rep.elbowMax[s].value.toFixed(0)} turn w ${short(rep.turn["wrist" + s])} f ${short(rep.turn["finger" + s])} fa ${short(rep.turn["forearm" + s])} speed ${short(rep.wristSpeed[s])}`,
      );
    if (rep.dress === "police") console.log("   touching", JSON.stringify(rep.touching));
    if (rep.dress === "police")
      console.log("   pinch off (t/mm)", rep.pinchOff.map((x) => x.join("/")).join(" "));
    if (rep.dress === "police")
      console.log("   wrists", rep.wristTable.map((x) => x.join("/")).join("  "));
    console.log(
      "   pills",
      rep.pillGap.min.toFixed(4),
      rep.pillGap.max.toFixed(4),
      "differs",
      rep.differsFromPolice ?? "-",
    );
  }
  console.log(JSON.stringify(r.described));
  console.log("bake ms", r.ms, "bytes", r.bytes);
} else if (mode === "sheet") {
  await page.evaluate((b) => window.load(b), fs.readFileSync(CLIP).toString("base64"));
  const shoot = async (t, dress, cam, file) => {
    await page.evaluate(([t, d, c]) => window.shot(t, d, c), [t, dress, cam]);
    const aspect = cam.aspect ?? 16 / 9;
    await page.setViewportSize({ width: Math.round(540 * aspect), height: 540 });
    await page.screenshot({ path: file });
  };
  const montage = (files, cols, out, scale = 320) => {
    const rows = Math.ceil(files.length / cols);
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      ...files.flatMap((f) => ["-i", f]),
      "-filter_complex",
      files.map((_, i) => `[${i}:v]scale=${scale}:-1[v${i}]`).join(";") +
        ";" +
        files.map((_, i) => `[v${i}]`).join("") +
        `xstack=inputs=${files.length}:layout=` +
        files
          .map(
            (_, i) =>
              `${i % cols ? Array.from({ length: i % cols }, (_, k) => `w${k}`).join("+") : 0}_${Math.floor(i / cols) ? Array.from({ length: Math.floor(i / cols) }, (_, k) => `h${k * cols}`).join("+") : 0}`,
          )
          .join("|") +
        "[o]",
      "-map",
      "[o]",
      "-q:v",
      "4",
      out,
    ]);
    for (const f of files) fs.unlinkSync(f);
    void rows;
  };
  const dress = args.includes("--jacket") ? "jacket" : "police";
  const name = args[0];
  const tmp = (i) => path.join(OUT, `_${name}_${i}.png`);
  if (name === "pov") {
    // The player's own view down the timeline: args[1] = from, args[2] = to, args[3] = step.
    const from = +(args[1] ?? 0),
      to = +(args[2] ?? 5),
      step = +(args[3] ?? 0.25);
    const files = [];
    for (let t = from, i = 0; t <= to + 1e-6; t += step, i++) {
      files.push(tmp(i));
      await shoot(t, dress, { eye: true }, tmp(i));
    }
    montage(files, 4, path.join(OUT, `pov-${dress}-${from}-${to}.jpg`));
  } else if (name === "at") {
    // One moment from a few cameras: args[1] = t, args[2] = focus.
    const t = +args[1],
      focus = args[2] ?? "both";
    const cams = [
      { eye: true },
      { focus, from: [0, 0.02, 0.32] },
      { focus, from: [-0.3, 0.05, 0.05] },
      { focus, from: [0.3, 0.05, 0.05] },
      { focus, from: [0, 0.34, 0.001] },
      { focus, from: [0, 0.05, -0.32] },
      { focus, from: [-0.2, 0.2, 0.2] },
      { focus, from: [0.2, -0.15, 0.22] },
    ];
    const files = [];
    for (const [i, c] of cams.entries()) {
      files.push(tmp(i));
      await shoot(t, dress, c, tmp(i));
    }
    montage(files, 4, path.join(OUT, `at-${dress}-${t}-${focus}.jpg`));
  } else if (name === "close") {
    // Big tiles: args[1] = t, args[2] = focus, args[3] = distance.
    const t = +args[1],
      focus = args[2] ?? "both",
      d = +(args[3] ?? 0.22);
    const cams = [
      { eye: true },
      { focus, from: [0, d * 0.25, d] },
      { focus, from: [-d, d * 0.3, d * 0.2] },
      { focus, from: [d * 0.2, d * 0.9, -d * 0.5] },
    ];
    const files = [];
    for (const [i, c] of cams.entries()) {
      files.push(tmp(i));
      await shoot(t, dress, c, tmp(i));
    }
    montage(files, 2, path.join(OUT, `close-${dress}-${t}-${focus}.jpg`), 560);
  } else if (name === "body") {
    // The arms as a whole (shoulders, elbows) down the timeline, from the front-left and the right.
    const files = [];
    let i = 0;
    for (const from of [
      [-0.7, 0.35, -0.9],
      [0.9, 0.2, 0.25],
    ])
      for (let t = 0.25; t <= 4.76; t += 0.5) {
        files.push(tmp(i));
        await shoot(t, dress, { focus: "centre", from, fovI: 50 }, tmp(i++));
      }
    montage(files, 5, path.join(OUT, `body-${dress}.jpg`), 256);
  }
}
/** The 24 viewpoints (and the eye's own): name, camera. Close-ups follow the part they look at. */
const VIEWS = [
  ["pov", { eye: true }],
  ["front", { focus: "both", from: [0, 0, -0.62] }],
  ["rear", { focus: "both", from: [0, 0.05, 0.62] }],
  ["left", { focus: "both", from: [-0.62, 0, 0] }],
  ["right", { focus: "both", from: [0.62, 0, 0] }],
  ["front-left 45", { focus: "both", from: [-0.44, 0, -0.44] }],
  ["front-right 45", { focus: "both", from: [0.44, 0, -0.44] }],
  ["rear-left 45", { focus: "both", from: [-0.44, 0, 0.44] }],
  ["rear-right 45", { focus: "both", from: [0.44, 0, 0.44] }],
  ["above", { focus: "both", from: [0, 0.62, 0] }],
  ["below", { focus: "both", from: [0, -0.62, 0.001] }],
  ["elevated front", { focus: "both", from: [0, 0.4, -0.48] }],
  ["elevated left", { focus: "both", from: [-0.48, 0.4, 0] }],
  ["elevated right", { focus: "both", from: [0.48, 0.4, 0] }],
  ["low front", { focus: "both", from: [0, -0.35, -0.5] }],
  ["low left", { focus: "both", from: [-0.5, -0.35, 0] }],
  ["low right", { focus: "both", from: [0.5, -0.35, 0] }],
  ["close: bottle grip", { focus: "handR", from: [-0.13, 0.05, -0.13] }],
  ["close: right thumb", { focus: "thumbR", from: [-0.1, 0.03, 0.15] }],
  ["close: left thumb", { focus: "thumbL", from: [0.03, 0.1, 0.15] }],
  ["close: lid", { focus: "lid", from: [-0.03, 0.12, 0.14] }],
  ["close: receiving palm", { focus: "palmL", from: [0.02, 0.2, 0.09] }],
  ["close: left wrist", { focus: "wristL", from: [-0.2, 0.06, 0.12] }],
  ["close: left elbow and forearm", { focus: "elbowL", from: [-0.5, 0.12, 0.3], fovI: 50 }],
  ["close: right wrist", { focus: "wristR", from: [0.2, 0.06, 0.12] }],
];
if (mode === "perf") {
  await page.evaluate((b) => window.load(b), fs.readFileSync(CLIP).toString("base64"));
  console.log(JSON.stringify(await page.evaluate(() => window.perf())));
}
if (mode === "evidence") {
  // Everything the review asks to see, for both arm dresses, into art/br/build/painkiller-lab/evidence.
  const EV = path.join(OUT, "evidence");
  fs.mkdirSync(EV, { recursive: true });
  await page.evaluate((b) => window.load(b), fs.readFileSync(CLIP).toString("base64"));
  let n = 0;
  const snap = async (t, dress, cam) => {
    await page.evaluate(([t, d, c]) => window.shot(t, d, c), [t, dress, cam]);
    const aspect = cam.aspect ?? 16 / 9;
    await page.setViewportSize({ width: Math.round(540 * aspect), height: 540 });
    const f = path.join(EV, `_${n++}.jpg`);
    await page.screenshot({ path: f, type: "jpeg", quality: 90 });
    return f;
  };
  const grid = (files, cols, out, w = 320, h = 180) => {
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      ...files.flatMap((f) => ["-i", f]),
      "-filter_complex",
      files
        .map(
          (_, i) =>
            `[${i}:v]scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x202428[v${i}]`,
        )
        .join(";") +
        ";" +
        files.map((_, i) => `[v${i}]`).join("") +
        `xstack=inputs=${files.length}:layout=` +
        files.map((_, i) => `${(i % cols) * w}_${Math.floor(i / cols) * h}`).join("|") +
        ":fill=0x202428[o]",
      "-map",
      "[o]",
      "-q:v",
      "3",
      out,
    ]);
    for (const f of files) fs.unlinkSync(f);
  };
  const film = async (name, frames, fps, shoot) => {
    const dir = path.join(EV, `_f_${name}`);
    fs.mkdirSync(dir, { recursive: true });
    for (let i = 0; i < frames; i++)
      fs.renameSync(await shoot(i), path.join(dir, `${String(i).padStart(4, "0")}.jpg`));
    const enc = (out, filter) =>
      execFileSync("ffmpeg", [
        "-y",
        "-loglevel",
        "error",
        "-framerate",
        String(fps),
        "-i",
        path.join(dir, "%04d.jpg"),
        ...(filter ? ["-vf", filter] : []),
        "-c:v",
        "libx264",
        "-pix_fmt",
        "yuv420p",
        "-crf",
        "23",
        "-movflags",
        "+faststart",
        path.join(EV, out),
      ]);
    return { enc, done: () => fs.rmSync(dir, { recursive: true }) };
  };
  const only = args[0];
  for (const dress of ["police", "jacket"]) {
    if (!only || only === "views") {
      // 24 viewpoints (and the eye's) at the moments that matter.
      for (const [label, t] of [
        ["grip", 0.8],
        ["lid-opening", 1.3],
        ["pour", 2.45],
        ["to-mouth", 2.95],
        ["lid-closing", 3.98],
      ]) {
        const files = [];
        for (const [, cam] of VIEWS) files.push(await snap(t, dress, cam));
        grid(files, 5, path.join(EV, `views-${dress}-${label}-${t}s.jpg`), 384, 216);
      }
    }
    if (!only || only === "timeline") {
      // The whole timeline every 0.1 s: the eye's view, and from the front-left with the arms drawn.
      for (const [label, cam] of [
        ["pov", { eye: true }],
        ["front-left", { focus: "centre", from: [-0.5, 0.25, -0.62], fovI: 46 }],
        ["right", { focus: "centre", from: [0.75, 0.15, 0.1], fovI: 46 }],
      ]) {
        const files = [];
        for (let i = 0; i <= 50; i++) files.push(await snap(i / 10, dress, cam));
        grid(files, 9, path.join(EV, `timeline-${dress}-${label}.jpg`), 320, 180);
      }
      // Contact changes frame by frame (60 a second): the lid opening and closing, close up.
      for (const [label, a, b] of [
        ["open", 1.0, 1.6],
        ["close", 3.74, 4.3],
      ]) {
        const files = [];
        for (let t = a; t <= b + 1e-6; t += 1 / 60)
          files.push(await snap(t, dress, { focus: "lid", from: [-0.04, 0.1, 0.15] }));
        grid(files, 8, path.join(EV, `frames-${dress}-lid-${label}.jpg`), 320, 180);
      }
    }
    if (!only || only === "fov") {
      // The eye's view at each picture shape and field of view the viewmodel can be drawn with.
      const files = [];
      for (const t of [1.3, 2.45, 3.14])
        for (const cam of [
          { eye: true, aspect: 4 / 3 },
          { eye: true },
          { eye: true, aspect: 21 / 9 },
          { eye: true, fov: 50 },
          { eye: true, fov: 75 },
        ])
          files.push(await snap(t, dress, cam));
      grid(files, 5, path.join(EV, `fov-${dress}.jpg`), 448, 216);
    }
    if (!only || only === "film") {
      // The eye's view at 60 frames a second: normal speed, half and quarter.
      const pov = await film(`pov-${dress}`, 301, 60, (i) => snap(i / 60, dress, { eye: true }));
      pov.enc(`pov-${dress}-normal.mp4`);
      pov.enc(`pov-${dress}-half-speed.mp4`, "setpts=2*PTS");
      pov.enc(`pov-${dress}-quarter-speed.mp4`, "setpts=4*PTS");
      pov.done();
      // Round the arms once while it plays (30 frames a second), the solved upper arms drawn in.
      const orbit = await film(`orbit-${dress}`, 151, 30, (i) => {
        const a = (i / 150) * Math.PI * 2;
        return snap(i / 30, dress, {
          focus: "centre",
          from: [Math.sin(a) * 0.7, 0.22, Math.cos(a) * 0.7],
          fovI: 46,
        });
      });
      orbit.enc(`orbit-${dress}.mp4`);
      orbit.done();
    }
  }
}
if (mode === "game") {
  // The game's own viewmodel (scripts/br/attach-check): the gun down, the hands on that gun's
  // sleeves, the gun back; and a use stopped part way, on both sleeves.
  const game = await openLab("scripts/br/attach-check/entry.ts");
  const gp = game.page;
  const guns = {
    police: { item: "m4", mag: 30, optic: null, muzzle: null },
    jacket: { item: "ak47", mag: 30, optic: null, muzzle: null },
  };
  const tmpG = (i) => path.join(OUT, `_game_${i}.png`);
  const montageG = (files, cols, out) => {
    execFileSync("ffmpeg", [
      "-y",
      "-loglevel",
      "error",
      ...files.flatMap((f) => ["-i", f]),
      "-filter_complex",
      files.map((_, i) => `[${i}:v]scale=480:-1[v${i}]`).join(";") +
        ";" +
        files.map((_, i) => `[v${i}]`).join("") +
        `xstack=inputs=${files.length}:layout=` +
        files.map((_, i) => `${(i % cols) * 480}_${Math.floor(i / cols) * 270}`).join("|") +
        "[o]",
      "-map",
      "[o]",
      "-q:v",
      "4",
      out,
    ]);
    for (const f of files) fs.unlinkSync(f);
  };
  for (const [dress, gun] of Object.entries(guns)) {
    const files = [];
    let i = 0,
      last = 0;
    await gp.evaluate(([g]) => window.pillsTo(g, null, 800), [gun]);
    for (const t of [
      0.0, 0.12, 0.3, 0.8, 1.3, 1.5, 2.1, 2.5, 2.9, 3.14, 3.9, 4.2, 4.6, 4.75, 4.9, 5.0,
    ]) {
      const ok = await gp.evaluate(
        ([g, at, ms]) => window.pillsTo(g, at, ms),
        [gun, t, Math.max(16, (t - last) * 1000)],
      );
      if (!ok) throw new Error("the game's viewmodel has no Painkillers clip");
      last = t;
      files.push(tmpG(i));
      await gp.screenshot({ path: tmpG(i++) });
    }
    montageG(files, 4, path.join(OUT, `game-${dress}.jpg`));
    // Stopped at four moments: 100 ms and 600 ms after.
    const cut = [];
    i = 0;
    for (const stop of [0.4, 1.3, 2.4, 3.1, 4.0]) {
      await gp.evaluate(([g]) => window.pillsTo(g, null, 1000), [gun]);
      await gp.evaluate(([g, at]) => window.pillsTo(g, at, at * 1000), [gun, stop]);
      for (const after of [100, 500]) {
        await gp.evaluate(
          ([g, ms]) => window.pillsTo(g, null, ms),
          [gun, after === 100 ? 100 : 400],
        );
        cut.push(tmpG(i));
        await gp.screenshot({ path: tmpG(i++) });
      }
    }
    montageG(cut, 5, path.join(OUT, `game-cancel-${dress}.jpg`));
  }
  await game.close();
}
await lab.close();
