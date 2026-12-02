import { describe, expect, it } from "vitest";
import {
  joinGroup,
  assignSlot,
  createBombMatch,
  spectateTargets,
  startBombMatch,
  stepBombMatch,
  teamOf,
  validateBombInput,
} from "../src/lib/fps/bomb/match";
import { BOMB_RULES, type BombMatchState } from "../src/lib/fps/bomb/rules";
import { SANDGATE_SITES } from "../src/lib/fps/bomb/sandgate";
import { TICK_MS } from "../src/lib/fps/simulation";

const slots = Array.from({ length: 10 }, (_, i) => ({ id: `p${i}`, name: `P${i}`, bot: true }));
let seq = 0;
const input = (extra: Record<string, unknown> = {}) => ({
  v: 1,
  type: "input",
  combatVersion: 2,
  seq: ++seq,
  forward: 0,
  strafe: 0,
  yaw: 0,
  pitch: 0,
  weapon: "rifle",
  fire: false,
  reload: false,
  jump: false,
  sprint: false,
  ...extra,
});
function match(seed = 7) {
  const s = createBombMatch(slots, 0, seed);
  startBombMatch(s, 0);
  return s;
}
/** Step until `until` (ms) with per-tick inputs from `make`. */
function run(
  s: BombMatchState,
  from: number,
  until: number,
  make: () => Record<number, unknown> = () => ({}),
) {
  let t = from;
  while (t < until) {
    t += TICK_MS;
    stepBombMatch(s, make(), t);
  }
  return t;
}
const team = (s: BombMatchState, name: "police" | "terrorist") =>
  s.players.filter((p) => teamOf(s, p) === name);
const live = (s: BombMatchState) => run(s, 0, BOMB_RULES.freezeMs + TICK_MS);
const siteCentre = (k: "A" | "B") => {
  const r = SANDGATE_SITES[k];
  return { x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 };
};
function park(s: BombMatchState, slot: number, x: number, z: number) {
  Object.assign(s.players[slot]!, { x, z, y: 0, velocityY: 0 });
}
/** Kill everyone on `which` (hp 0, dead) without events. */
function wipe(s: BombMatchState, which: "police" | "terrorist") {
  for (const p of team(s, which)) Object.assign(p, { hp: 0, dead: true });
}

