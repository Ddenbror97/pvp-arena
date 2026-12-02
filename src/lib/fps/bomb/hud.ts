import { BOMB_RULES, gunInReach, type GroundGun, type Group, type Team } from "./rules";
import { bombMap, bombsiteIn } from "./maps";
import type { BombView, PublicPlayer } from "./snapshot";
import { boltAction, type Primary } from "../primary";
import type { Weapon } from "../protocol";

/** Pure HUD derivations from one per-recipient snapshot (unit-tested; no DOM, no clock reads). */

export const teamLabel = (team: Team) => (team === "police" ? "Anti-Terrorists" : "Terrorists");
export const myPlayer = (view: BombView) => view.players[view.you]!;
export const myTeam = (view: BombView) => myPlayer(view).team;
export const myGroup = (view: BombView) => myPlayer(view).group;
export const otherGroup = (group: Group): Group => (group === "alpha" ? "bravo" : "alpha");

/**
 * Snipers have no hip crosshair (as in CS): the scope's reticle is their sight. That holds only
 * while the sniper itself is in hand. With a grenade, the pistol or the knife out the crosshair
 * shows as it does for every other primary (owner, 2026-11-16: "when using sniper, there is no
 * crosshair for the grenades"; the HUD hid it whenever the primary was a sniper).
 */
export const sniperHidesCrosshair = (primary: Primary, held: Weapon, grenadeUp: boolean) =>
  boltAction(primary) && held === "rifle" && !grenadeUp;

const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};

/**
 * The top clock: freeze countdown, round clock, or a status word. A planted bomb hides the clock
 * (the bomb timer is never shown, as in the reference games: listen to the beeps).
 */
export function clockText(view: BombView, serverNow: number) {
  switch (view.phase) {
    case "warmup":
      return "WARMUP";
    case "freeze":
      return mmss(view.phaseEndsAt - serverNow);
    case "live":
      return view.bomb.state === "planted" ? "BOMB" : mmss(view.roundEndsAt - serverNow);
    case "round-end":
      return "ROUND OVER";
    case "halftime":
      return "HALFTIME";
    case "completed":
      return "MATCH OVER";
  }
}

/** Living players per team (for the team bar). */
export function aliveByTeam(view: BombView) {
  const out: Record<Team, PublicPlayer[]> = { police: [], terrorist: [] };
  for (const p of view.players) out[p.team].push(p);
  for (const list of Object.values(out)) list.sort((a, b) => a.slot - b.slot);
  return out;
}

type Prompt = { text: string; progress?: number; tone: "info" | "action" | "alert" };

const GUN_NAMES = {
  awp: "AWP",
  mp5: "MP5",
  hunting: "Hunting Rifle",
  spas12: "SPAS-12",
} as const;

/** A gun on the floor's name ("rifle" is its side's: M4A1-S or AK-47). */
export const groundGunName = (g: Pick<GroundGun, "primary" | "side">) =>
  g.primary === "rifle" ? (g.side === "police" ? "M4A1-S" : "AK-47") : GUN_NAMES[g.primary];

/**
 * Objective prompt and progress for the recipient (null: nothing to show). A gun on the floor
 * in reach is offered (E) unless the bomb asks for the key (plant / defuse).
 */
export function objective(view: BombView, serverNow: number): Prompt | null {
  const bomb = bombObjective(view, serverNow);
  if (bomb?.tone === "action" || view.phase !== "live" || view.self.hp <= 0) return bomb;
  const gun = gunInReach(view.guns, view.self);
  return gun ? { text: `Press E to pick up ${groundGunName(gun)}`, tone: "action" } : bomb;
}

