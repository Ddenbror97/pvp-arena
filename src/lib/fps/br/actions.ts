import { eyeHeight } from "../map";
import type { Fighter } from "./combat";
import {
  canHeal,
  dropEquipped,
  perksOf,
  tabletOf,
  dropFromBag,
  equipFromBag,
  moveEquipped,
  EQUIP_SLOTS,
  pickUp,
  pickUpOnto,
  unequip,
  type EquipSlot,
  type Loose,
} from "./inventory";
import { INVENTORY, ITEMS } from "./items";
import { skinForGun, weaponSkinCode } from "../weapon-skins";
import { isPerkId, PERK_EFFECT, perkOn, perkOperation, type PerkOp } from "./perks";
import { LOOT_GRAB_HEIGHT, lootInSight } from "./loot-reach";
import type { LootWorld } from "./loot-world";
import type { StaticWorld } from "./static-world";

/**
 * Discrete player actions (LOOT-SPEC §3, §12–13): pick up (E), the inventory screen's
 * equip / unequip / drop, and using a healing item. Strict schema like the movement input;
 * the server checks reach, sight and the inventory rules and answers with a result event, so
 * the client never decides what it owns.
 */
export type BrAct =
  /** `gun`: dropped on that weapon card, an attachment goes straight onto that gun. */
  | { act: "pickup"; id: number; gun?: 0 | 1 | 2 }
  | { act: "equip"; index: number; target: number }
  | { act: "unequip"; slot: EquipSlot }
  | { act: "dropBag"; index: number; qty?: number }
  | { act: "dropEquip"; slot: EquipSlot }
  /** Drag between equipment slots: swap main guns, move attachments or plates. */
  | { act: "move"; slot: EquipSlot; to: EquipSlot }
  | { act: "heal"; item: "bandage" | "medkit" | "painkillers" }
  | { act: "cancel" }
  /** Switch the Laser Sight on or off (L): one switch for every laser carried. */
  | { act: "laser" }
  | { act: "throw"; nade: "he" | "smoke" | "fire"; kind: "over" | "medium" | "under" }
  | { act: "enter"; id: number }
  | { act: "exit" }
  /** Open or close a door (doors.ts id). */
  | { act: "door"; id: number }
  /** Take the zip-line's handle at Iron Peaks (zipline.ts). */
  | { act: "zip" }
  /** Get on a ladder at its foot or its top exit (ladders.ts). */
  | { act: "ladder" }
  /** Throw a rope over the roof's edge and go down the wall on it; on it, let go (rappel.ts). */
  | { act: "rappel" }
  /** A floor button in a lift's cab: ride to that stop (lifts.ts, index from the bottom). */
  | { act: "lift"; floor: number }
  /** E at the aircraft's door: board it (the pilot's seat if free, else the passenger's). */
  | { act: "board" }
  /** The passenger moves over to the empty pilot's seat (aircraft-world.ts). */
  | { act: "seat" }
  /** The pilot's engine switch (F): start when off, shut down when running. */
  | { act: "engine" }
  | ({ act: "perk" } & PerkOp);

const KEYS: Record<BrAct["act"], readonly string[]> = {
  pickup: ["id", "gun"],
  equip: ["index", "target"],
  unequip: ["slot"],
  dropBag: ["index", "qty"],
  dropEquip: ["slot"],
  move: ["slot", "to"],
  heal: ["item"],
  cancel: [],
  laser: [],
  throw: ["nade", "kind"],
  enter: ["id"],
  exit: [],
  door: ["id"],
  zip: [],
  ladder: [],
  rappel: [],
  lift: ["floor"],
  board: [],
  seat: [],
  engine: [],
  perk: ["op", "perk", "slot"],
};
const int = (v: unknown, lo: number, hi: number) =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const SLOTS = new Set<string>(EQUIP_SLOTS);