describe("Bomb Defusal rules (5v5 practice)", () => {
  it("restores the knife beside the AWP: draw delay, slash/stab cooldowns, armour and rifle ammunition", () => {
    const s = match();
    let now = live(s);
    for (const p of s.players) park(s, p.slot, 25 + p.slot * 0.1, 30);
    park(s, 0, 0, -13);
    park(s, 5, 0, -14);
    Object.assign(s.players[0]!, { primary: "awp", ammo: 7, reserve: 20 });
    Object.assign(s.players[5]!, { yaw: Math.PI, armor: 100 });
    const tick = (extra: Record<string, unknown> = {}) =>
      stepBombMatch(s, { 0: input({ weapon: "knife", ...extra }) }, (now += TICK_MS));
    tick({ fire: true });
    expect(s.players[0]!.weapon).toBe("knife");
    expect(s.players[5]!.hp).toBe(100);
    while (now < s.players[0]!.weaponReadyAt!) tick();
    tick({ fire: true });
    expect(s.players[5]!.hp).toBe(66);
    tick({ fire: true });
    expect(s.players[5]!.hp).toBe(66);
    while (now < s.players[0]!.nextAttackAt!) tick();
    tick({ alt: true });
    expect(s.players[5]!.hp).toBe(11);
    expect(s.players[0]).toMatchObject({ primary: "awp", ammo: 7, reserve: 20 });
    while (now < s.players[0]!.nextAttackAt!) tick();
    tick({ alt: true });
    expect(s.events.find((e) => e.type === "kill")).toMatchObject({
      weapon: "knife",
      slot: 0,
      victim: 5,
    });
    tick({ weapon: "rifle" });
    expect(s.players[0]!.weapon).toBe("rifle");
  });

  it("knife misses out of reach and cannot damage a teammate", () => {
    const s = match();
    let now = live(s);
    park(s, 0, 0, -13);
    park(s, 1, 0, -14);
    park(s, 5, 0, -17);
    const tick = () =>
      stepBombMatch(s, { 0: input({ weapon: "knife", fire: true }) }, (now += TICK_MS));
    for (let i = 0; i < 60; i++) tick();
    expect(s.players[1]!.hp).toBe(100);
    expect(s.players[5]!.hp).toBe(100);
    expect(s.events.filter((e) => e.type === "hit")).toHaveLength(0);
  });

  it("records the AWP on a lethal shot for the kill-feed icon", () => {
    const s = match();
    let now = live(s);
    park(s, 0, 0, -13);
    park(s, 5, 0, -14);
    Object.assign(s.players[0]!, { primary: "awp", ammo: 7 });
    Object.assign(s.players[5]!, { hp: 1, yaw: Math.PI });
    stepBombMatch(s, { 0: input({ fire: true }) }, (now += TICK_MS));
    expect(s.events.find((e) => e.type === "kill")).toMatchObject({
      weapon: "rifle",
      primary: "awp",
      slot: 0,
      victim: 5,
    });
  });

  it("prefers a human Terrorist over bots at round start across seeds", () => {
    for (let seed = 0; seed < 20; seed++) {
      const s = createBombMatch(
        slots.map((p, i) => ({ ...p, bot: i !== 6 })),
        0,
        seed,
      );
      startBombMatch(s, 0);
      expect(s.bomb).toMatchObject({ state: "carried", carrier: 6 });
    }
  });

  it("chooses only among human Terrorists and follows the side switch at halftime", () => {
    for (let seed = 0; seed < 12; seed++) {
      const s = createBombMatch(
        slots.map((p, i) => ({ ...p, bot: ![0, 6, 8].includes(i) })),
        0,
        seed,
      );
      startBombMatch(s, 0);
      expect([6, 8]).toContain((s.bomb as { carrier: number }).carrier);
      s.phase = "halftime";
      s.phaseEndsAt = TICK_MS * 2;
      run(s, 0, TICK_MS * 3);
      expect(s.half).toBe(2);
      expect(s.bomb).toMatchObject({ state: "carried", carrier: 0 });
    }
  });

  it("hands a bot's bomb to a joining human during freeze without stealing from another human", () => {
    const s = match();
    const oldCarrier = (s.bomb as { carrier: number }).carrier;
    const first = oldCarrier === 9 ? 8 : 9;
    assignSlot(s, first, { id: "human-1", name: "Human", bot: false });
    expect(s.bomb).toMatchObject({ carrier: first });
    const second = first === 5 ? 6 : 5;
    assignSlot(s, second, { id: "human-2", name: "Human 2", bot: false });
    expect(s.bomb).toMatchObject({ carrier: first });
    assignSlot(s, first, { id: "replacement-bot", name: "Bot", bot: true });
    expect(s.bomb).toMatchObject({ carrier: second });
  });

  it("never teleports a live round's bomb when a human joins", () => {
    const s = match();
    live(s);
    const before = { ...s.bomb };
    const carrier = (s.bomb as { carrier: number }).carrier;
    assignSlot(s, carrier === 9 ? 8 : 9, { id: "human-1", name: "Human", bot: false });
    expect(s.bomb).toEqual(before);
  });

  it("prefers an in-range human for a dropped bomb, but never transfers it to a distant human", () => {
    for (const near of [true, false]) {
      const s = match();
      const t = live(s);
      assignSlot(s, 6, { id: "human", name: "Human", bot: false });
      park(s, 5, 0, -13);
      park(s, 6, near ? 0 : 6, -13);
      s.bomb = { state: "dropped", x: 0, y: 0, z: -13 };
      run(s, t, t + TICK_MS * 2);
      expect(s.bomb).toMatchObject({ state: "carried", carrier: near ? 6 : 5 });
    }
  });

  it("alpha starts as Police, bravo as Terrorists; each round one random Terrorist carries the bomb", () => {
    const s = match();
    expect(team(s, "police").map((p) => p.slot)).toEqual([0, 1, 2, 3, 4]);
    expect(team(s, "terrorist").map((p) => p.slot)).toEqual([5, 6, 7, 8, 9]);
    const carriers = new Set<number>();
    let t = 0;
    for (let r = 0; r < 12; r++) {
      expect(s.bomb.state).toBe("carried");
      const c = (s.bomb as { carrier: number }).carrier;
      expect(teamOf(s, s.players[c]!)).toBe("terrorist");
      carriers.add(c);
      t = run(s, t, t + BOMB_RULES.freezeMs + TICK_MS);
      wipe(s, "terrorist");
      t = run(s, t, t + BOMB_RULES.roundEndMs + 2 * TICK_MS);
    }
    expect(carriers.size).toBeGreaterThan(2);
  });

  it("freeze time holds everyone in place; the round goes live after 15 s", () => {
    const s = match();
    const start = { x: s.players[0]!.x, z: s.players[0]!.z };
    run(s, 0, BOMB_RULES.freezeMs - 100, () => ({ 0: input({ forward: 1 }) }));
    expect(s.phase).toBe("freeze");
    expect({ x: s.players[0]!.x, z: s.players[0]!.z }).toEqual(start);
    run(s, BOMB_RULES.freezeMs - 100, BOMB_RULES.freezeMs + 500, () => ({
      0: input({ forward: 1 }),
    }));
    expect(s.phase).toBe("live");
    expect(s.players[0]!.z).not.toBe(start.z);
  });

  it("round timer expiry without a plant: Police win", () => {
    const s = match();
    run(s, 0, BOMB_RULES.freezeMs + BOMB_RULES.roundMs + TICK_MS);
    expect(s.lastRound).toMatchObject({ winner: "police", reason: "time", group: "alpha" });
    expect(s.score).toEqual({ alpha: 1, bravo: 0 });
  });

  it("the carrier plants only inside a bombsite, after 3.2 s holding use; releasing interrupts", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    park(s, c, 0, 0); // mid: not a site
    t = run(s, t, t + 4000, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("carried");
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    t = run(s, t, t + 2000, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("planting");
    t = run(s, t, t + 100, () => ({ [c]: input() }));
    expect(s.bomb.state).toBe("carried");
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb).toMatchObject({ state: "planted", site: "A" });
  });

  it("a planted bomb explodes after 40 s: Terrorists win, and the blast kills nearby players", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("planted");
    park(s, 0, a.x + 3, a.z); // a Police player standing next to it
    t = run(s, t, t + BOMB_RULES.bombMs + 200);
    expect(s.bomb.state).toBe("exploded");
    expect(s.players[0]!.hp).toBe(0);
    expect(s.lastRound).toMatchObject({ winner: "terrorist", reason: "bomb" });
  });

  it("the round timer does not end a round once the bomb is planted", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const b = siteCentre("B");
    park(s, c, b.x, b.z);
    // Plant with 5 s left on the round clock.
    t = run(s, t, s.roundEndsAt - 5000);
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("planted");
    t = run(s, t, s.roundEndsAt + 3000);
    expect(s.phase).toBe("live");
  });

  it("Police defuse in 10 s (one defuser at a time); interrupting resets it", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const b = siteCentre("B");
    park(s, c, b.x, b.z);
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    const bomb = s.bomb as { x: number; z: number };
    park(s, 1, bomb.x + 1.3, bomb.z);
    park(s, 2, bomb.x - 1.3, bomb.z);
    t = run(s, t, t + 4000, () => ({ 1: input({ use: true }), 2: input({ use: true }) }));
    expect(s.bomb).toMatchObject({ state: "planted", defuser: 1 });
    t = run(s, t, t + 200, () => ({ 1: input(), 2: input({ use: true }) })); // 1 lets go, 2 takes over afresh
    expect(s.bomb).toMatchObject({ defuser: 2 });
    t = run(s, t, t + BOMB_RULES.defuseMs - 500, () => ({ 2: input({ use: true }) }));
    expect(s.bomb.state).toBe("planted");
    t = run(s, t, t + 800, () => ({ 2: input({ use: true }) }));
    expect(s.bomb.state).toBe("defused");
    expect(s.lastRound).toMatchObject({ winner: "police", reason: "defuse" });
    expect(s.players[2]!.crouched).toBe(false);
  });

  it("a defuse kit halves the defuse to 5 s, and the defuser kneels while defusing", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const b = siteCentre("B");
    park(s, c, b.x, b.z);
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    const bomb = s.bomb as { x: number; z: number };
    park(s, 1, bomb.x + 1.3, bomb.z);
    s.players[1]!.defuseKit = true;
    t = run(s, t, t + 300, () => ({ 1: input({ use: true }) }));
    expect(s.bomb).toMatchObject({
      state: "planted",
      defuser: 1,
      defuseMs: BOMB_RULES.defuseKitMs,
    });
    expect(s.players[1]!.crouched).toBe(true);
    t = run(s, t, t + BOMB_RULES.defuseKitMs - 600, () => ({ 1: input({ use: true }) }));
    expect(s.bomb.state).toBe("planted");
    t = run(s, t, t + 600, () => ({ 1: input({ use: true }) }));
    expect(s.bomb.state).toBe("defused");
    expect(s.players[1]!.crouched).toBe(false);
  });

  it("Terrorists cannot be the defuser and Police can never pick up the bomb", () => {
    const s = match();
    const t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    park(s, c, 0, -5); // open ground in mid
    const where = { x: 0, z: -5 };
    Object.assign(s.players[c]!, { hp: 1 });
    // Kill the carrier with a direct hit from a Police player placed in front of them.
    park(s, 0, where.x, where.z - 6);
    let tt = t;
    for (let i = 0; i < 20 && s.players[c]!.hp > 0; i++)
      tt = run(s, tt, tt + TICK_MS, () => ({
        0: input({ fire: true, yaw: Math.PI, pitch: -0.02 }),
      }));
    expect(s.players[c]!.hp).toBe(0);
    expect(s.bomb.state).toBe("dropped");
    const d = s.bomb as { x: number; z: number };
    park(s, 0, d.x, d.z);
    tt = run(s, tt, tt + 300);
    expect(s.bomb.state).toBe("dropped");
    const other = team(s, "terrorist").find((p) => p.slot !== c)!;
    park(s, other.slot, d.x + 0.4, d.z);
    run(s, tt, tt + 300);
    expect(s.bomb).toMatchObject({ state: "carried", carrier: other.slot });
  });

  it("a tick without a new input does not interrupt the plant (late packets: owner, 2026-12-02)", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    // Every third tick brings no input from the carrier (a bunched or late packet).
    let n = 0;
    t = run(s, t, t + BOMB_RULES.plantMs + 400, () =>
      ++n % 3 === 0 ? {} : { [c]: input({ use: true }) },
    );
    expect(s.events.some((e) => e.type === "plant-abort")).toBe(false);
    expect(s.bomb).toMatchObject({ state: "planted", site: "A" });
  });

  it("the plant still stops once inputs stop holding use, or none come for longer than the grace", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    t = run(s, t, t + 500, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("planting");
    t = run(s, t, t + BOMB_RULES.useGraceMs + 100);
    expect(s.bomb.state).toBe("carried");
  });

  it("a dead player's primary falls where they died; E takes it and leaves your own in its place", () => {
    const s = match();
    let now = live(s);
    park(s, 0, 0, -13);
    park(s, 5, 0, -14);
    Object.assign(s.players[5]!, { hp: 1, yaw: Math.PI, primary: "awp", ammo: 3, reserve: 20 });
    stepBombMatch(s, { 0: input({ fire: true }) }, (now += TICK_MS));
    expect(s.players[5]!.hp).toBe(0);
    expect(s.guns).toHaveLength(1);
    expect(s.guns![0]).toMatchObject({
      primary: "awp",
      ammo: 3,
      reserve: 20,
      side: teamOf(s, s.players[5]!),
    });
    // A human (bots keep their guns) walks onto it and presses E.
    const me = s.players[1]!;
    me.bot = false;
    park(s, 1, s.guns![0]!.x + 0.5, s.guns![0]!.z);
    const ammoBefore = me.ammo;
    stepBombMatch(s, { 1: input({ use: true }) }, (now += TICK_MS));
    expect(me.primary).toBe("awp");
    expect(me).toMatchObject({ ammo: 3, reserve: 20, weapon: "rifle" });
    expect(s.guns).toHaveLength(1);
    expect(s.guns![0]).toMatchObject({ primary: "rifle", ammo: ammoBefore, side: "police" });
    // Holding E does not swap back and forth: one press, one pickup.
    stepBombMatch(s, { 1: input({ use: true }) }, (now += TICK_MS));
    expect(me.primary).toBe("awp");
    // Out of reach: nothing.
    park(s, 1, s.guns![0]!.x + 3, s.guns![0]!.z);
    stepBombMatch(s, { 1: input() }, (now += TICK_MS));
    stepBombMatch(s, { 1: input({ use: true }) }, (now += TICK_MS));
    expect(me.primary).toBe("awp");
  });

  it("the carrier on a bombsite plants with E rather than taking a gun; a new round clears the floor", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    s.players[c]!.bot = false;
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    s.guns = [
      {
        id: 99,
        primary: "awp",
        side: "police",
        ammo: 5,
        reserve: 30,
        x: a.x,
        y: 0,
        z: a.z,
        yaw: 0,
      },
    ];
    t = run(s, t, t + 200, () => ({ [c]: input({ use: true }) }));
    expect(s.bomb.state).toBe("planting");
    expect(s.players[c]!.primary).toBeUndefined();
    wipe(s, "police");
    run(s, t, t + BOMB_RULES.roundEndMs + 500);
    expect(s.guns).toEqual([]);
  });

  it("elimination: all Terrorists dead before a plant → Police; all Police dead → Terrorists", () => {
    const a = match();
    let t = live(a);
    wipe(a, "terrorist");
    run(a, t, t + TICK_MS * 2);
    expect(a.lastRound).toMatchObject({ winner: "police", reason: "elimination" });
    const b = match();
    t = live(b);
    wipe(b, "police");
    run(b, t, t + TICK_MS * 2);
    expect(b.lastRound).toMatchObject({ winner: "terrorist", reason: "elimination" });
  });

  it("after a plant, losing every Terrorist does not end the round: the bomb must still resolve", () => {
    const s = match();
    let t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const a = siteCentre("A");
    park(s, c, a.x, a.z);
    t = run(s, t, t + BOMB_RULES.plantMs + 200, () => ({ [c]: input({ use: true }) }));
    wipe(s, "terrorist");
    t = run(s, t, t + 2000);
    expect(s.phase).toBe("live");
    run(s, t, t + BOMB_RULES.bombMs);
    expect(s.lastRound).toMatchObject({ winner: "terrorist", reason: "bomb" });
  });

  it("no friendly fire", () => {
    const s = match();
    const t = live(s);
    park(s, 0, 0, -5);
    park(s, 1, 0, -11); // teammate straight ahead
    run(s, t, t + 1000, () => ({ 0: input({ fire: true, yaw: 0, pitch: -0.02 }) }));
    expect(s.players[1]!.hp).toBe(100);
  });

  it("best of 13 switches sides after six and does not end at 6–6", () => {
    const s = match();
    let t = 0;
    const win = (group: "alpha" | "bravo") => {
      t = run(s, t, t + BOMB_RULES.freezeMs + TICK_MS);
      const loser = s.players.find((p) => p.group !== group)!;
      wipe(s, teamOf(s, loser));
      t = run(s, t, t + TICK_MS * 2);
      if (s.phase === "round-end") t = run(s, t, s.phaseEndsAt + TICK_MS);
    };
    for (let i = 0; i < 6; i++) win(i % 2 ? "bravo" : "alpha");
    expect(s.phase).toBe("halftime");
    expect(s.score).toEqual({ alpha: 3, bravo: 3 });
    expect(s.firstHalf).toEqual({ alpha: 3, bravo: 3 });
    t = run(s, t, s.phaseEndsAt + TICK_MS);
    expect(s.round).toBe(7);
    expect(s.half).toBe(2);
    expect(team(s, "police").every((p) => p.group === "bravo")).toBe(true);
    expect(s.players.every((p) => p.hp === 100 && p.ammo === 30)).toBe(true);
    for (let i = 0; i < 6; i++) win(i % 2 ? "bravo" : "alpha");
    expect(s.score).toEqual({ alpha: 6, bravo: 6 });
    expect(s.phase).toBe("freeze");
    expect(s.round).toBe(13);
    win("alpha");
    expect(s.phase).toBe("completed");
    expect(s.winner).toBe("alpha");
    expect(s.score).toEqual({ alpha: 7, bravo: 6 });
  });
  it("ends a sweep at seven wins, preserving the halftime switch", () => {
    const s = match();
    let t = 0;
    for (let i = 0; i < 7; i++) {
      t = run(s, t, t + BOMB_RULES.freezeMs + TICK_MS);
      wipe(s, teamOf(s, s.players[5]!));
      t = run(s, t, t + TICK_MS * 2);
      if (s.phase === "round-end" || s.phase === "halftime") t = run(s, t, s.phaseEndsAt + TICK_MS);
    }
    expect(s.winner).toBe("alpha");
    expect(s.score).toEqual({ alpha: 7, bravo: 0 });
    expect(s.half).toBe(2);
  });

  it("a human replacing a bot keeps the slot's life, team, bomb and score", () => {
    const s = match();
    const t = live(s);
    const c = (s.bomb as { carrier: number }).carrier;
    const before = { ...s.players[c]! };
    assignSlot(s, c, { id: "human-1", name: "Jesper", bot: false });
    run(s, t, t + 500);
    expect(s.players[c]).toMatchObject({
      id: "human-1",
      bot: false,
      hp: before.hp,
      group: before.group,
    });
    expect(s.bomb).toMatchObject({ carrier: c });
  });

  it("dead players may only spectate living teammates", () => {
    const s = match();
    live(s);
    Object.assign(s.players[0]!, { hp: 0, dead: true });
    Object.assign(s.players[1]!, { hp: 0, dead: true });
    expect(spectateTargets(s, 0)).toEqual([2, 3, 4]);
    wipe(s, "police");
    expect(spectateTargets(s, 0)).toEqual([]);
  });

  it("input validation: the shared FPS input plus a boolean use key, nothing else", () => {
    expect(validateBombInput(input({ use: true }))).toMatchObject({ use: true });
    expect(validateBombInput(input({ use: "yes" }))).toBeNull();
    expect(validateBombInput(input({ cheat: 1 }))).toBeNull();
    expect(validateBombInput(input({ weapon: "knife" }))!.weapon).toBe("knife");
  });
});

describe("joining a 5v5 room", () => {
  const room = (humans: number[]) => {
    const s = createBombMatch(
      Array.from({ length: 10 }, (_, i) => ({
        id: `p${i}`,
        name: `P${i}`,
        bot: !humans.includes(i),
      })),
      0,
      9,
    );
    return s;
  };
  it("the first player's side is a coin flip, not always Police", () => {
    const empty = room([]);
    expect(joinGroup(empty, () => 0.2)).toBe("alpha");
    expect(joinGroup(empty, () => 0.7)).toBe("bravo");
    const seen = new Set(Array.from({ length: 64 }, () => joinGroup(empty)));
    expect(seen).toEqual(new Set(["alpha", "bravo"]));
  });
  it("later players fill the side with fewer humans; ties are random again", () => {
    expect(joinGroup(room([0]), () => 0.2)).toBe("bravo");
    expect(joinGroup(room([7]), () => 0.7)).toBe("alpha");
    expect(joinGroup(room([0, 6]), () => 0.7)).toBe("bravo");
    expect(joinGroup(room([0, 6]), () => 0.2)).toBe("alpha");
  });
});