function bombObjective(view: BombView, serverNow: number): Prompt | null {
  const me = myPlayer(view),
    self = view.self,
    b = view.bomb,
    team = me.team;
  if (view.phase !== "live" && view.phase !== "freeze") return null;
  if (self.hp <= 0) {
    const watched = view.pov;
    if (!watched || watched.slot !== view.spectating || watched.hp <= 0) return null;
    const name = view.players[watched.slot]?.name ?? "Teammate";
    if (b.state === "planting" && b.carrier === watched.slot && b.plantStartedAt !== undefined)
      return {
        text: `${name} · Planting…`,
        progress: Math.max(0, Math.min(1, (serverNow - b.plantStartedAt) / BOMB_RULES.plantMs)),
        tone: "info",
      };
    if (b.state === "planted" && b.defuser === watched.slot && b.defuseStartedAt !== undefined)
      return {
        text: `${name} · Defusing…`,
        progress: Math.max(
          0,
          Math.min(1, (serverNow - b.defuseStartedAt) / (b.defuseMs ?? BOMB_RULES.defuseMs)),
        ),
        tone: "info",
      };
    return null;
  }
  if (team === "terrorist") {
    if (b.state === "planting" && b.carrier === view.you)
      return {
        text: "Planting…",
        progress: Math.min(1, (serverNow - (b.plantStartedAt ?? serverNow)) / BOMB_RULES.plantMs),
        tone: "action",
      };
    if (b.state === "planting" && b.carrier !== undefined)
      return {
        text: `${view.players[b.carrier]?.name ?? "A teammate"} is planting`,
        progress: Math.min(1, (serverNow - (b.plantStartedAt ?? serverNow)) / BOMB_RULES.plantMs),
        tone: "info",
      };
    if (b.state === "carried" && b.carrier === view.you) {
      const site = bombsiteIn(bombMap(view.mapId), self.x, self.y, self.z);
      return site && view.phase === "live"
        ? { text: `Hold E to plant at ${site}`, tone: "action" }
        : { text: "You have the bomb · plant it at A or B", tone: "info" };
    }
    if (b.state === "dropped") return { text: "The bomb was dropped · pick it up", tone: "alert" };
    if (b.state === "planted")
      return { text: `Bomb planted at ${b.site} · defend it`, tone: "info" };
    return null;
  }
  if (b.state === "planted") {
    if (b.defuser === view.you)
      return {
        text: "Defusing…",
        progress: Math.min(
          1,
          (serverNow - (b.defuseStartedAt ?? serverNow)) / (b.defuseMs ?? BOMB_RULES.defuseMs),
        ),
        tone: "action",
      };
    if (b.defuser !== undefined)
      return {
        text: `${view.players[b.defuser]?.name ?? "A teammate"} is defusing`,
        progress: Math.min(
          1,
          (serverNow - (b.defuseStartedAt ?? serverNow)) / (b.defuseMs ?? BOMB_RULES.defuseMs),
        ),
        tone: "info",
      };
    if (
      b.x !== undefined &&
      Math.hypot(self.x - b.x, self.z - (b.z ?? 0)) <= BOMB_RULES.defuseRadius &&
      Math.abs(self.y - (b.y ?? 0)) < 1.5
    )
      return { text: "Hold E to defuse", tone: "action" };
    return { text: `Bomb planted at ${b.site} · retake and defuse`, tone: "alert" };
  }
  return null;
}

/** Banner text after a round. */
export function roundBanner(view: BombView) {
  const last = view.lastRound;
  if (!last || view.phase !== "round-end") return null;
  const reason = {
    elimination: "Enemy eliminated",
    bomb: "The bomb exploded",
    defuse: "The bomb was defused",
    time: "Time ran out",
  }[last.reason];
  return {
    title: `${teamLabel(last.winner)} win`,
    detail: reason,
    mine: last.group === myGroup(view),
  };
}

export type ScoreRow = PublicPlayer & { you: boolean; hsPercent: number };

/** Scoreboard rows: recipient's team first, each sorted by kills then fewest deaths. */
export function scoreboard(view: BombView) {
  const mine = myTeam(view);
  const rows = (team: Team): ScoreRow[] =>
    view.players
      .filter((p) => p.team === team)
      .map((p) => ({
        ...p,
        you: p.slot === view.you,
        hsPercent: p.kills ? Math.round((p.headshots / p.kills) * 100) : 0,
      }))
      .sort((a, b) => b.kills - a.kills || a.deaths - b.deaths || a.slot - b.slot);
  const other: Team = mine === "police" ? "terrorist" : "police";
  const groupOf = (team: Team) => view.players.find((p) => p.team === team)!.group;
  return [
    { team: mine, group: groupOf(mine), score: view.score[groupOf(mine)], rows: rows(mine) },
    { team: other, group: groupOf(other), score: view.score[groupOf(other)], rows: rows(other) },
  ];
}

/** Final result from the recipient's side. */
export function matchResult(view: BombView): "victory" | "defeat" | "draw" | null {
  if (view.phase !== "completed" || !view.winner) return null;
  if (view.winner === "draw") return "draw";
  return view.winner === myGroup(view) ? "victory" : "defeat";
}

/** The beep interval of a planted bomb (ms): slow at plant, fast near the end. */
export function beepInterval(msLeft: number) {
  const f = Math.max(0, Math.min(1, msLeft / BOMB_RULES.bombMs));
  return 150 + f * 850;
}

/** The minimap's arrow for you: its transform at a position and facing (metres; the game's yaw). */
export const minimapArrow = (x: number, z: number, yaw: number) =>
  `translate(${x.toFixed(2)} ${z.toFixed(2)}) rotate(${((-yaw * 180) / Math.PI).toFixed(1)})`;
