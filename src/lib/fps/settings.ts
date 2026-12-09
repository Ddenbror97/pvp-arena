/**
 * Player settings. Rendering has one configuration (see RENDER_CAP in presentation.ts); a
 * stored `graphics` value from the former High/Low choice is ignored, and so is the former
 * "Reduced motion" toggle (owner, 2026-11-17: removed; the games follow the computer's own
 * reduce-motion setting).
 */
export type StrikeSettings = {
  sensitivity: number;
  /** Master volume, 0 … 1. */
  volume: number;
  /** Each kind of sound on its own level, 0 … 1 (owner, 2026-12-09: "more sound settings"). */
  mix: SoundMix;
  crosshair: number;
  color: string;
};

/**
 * The kinds of sound a mode's engine plays on its own level (audio.ts for the 1v1 and Defuse the
 * Bomb, br/br-audio.ts for the battle royale). One setting each, shared by every mode that has
 * that kind: a mode shows only the ones it plays (SOUND_SLIDERS).
 */
export const SOUND_GROUPS = [
  "weapons",
  "footsteps",
  "feedback",
  "objective",
  "voice",
  "vehicles",
  "ambience",
] as const;
export type SoundGroup = (typeof SOUND_GROUPS)[number];
export type SoundMix = Record<SoundGroup, number>;
export const DEFAULT_SOUND_MIX: SoundMix = {
  weapons: 1,
  footsteps: 1,
  feedback: 1,
  objective: 1,
  voice: 1,
  vehicles: 1,
  ambience: 1,
};
export type SoundMode = "duel" | "bomb" | "br";
type Slider = { group: SoundGroup; label: string; detail: string };
const WEAPONS: Slider = {
  group: "weapons",
  label: "Weapons",
  detail: "Gunshots, reloads, the knife and grenades",
};
const HITS: Slider = {
  group: "feedback",
  label: "Hits and kills",
  detail: "Hit marker, bullets passing close, damage taken, eliminations",
};
/** What each mode's Audio tab shows, in order (each mode's sounds differ). */
export const SOUND_SLIDERS: Record<SoundMode, readonly Slider[]> = {
  duel: [
    WEAPONS,
    { group: "footsteps", label: "Footsteps", detail: "Yours and your opponent's" },
    HITS,
  ],
  bomb: [
    WEAPONS,
    { group: "footsteps", label: "Footsteps", detail: "Yours and every other player's" },
    HITS,
    {
      group: "objective",
      label: "Bomb",
      detail: "The C4 keypad, its beeping once planted, defusing and the detonation",
    },
    {
      group: "voice",
      label: "Announcer and radio",
      detail: "Planting and defusing calls, round wins, bomb planted or defused",
    },
  ],
  br: [
    { ...WEAPONS, detail: "Gunshots, reloads, grenades, the knife and explosions" },
    {
      group: "footsteps",
      label: "Footsteps and players",
      detail:
        "Steps, crawling, ladders, ropes, zip lines, swimming, doors, windows, fences and painkillers",
    },
    {
      group: "feedback",
      label: "Hits and pickups",
      detail: "Hit marker, bullets passing close, armour, healing and loot",
    },
    {
      group: "vehicles",
      label: "Vehicles and flight",
      detail: "Cars, aircraft, the plane and its captain, parachute and falling wind",
    },
    {
      group: "ambience",
      label: "Ambience",
      detail: "Forest, snow, jungle, the shore, gulls and the mine",
    },
  ],
};

export const DEFAULT_STRIKE_SETTINGS: StrikeSettings = {
  sensitivity: 1,
  volume: 1,
  mix: DEFAULT_SOUND_MIX,
  crosshair: 0,
  color: "#ffffff",
};

/** A level from storage: 0 … 1, the default where missing or broken. */
const level = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 1;
export function readStrikeSettings(): StrikeSettings {
  try {
    const value = JSON.parse(localStorage.getItem("strike-settings") ?? "{}");
    return {
      sensitivity: Number.isFinite(value?.sensitivity)
        ? Math.max(0.1, Math.min(3, value.sensitivity))
        : 1,
      volume: Number.isFinite(value?.volume) ? Math.max(0, Math.min(1, value.volume)) : 1,
      mix: Object.fromEntries(
        SOUND_GROUPS.map((group) => [group, level(value?.mix?.[group])]),
      ) as SoundMix,
      crosshair:
        Number.isInteger(value?.crosshair) && value.crosshair >= 0 && value.crosshair < 5
          ? value.crosshair
          : 0,
      color: /^#[0-9a-f]{6}$/i.test(value?.color) ? value.color : "#ffffff",
    };
  } catch {
    return { ...DEFAULT_STRIKE_SETTINGS, mix: { ...DEFAULT_SOUND_MIX } };
  }
}
export function saveStrikeSettings(value: StrikeSettings) {
  try {
    localStorage.setItem("strike-settings", JSON.stringify(value));
  } catch {
    /* Storage may be blocked. */
  }
}