export function validateBrAct(raw: unknown): BrAct | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Partial<
    Record<
      | "v"
      | "type"
      | "act"
      | "id"
      | "index"
      | "target"
      | "slot"
      | "qty"
      | "item"
      | "nade"
      | "kind"
      | "op"
      | "perk"
      | "floor"
      | "to"
      | "gun",
      unknown
    >
  >;
  if (r.v !== 1 || r.type !== "br-act" || typeof r.act !== "string") return null;
  const allowed = KEYS[r.act as BrAct["act"]];
  if (!allowed) return null;
  for (const k of Object.keys(raw))
    if (k !== "v" && k !== "type" && k !== "act" && !allowed.includes(k)) return null;
  switch (r.act) {
    case "pickup":
      if (!int(r.id, 0, 2 ** 31)) return null;
      if (r.gun === undefined) return { act: "pickup", id: r.id as number };
      return int(r.gun, 0, 2)
        ? { act: "pickup", id: r.id as number, gun: r.gun as 0 | 1 | 2 }
        : null;
    case "equip":
      return int(r.index, 0, 63) && (r.target === undefined || int(r.target, 0, 2))
        ? { act: "equip", index: r.index as number, target: (r.target as number | undefined) ?? 0 }
        : null;
    case "unequip":
    case "dropEquip":
      return typeof r.slot === "string" && SLOTS.has(r.slot)
        ? ({ act: r.act, slot: r.slot as EquipSlot } as BrAct)
        : null;
    case "move":
      return typeof r.slot === "string" &&
        SLOTS.has(r.slot) &&
        typeof r.to === "string" &&
        SLOTS.has(r.to)
        ? { act: "move", slot: r.slot as EquipSlot, to: r.to as EquipSlot }
        : null;
    case "dropBag":
      return int(r.index, 0, 63) && (r.qty === undefined || int(r.qty, 1, 999))
        ? {
            act: "dropBag",
            index: r.index as number,
            ...(r.qty !== undefined ? { qty: r.qty as number } : {}),
          }
        : null;
    case "heal":
      return r.item === "bandage" || r.item === "medkit" || r.item === "painkillers"
        ? { act: "heal", item: r.item }
        : null;
    case "cancel":
      return { act: "cancel" };
    case "laser":
      return { act: "laser" };
    case "enter":
      return int(r.id, 0, 999) ? { act: "enter", id: r.id as number } : null;
    case "exit":
      return { act: "exit" };
    case "zip":
      return { act: "zip" };
    case "board":
      return { act: "board" };
    case "seat":
      return { act: "seat" };
    case "engine":
      return { act: "engine" };
    case "ladder":
      return { act: "ladder" };
    case "rappel":
      return { act: "rappel" };
    case "lift":
      return int(r.floor, 0, 63) ? { act: "lift", floor: r.floor as number } : null;
    case "door":
      return int(r.id, 0, 2 ** 20) ? { act: "door", id: r.id as number } : null;
    case "perk":
      if (r.op === "activate")
        return isPerkId(r.perk) && int(r.slot, 0, 2)
          ? { act: "perk", op: "activate", perk: r.perk, slot: r.slot as number }
          : null;
      if (r.op === "deactivate")
        return r.perk === undefined && int(r.slot, 0, 2)
          ? { act: "perk", op: "deactivate", slot: r.slot as number }
          : null;
      return null;
    case "throw":
      return (r.nade === "he" || r.nade === "smoke" || r.nade === "fire") &&
        (r.kind === "over" || r.kind === "medium" || r.kind === "under")
        ? { act: "throw", nade: r.nade, kind: r.kind }
        : null;
  }
  return null;
}

/** Result for the acting player only: the pickup notification or why it was refused. */
export type ActEvent = {
  type: "act";
  seat: number;
  act: BrAct["act"];
  ok: boolean;
  reason?: string;
  item?: string;
  qty?: number;
  /** A perk choice that filled the tablet's third slot: the tablet is used up (perks.ts). */
  used?: boolean;
};

/** Lay dropped items around the feet on whatever floor is there (never inside walls). */
export function layDown(loot: LootWorld, world: StaticWorld, f: Fighter, drops: readonly Loose[]) {
  const n = drops.length;
  drops.forEach((d, i) => {
    let placed = false;
    for (const ring of [0.7, 1.2, 0.35, 0]) {
      const a = (i / Math.max(1, n)) * Math.PI * 2 + f.seat;
      const x = f.body.x + Math.cos(a) * ring,
        z = f.body.z + Math.sin(a) * ring;
      const y = world.supportAt(x, z, 0.15, f.body.y + 0.4);
      if (Math.abs(y - f.body.y) > 1.2 || world.blocked(x, y + 0.05, z, 0.4, 0.15)) continue;
      loot.add({ ...d, dropped: true }, x, y, z);
      placed = true;
      break;
    }
    if (!placed) loot.add({ ...d, dropped: true }, f.body.x, f.body.y, f.body.z);
  });
}

