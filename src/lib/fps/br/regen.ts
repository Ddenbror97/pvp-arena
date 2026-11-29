import { INVENTORY, ITEMS, type HealDef, type ItemId } from "./items";

/**
 * Health over time (owner, 2026-11-29: Painkillers, "2 HP every second for 30 seconds"), on the
 * server's match clock only. A taken dose is one record on the loadout (`Loadout.regen`): when
 * it was taken and how many of its ticks have been given, so it survives a reconnect and the
 * room's checkpoints with the rest of the kit, and a slow tick or a late step can never give a
 * tick twice or skip one: each tick is due at `from + n × everyMs` and is given once, in order.
 * A tick at full health gives nothing and is spent (nothing is saved up for later); damage taken
 * in between is healed by the ticks still to come. No timers: the match steps it with everything
 * else (stepRegen), in a fixed place in its tick, after the tick's damage.
 */
export type Regen = { item: ItemId; from: number; done: number };

/** The item's health over time, or null for an ordinary heal. */
export const regenOf = (id: ItemId) => {
  const d = ITEMS[id] as HealDef;
  return d.category === "heal" && d.regen ? d.regen : null;
};

/**
 * A use of this item goes on when the player is hit (Painkillers: "taking damage should not
 * automatically cancel consumption"); a bandage's or a medkit's stops.
 */
export const keepsOnHit = (id: ItemId) => {
  const d = ITEMS[id] as HealDef;
  return d.category === "heal" && !!d.keepOnHit;
};

/** A dose is working (its ticks not all given). */
export const regenActive = (r: Regen | null | undefined) => {
  if (!r) return false;
  const d = regenOf(r.item);
  return !!d && r.done < d.ticks;
};

/** Start a dose taken at `now` (the use finished): its first tick a period later. */
export function startRegen(l: { regen?: Regen | null }, id: ItemId, now: number) {
  l.regen = { item: id, from: now, done: 0 };
}

/**
 * Give the ticks due by `now`, in order, each once; returns the health given. A dead player's
 * dose is cleared (it never carries past an elimination).
 */
export function stepRegen(
  l: { hp: number; regen?: Regen | null },
  now: number,
  dead = false,
): number {
  const r = l.regen;
  if (!r) return 0;
  const d = regenOf(r.item);
  if (!d || dead || l.hp <= 0) {
    l.regen = null;
    return 0;
  }
  let given = 0;
  while (r.done < d.ticks && now >= r.from + (r.done + 1) * d.everyMs) {
    const add = Math.max(0, Math.min(d.perTick, INVENTORY.maxHealth - l.hp));
    l.hp = Math.round((l.hp + add) * 10) / 10;
    given += add;
    r.done++;
  }
  if (r.done >= d.ticks) l.regen = null;
  return given;
}

/** Milliseconds of a dose still to run (0: none working). */
export function regenLeftMs(r: Regen | null | undefined, now: number) {
  if (!r) return 0;
  const d = regenOf(r.item);
  if (!d) return 0;
  return Math.max(0, r.from + d.ticks * d.everyMs - now);
}