export function applyBrAct(
  f: Fighter,
  a: BrAct,
  loot: LootWorld,
  world: StaticWorld,
  now: number,
): ActEvent {
  const res = (ok: boolean, reason?: string, extra?: Partial<ActEvent>): ActEvent => ({
    type: "act",
    seat: f.seat,
    act: a.act,
    ok,
    ...(reason ? { reason } : {}),
    ...extra,
  });
  if (f.dead) return res(false, "You are out");
  const onFoot = f.body.phase === "ground" || f.body.phase === "swim";
  if (!onFoot && a.act !== "cancel" && a.act !== "laser") return res(false, "Land first");
  const changed = () => {
    f.kitVersion++;
  };
  switch (a.act) {
    case "pickup": {
      const item = loot.items.get(a.id);
      if (!item) return res(false, "Gone");
      const ex = f.body.x,
        ey = f.body.y + eyeHeight(f.body),
        ez = f.body.z;
      const dist = Math.hypot(item.x - ex, item.y + LOOT_GRAB_HEIGHT - ey, item.z - ez);
      if (dist > INVENTORY.reachM) return res(false, "Too far");
      if (!lootInSight(world, ex, ey, ez, item, dist)) return res(false, "Out of reach");
      const before = item.qty;
      // A gun without a skin of its own takes the picker's skin for that gun, if they have one.
      const ownSkin = (gun: string) => weaponSkinCode(skinForGun(f.wskins, gun));
      const out =
        a.gun === undefined
          ? pickUp(f.kit, item, ownSkin)
          : pickUpOnto(f.kit, item, a.gun, ownSkin);
      if (!out.ok) return res(false, out.reason, { item: item.item });
      if (out.left) loot.setQty(item.id, out.left);
      else loot.remove(item.id);
      // Scavenger: 25 % more ammunition from loot (not from what players dropped).
      const taken = before - (out.left ?? 0);
      if (
        ITEMS[item.item].category === "ammo" &&
        !item.dropped &&
        perkOn(perksOf(f.kit), "scavenger")
      ) {
        const bonus = Math.round(taken * (PERK_EFFECT.scavengerAmmo - 1));
        if (bonus > 0) pickUp(f.kit, { item: item.item, qty: bonus });
      }
      layDown(loot, world, f, out.drops);
      changed();
      return res(true, undefined, { item: item.item, qty: before - (out.left ?? 0) });
    }
    case "equip": {
      const out = equipFromBag(f.kit, a.index, a.target);
      if (out.ok) changed();
      return res(out.ok, out.reason);
    }
    case "unequip": {
      const out = unequip(f.kit, a.slot);
      if (out.ok) changed();
      return res(out.ok, out.reason);
    }
    case "move": {
      const out = moveEquipped(f.kit, a.slot, a.to);
      if (out.ok) {
        // Swapping the guns cancels a reload in progress.
        if (a.slot.startsWith("gun")) f.hands.reloadUntil = 0;
        layDown(loot, world, f, out.drops);
        changed();
      }
      return res(out.ok, out.reason);
    }
    case "dropBag":
    case "dropEquip": {
      const out =
        a.act === "dropBag" ? dropFromBag(f.kit, a.index, a.qty) : dropEquipped(f.kit, a.slot);
      if (out.ok) {
        // Dropping the gun being reloaded cancels the reload.
        if (a.act === "dropEquip" && a.slot.startsWith("gun")) f.hands.reloadUntil = 0;
        layDown(loot, world, f, out.drops);
        changed();
      }
      return res(out.ok, out.reason);
    }
    case "heal": {
      const why = canHeal(f.kit, a.item);
      if (why) return res(false, why);
      if (f.hands.heal) return res(false, "Already healing");
      f.hands.reloadUntil = 0;
      f.hands.aimSince = 0;
      const fast = perkOn(perksOf(f.kit), "field-medic") ? PERK_EFFECT.heal : 1;
      f.hands.heal = { item: a.item, until: now + ITEMS[a.item].useMs * fast };
      changed();
      return res(true, undefined, { item: a.item });
    }
    case "perk": {
      const t = tabletOf(f.kit);
      if (!t) return res(false, "No tablet");
      const was = t.active.join();
      const why = perkOperation(t, a);
      if (why) return res(false, why);
      if (t.active.join() === was) return res(true);
      changed();
      // The third perk chosen uses the tablet up (owner, 2026-11-14): the three stay with the
      // player, and only a new tablet changes them.
      if (!t.active.every(Boolean)) return res(true);
      f.kit.perks = { active: [...t.active] };
      f.kit.bag = f.kit.bag.filter((b) => b.item !== "tablet");
      return res(true, undefined, { used: true });
    }
    case "throw":
    case "enter":
    case "exit":
    case "door":
    case "zip":
    case "ladder":
    case "rappel":
    case "lift":
    case "board":
    case "seat":
    case "engine":
      return res(false, "Not here"); // handled by the match (grenades in flight, vehicles)
    case "cancel": {
      if (f.hands.heal) {
        f.hands.heal = null;
        changed();
      }
      return res(true);
    }
    case "laser": {
      // Only with a laser fitted to some gun: nothing to switch otherwise.
      if (!f.kit.guns.some((g) => g?.laser)) return res(false, "No laser sight fitted");
      f.kit.laserOff = !f.kit.laserOff;
      changed();
      return res(true);
    }
  }
}
