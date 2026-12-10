import { LAUNCH_REWARD, launchRewardPhase } from "@/lib/fps/launch-reward";
import { SpectatorCard } from "./SpectatorCard";
import { memo, useEffect, useRef, useState } from "react";
import type { BrAct } from "@/lib/fps/br/actions";
import type { BrFeed, BrHud, BrKillWeapon, BrNearby, BrPrompt } from "@/lib/fps/br/br-arena";
import { GunGlyph, KarambitGlyph, WeaponIcon } from "./WeaponIcon";
import { StrikeCrosshair } from "./GameSettings";
import { popHitMarker } from "@/lib/fps/hit-marker";
import type { StrikeSettings } from "@/lib/fps/settings";
import type { EquipSlot } from "@/lib/fps/br/inventory";
import {
  INVENTORY,
  fitsGun,
  ITEMS,
  laserHipScale,
  magSize,
  type ItemDef,
  type ItemId,
  type OpticDef,
  type HealDef,
  type WeaponDef,
  type WeaponId,
} from "@/lib/fps/br/items";
import { BR_RULES, type BrKitView } from "@/lib/fps/br/match";
import { PERKS } from "@/lib/fps/br/perks";
import { CONFIRM_MS, nextConfirm, type KillConfirm } from "@/lib/fps/br/kill-confirm";
import {
  dropAction,
  equipTarget,
  type InvDrag,
  type InvDropTarget,
} from "@/lib/fps/br/inventory-drop";

/**
 * Battle royale HUD and inventory (LOOT-SPEC §12–17): survival status, hotbar, ammunition,
 * pickup prompt, notifications, kill feed, hit markers, the scope view and the I inventory.
 * Every number comes from the server's loadout (`kit`) and the item table (items.ts); nothing
 * here decides what the player owns.
 */
const def = (id: string) => ITEMS[id as ItemId] as ItemDef;
const count = (kit: BrKitView, id: string) =>
  kit.bag.reduce((n, s) => n + (s.item === id ? s.qty : 0), 0);

function Bar({ value, max, tone }: { value: number; max: number; tone: string }) {
  return (
    <span className="br-bar">
      <i
        style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: tone }}
      />
    </span>
  );
}

/** Our own guns as HUD silhouettes: the inventory renders (WeaponIcon.tsx GunGlyph). */
function BrGunGlyph({ item }: { item: string }) {
  return <GunGlyph item={item} className="br-gun-glyph" />;
}

/** The Painkillers' bottle (original): cap, shoulder, label window; by the health bar. */
const PILLS_ICON =
  "M9 2h8v3H9zM8 6h10v1.6c.6.4 1 1 1 1.7V20a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V9.3c0-.7.4-1.3 1-1.7zm1 5v6h8v-6z";

/** A Painkillers dose's length (s), for the countdown bar by the health. */
const PK_DOSE_S = (() => {
  const r = (ITEMS.painkillers as HealDef).regen!;
  return (r.ticks * r.everyMs) / 1000;
})();

/**
 * Something to do on the tablet: a free perk slot (the hotbar's tablet key then shows a dot).
 */
export function tabletReady(t: BrKitView["tablet"]): boolean {
  return !!t && t.active.some((p) => !p);
}

/**
 * HUD gear silhouettes (original, 32×32), PUBG-like (owner, 2026-11-30: "a UX to see how much
 * space the current inventory have and plate armor health … an icon of a backpack, helm,
 * plates"): a backpack with its front pocket, a helmet with its brim, a vest, a plate.
 */
const GEAR_ICON = {
  // A rucksack from the front (owner's reference, 2026-11-30): the grab handle, the shoulder
  // straps behind, the flap with its two buckles, the front pocket and its zip, side pockets.
  backpack:
    "M12.6 6.4V4.6c0-1.5 1.2-2.6 2.6-2.6h1.6c1.4 0 2.6 1.1 2.6 2.6v1.8h-1.7V4.4c0-.5-.4-.8-.8-.8h-1.8c-.4 0-.8.3-.8.8v2zM14 6.5h4a6 6 0 0 1 6 6V27a3 3 0 0 1-3 3H11a3 3 0 0 1-3-3V12.5a6 6 0 0 1 6-6zM7.2 8.2C5.4 8.8 4.4 10.6 4.4 12.6v4.6h2.3v-4.4c0-1.4.3-2.6.9-3.6zM24.8 8.2c1.8.6 2.8 2.4 2.8 4.4v4.6h-2.3v-4.4c0-1.4-.3-2.6-.9-3.6zM7.2 18.4v8.4H5.6A1.6 1.6 0 0 1 4 25.2V20a1.6 1.6 0 0 1 1.6-1.6zM24.8 18.4h1.6A1.6 1.6 0 0 1 28 20v5.2a1.6 1.6 0 0 1-1.6 1.6h-1.6zM9.4 17.6h13.2v1.2H9.4zM12 10.6h1v3.4h-1zM19 10.6h1v3.4h-1zM9.4 17.6v-4.8c0-2.4 1.6-4.2 3.8-4.6l.2 1.1c-1.7.4-2.8 1.8-2.8 3.5v4.8zM22.6 17.6v-4.8c0-2.4-1.6-4.2-3.8-4.6l-.2 1.1c1.7.4 2.8 1.8 2.8 3.5v4.8zM11.1 14h2.8v2.4h-2.8zM18.1 14h2.8v2.4h-2.8zM11.4 20.2h9.2a1.8 1.8 0 0 1 1.8 1.8v4.6a1.8 1.8 0 0 1-1.8 1.8h-9.2a1.8 1.8 0 0 1-1.8-1.8V22a1.8 1.8 0 0 1 1.8-1.8zm0 1.2a.6.6 0 0 0-.6.6v4.6a.6.6 0 0 0 .6.6h9.2a.6.6 0 0 0 .6-.6V22a.6.6 0 0 0-.6-.6zM12.2 22.6h7.6v1h-7.6zM12.6 23.6h1v2.2h-1z",
  // A combat helmet from the side, facing left: the shell, its rail, the ear cut, the flared
  // back rim.
  helmet:
    "M4.5 19.5C4.5 11 9.8 5 17 5c6.5 0 11.3 5.2 11.3 12.2V20l1.2 3.4c.2.6-.2 1.1-.8 1.1H24c-.6 0-1-.3-1.2-.8l-1.3-3.7c-.4-1.5-1.8-2.4-3.3-2.4h-3.6c-1.4 0-2.6.9-3 2.2l-.4 1.1c-.2.5-.6.8-1.1.8H5.2c-.4 0-.7-.3-.7-.7zM7.4 14.4h19.2v1.4H7.4zM9.3 9.6l2.7-1.9.9 1.2-2.7 1.9z",
  // A plate carrier from the front: shoulder straps, the neck, the arm holes, a chest band
  // and three pouches at the waist.
  vest: "M8.5 3h4l.6 2.2a3 3 0 0 0 5.8 0L19.5 3h4C24 7.5 24.8 11.6 27 12v14.5a2.5 2.5 0 0 1-2.5 2.5h-17A2.5 2.5 0 0 1 5 26.5V12C7.2 11.6 8 7.5 8.5 3zM6.8 15.4h18.4v1.4H6.8zM6.8 19.2h18.4v1.2H6.8zM11.9 21.6h1.3v5.6h-1.3zM18.8 21.6h1.3v5.6h-1.3z",
  // A ballistic plate (SAPI cut, as the ground model): cut top corners, a square base.
  plate: "M9.5 3h13L27 7.5V27a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V7.5z",
} as const;
type GearIcon = keyof typeof GEAR_ICON;

/** A padlock (original): the perks a used-up tablet locked in. */
const LOCK_ICON =
  "M10 13V9.5a6 6 0 0 1 12 0V13h1.5A1.5 1.5 0 0 1 25 14.5v12a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 7 26.5v-12A1.5 1.5 0 0 1 8.5 13zm2.5 0h7V9.5a3.5 3.5 0 0 0-7 0zm2.4 6.2a1.6 1.6 0 1 1 2.2 1.5V24h-1.2v-3.3a1.6 1.6 0 0 1-1-1.5z";

/** The shading of the gear icons (white to light grey, top to bottom), one definition. */
function GearShade() {
  return (
    <svg width="0" height="0" aria-hidden style={{ position: "absolute" }}>
      <defs>
        <linearGradient id="br-gear-shade" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="0.55" stopColor="#e4e7ea" />
          <stop offset="1" stopColor="#a9afb5" />
        </linearGradient>
      </defs>
    </svg>
  );
}

/** A gear silhouette, shaded (GearShade); `dim` when nothing is worn there. */
function GearGlyph({ icon, dim = false }: { icon: GearIcon; dim?: boolean }) {
  return (
    <svg
      viewBox="0 0 32 32"
      aria-hidden
      className={`br-gear-glyph is-${icon} ${dim ? "is-dim" : ""}`}
    >
      <path d={GEAR_ICON[icon]} fillRule="evenodd" />
    </svg>
  );
}

/** A thin meter under a gear tile: what is left of a piece, or how full the bag is. */
function Meter({ value, warn = false }: { value: number; warn?: boolean }) {
  return (
    <span className={`br-meter ${warn ? "is-warn" : ""}`} aria-hidden>
      <i style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
    </span>
  );
}

/**
 * What the player wears and carries, as tiles (owner's mockup, 2026-11-30: "upgrade the design
 * to exactly like this … more details"): the backpack with the bag's slots in use out of its
 * capacity and a meter, the helmet and the vest each with a meter of what is left of them, and
 * the three plates, each filled by what is left of it.
 */
export function BrGear({ kit }: { kit: BrKitView }) {
  const lvl = (id: string | null | undefined) =>
    id ? ((def(id) as { level?: number }).level ?? 0) : 0;
  const left = (w: { item: string; durability: number } | null) => {
    if (!w) return null;
    const full = (def(w.item) as { durability?: number }).durability ?? 0;
    return full > 0 ? w.durability / full : 1;
  };
  const used = kit.bag.length;
  const cap = Math.max(1, kit.capacity);
  const helmet = left(kit.helmet);
  const vest = left(kit.vest);
  const pct = (f: number | null) => (f === null ? "" : `, ${Math.round(f * 100)}% left`);
  const bag = `${kit.backpack ? `Backpack level ${lvl(kit.backpack)}` : "No backpack"}: ${used} of ${cap} slots used`;
  return (
    <>
      <span className="br-gtile is-bag" role="img" aria-label={bag} title={bag}>
        <GearGlyph icon="backpack" dim={!kit.backpack} />
        {kit.backpack ? <sup>{lvl(kit.backpack)}</sup> : null}
        <b>
          {used}
          <span>/{cap}</span>
        </b>
        <Meter value={used / cap} warn={used >= cap} />
      </span>
      {(
        [
          ["helmet", kit.helmet, helmet],
          ["vest", kit.vest, vest],
        ] as const
      ).map(([icon, worn, f]) => {
        const label = worn
          ? `${icon === "helmet" ? "Helmet" : "Vest"} level ${lvl(worn.item)}${pct(f)}`
          : `No ${icon}`;
        return (
          <span key={icon} className="br-gtile" role="img" aria-label={label} title={label}>
            <GearGlyph icon={icon} dim={!worn} />
            {worn ? <sup>{lvl(worn.item)}</sup> : null}
            <Meter value={f ?? 0} warn={f !== null && f <= 0.25} />
          </span>
        );
      })}
      <span className="br-gtile is-plates">
        {kit.plates.map((p, i) => {
          const f = left(p);
          const label = p ? `Plate ${i + 1}${pct(f)}` : `Plate ${i + 1}: empty`;
          return (
            <span
              key={i}
              className={`br-plate ${p ? "" : "is-none"} ${f !== null && f <= 0.25 ? "is-warn" : ""}`}
              style={{ "--fill": f ?? 0 } as React.CSSProperties}
              role="img"
              aria-label={label}
              title={label}
            >
              <GearGlyph icon="plate" dim />
              {p && (
                <span className="br-plate-fill">
                  <GearGlyph icon="plate" />
                </span>
              )}
            </span>
          );
        })}
      </span>
    </>
  );
}

/** Each grenade's own picture on its key: the one drawn, else the first carried. */
const NADES = ["grenade-he", "grenade-smoke", "grenade-fire"] as const;

/**
 * The bottom HUD (owner's mockup, 2026-11-30, with our own guns and item pictures: "use our
 * weapon and icons to match our game"): the health bottom left; in the bottom centre a row of
 * gear tiles (backpack, helmet, vest, plates) and the ammunition, and under it the hotbar, one
 * tile a key: the three gun slots (each gun's picture, its magazine and reserve), the Karambit,
 * the grenades, the medkits, bandages and Painkillers with their counts, the Tactical Tablet.
 * The drawn one is lit. No names (owner: "remove unnecessary texts … clean ux"). (No
 * weapon-switch card: owner, 2026-11-16, "remove the overlay window with the weapon player
 * switch to, no need looks old ux".)
 */
export function BrStatus({ hud, tabletKey = "T" }: { hud: BrHud; tabletKey?: string }) {
  const kit = hud.kit;
  const car = hud.vehicle;
  if (!kit || !hud.onFoot) return null;
  const hp = Math.ceil(kit.hp);
  const hpTone = kit.hp > 60 ? "#eef1f3" : kit.hp > 30 ? "#f0c24b" : "#ff5a4e";
  const gun = kit.active >= 0 ? kit.guns[kit.active] : null;
  const mag = hud.mag ?? gun?.mag ?? 0;
  const low = !!gun && mag <= Math.max(1, Math.floor(magSize(gun) * 0.25));
  const nade =
    (hud.nade ? `grenade-${hud.nade}` : NADES.find((id) => count(kit, id) > 0)) ?? "grenade-he";
  /** Keys 4–8: key, picture (an item's, or a drawn one), count, drawn. */
  const keys: Array<{
    key: string;
    label: string;
    img?: string;
    n: number | null;
    on: boolean;
  }> = [
    // The Karambit: always carried, drawn whenever no gun (or grenade) is.
    { key: "4", label: "Karambit", n: null, on: kit.active === -1 && !hud.nade },
    {
      key: "5",
      label: NADES.map((id) => `${def(id).name} ${count(kit, id)}`).join(", "),
      img: nade,
      n: count(kit, nade),
      on: !!hud.nade,
    },
    {
      key: "6",
      label: "Medkit",
      img: "medkit",
      n: count(kit, "medkit"),
      on: kit.heal?.item === "medkit",
    },
    {
      key: "7",
      label: "Bandage",
      img: "bandage",
      n: count(kit, "bandage"),
      on: kit.heal?.item === "bandage",
    },
    {
      key: "8",
      label: "Painkillers",
      img: "painkillers",
      n: count(kit, "painkillers"),
      on: kit.heal?.item === "painkillers",
    },
  ];
  return (
    <>
      <footer className={`duel-hud-bottom br-bottom ${car ? "in-car" : ""}`}>
        <div
          className={`duel-health ${kit.hp <= 30 ? "br-low" : ""} ${hud.regen ? "br-regen-on" : ""} ${hud.regen?.pulse ? "br-regen-pulse" : ""}`}
          aria-label="Health"
        >
          <strong style={{ color: kit.hp <= 30 ? hpTone : undefined }}>
            {hp}
            <span>/{INVENTORY.maxHealth}</span>
          </strong>
          <div>
            <i
              style={{
                width: `${Math.max(0, Math.min(100, kit.hp))}%`,
                background: kit.hp > 30 ? undefined : hpTone,
              }}
            />
          </div>
          {/* Painkillers working (owner's spec: an icon near the health bar and a 30-second
              countdown, shown at full health too, gone when the dose ends). */}
          {hud.regen && (
            <span
              className="br-regen"
              role="status"
              aria-label={`Painkillers working, ${Math.ceil(hud.regen.left)} seconds left`}
            >
              <svg viewBox="0 0 26 24" aria-hidden>
                <path d={PILLS_ICON} fillRule="evenodd" />
              </svg>
              <b>{Math.ceil(hud.regen.left)}s</b>
              <i style={{ width: `${(hud.regen.left / PK_DOSE_S) * 100}%` }} />
            </span>
          )}
        </div>
        <div className="br-loadout">
          <GearShade />
          <div className="br-gearbar" role="group" aria-label="Backpack and armour">
            <BrGear kit={kit} />
            {/* No ammunition tile (owner, 2026-12-01: "remove the amo window … since we already
                show current ammo at window 1 and 2, so duplicated and cleaner ux"): the drawn
                gun's tile carries its magazine, low in red, and the reload. */}
          </div>
          <div className="br-slots" aria-label="Hotbar">
            {kit.guns.map((g, i) => {
              const w = g ? (def(g.item) as WeaponDef) : null;
              const on = !!g && kit.active === i;
              const rounds = on ? mag : (g?.mag ?? 0);
              return (
                <span
                  key={i}
                  className={`br-slot-hud is-gun ${i === 2 ? "is-pistol" : ""} ${on ? "is-drawn" : ""} ${on && low ? "br-low" : ""} ${g ? "" : "is-empty"}`}
                  aria-label={`${i + 1}: ${w ? `${w.name}, ${rounds} in the magazine, ${count(kit, w.ammo)} more` : i === 2 ? "no pistol" : "empty"}`}
                  title={`${i + 1}: ${w ? w.name : i === 2 ? "Pistol slot" : "Empty"}`}
                >
                  <kbd>{i + 1}</kbd>
                  {g ? <img src={`/fps/br/icons/${g.item}.webp`} alt="" draggable={false} /> : null}
                  {g && w ? (
                    <b>
                      {rounds}
                      <span>/{count(kit, w.ammo)}</span>
                    </b>
                  ) : null}
                  {on && hud.reload ? <em>RELOADING</em> : null}
                </span>
              );
            })}
            {keys.map((k) => (
              <span
                key={k.key}
                className={`br-slot-hud ${k.on ? "is-drawn" : ""} ${k.n === 0 ? "is-empty" : ""}`}
                aria-label={`${k.key}: ${k.label}${k.n === null || k.key === "5" ? "" : `, ${k.n}`}`}
                title={`${k.key}: ${k.label}`}
              >
                <kbd>{k.key}</kbd>
                {k.img ? (
                  <img src={`/fps/br/icons/${k.img}.webp`} alt="" draggable={false} />
                ) : (
                  <KarambitGlyph className="br-karambit" />
                )}
                {k.n ? <b>{k.n}</b> : null}
              </span>
            ))}
            {/* The Tactical Tablet while carried (owner, 2026-11-11: picked it up and could not
                tell how to open it): its key, and a dot when a perk can be bought or slotted. */}
            {kit.tablet && (
              <span
                className={`br-slot-hud br-tablet-key ${tabletReady(kit.tablet) ? "is-ready" : ""}`}
                aria-label={`${tabletKey}: Tactical Tablet, perks`}
                title={`Press ${tabletKey} to open the Tactical Tablet and choose your perks`}
              >
                <kbd>{tabletKey}</kbd>
                <img src="/fps/br/icons/tablet.webp" alt="" draggable={false} />
                <b>{kit.tablet.active.filter(Boolean).length}/3</b>
              </span>
            )}
            {/* The perks a used-up tablet locked in (owner, 2026-11-14): no key, nothing to open
                until a new tablet is found. */}
            {!kit.tablet && kit.perks && (
              <span
                className="br-slot-hud br-tablet-key is-locked"
                aria-label={`Perks locked in: ${kit.perks.active.map((id) => (id ? PERKS[id].name : "")).join(", ")}`}
                title={`Perks locked in: ${kit.perks.active.map((id) => (id ? PERKS[id].name : "")).join(", ")}. Find a new Tactical Tablet to change them.`}
              >
                <svg viewBox="0 0 32 32" aria-hidden>
                  <path d={LOCK_ICON} fillRule="evenodd" />
                </svg>
                <b>{kit.perks.active.filter(Boolean).length}/3</b>
              </span>
            )}
          </div>
        </div>
      </footer>
      {car && <BrSpeedometer car={car} />}
    </>
  );
}

export function BrCentre({
  hud,
  hit,
  crosshair,
}: {
  hud: BrHud;
  hit: { at: number; head: boolean; kill: boolean } | null;
  /** The player's crosshair (Settings → Crosshair: style and colour), as in 1v1 and 5v5. */
  crosshair: StrikeSettings;
}) {
  // The hit marker stays mounted and pops on each hit (hit-marker.ts), a kill a size up.
  const marker = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (hit) popHitMarker(marker.current, hit.kill ? 1.25 : 1);
  }, [hit]);
  const action = hud.heal;
  const aimed = hud.aim > 0.6;
  // What E does, unless the name already says it ("Open door", "Close door").
  const act = hud.prompt ? promptAction(hud.prompt) : "";
  const actShown =
    act && hud.prompt && !hud.prompt.name.toLowerCase().startsWith(act.toLowerCase()) ? act : "";
  return (
    <>
      {!hud.scope && hud.onFoot && !hud.vehicle && !aimed && (
        // (A switched-on Laser Sight narrows the hip-fire cone: the crosshair closes a little.)
        <div className={hud.laser ? "br-laser-on" : "br-laser-off"}>
          <StrikeCrosshair settings={crosshair} />
        </div>
      )}
      <div
        ref={marker}
        className={`br-hitmark ${hit?.head ? "head" : ""} ${hit?.kill ? "kill" : ""}`}
        aria-hidden
      >
        <i />
        <i />
        <i />
        <i />
      </div>
      {action && (
        <div className={`br-progress ${action.icon ? "with-icon" : ""}`} role="status">
          {action.icon && <ItemIcon id={action.icon} />}
          <span>{action.item}</span>
          <Bar value={action.progress} max={1} tone="#9fd27e" />
          <small>
            {action.left.toFixed(1)} s{action.cancel ? <em> · {action.cancel} to cancel</em> : null}
          </small>
        </div>
      )}
      {/* Driving: the vehicle panel already says "E exit"; the view stays clear. */}
      {hud.prompt && !action && hud.prompt.kind !== "exit" && (
        <div className="br-prompt" role="status">
          <kbd className="br-prompt-key">E</kbd>
          <div className="br-prompt-body">
            <span className="br-prompt-name">{hud.prompt.name}</span>
            {/* Only the action: no distances, counts or times (owner, 2026-11-17: "dont
                display '30 rounds' / down the face 130 m. clean and lean"). */}
            {actShown && <span className="br-prompt-act">{actShown}</span>}
          </div>
        </div>
      )}
      {hud.scope && <BrScope zoom={hud.scope.zoom} reticle={hud.scope.reticle} />}
      {hud.lift && (
        <div className="br-lift" role="status">
          <span className="br-lift-arrow">{hud.lift.up ? "▲" : "▼"}</span>
          <b>{hud.lift.at}</b>
          <small>
            → {hud.lift.to === "L" ? "Lobby" : hud.lift.to === "R" ? "Roof" : hud.lift.to}
          </small>
        </div>
      )}
    </>
  );
}

/** What E does, for the prompt's small caps line. */
function promptAction(p: BrPrompt) {
  switch (p.kind) {
    case "enter":
      return /bike/i.test(p.name) ? "Ride" : "Enter";
    case "board":
      return p.detail.startsWith("Fly") ? "Fly" : p.detail.startsWith("Ride") ? "Board" : "Full";
    case "lift":
      return p.id >= 0 ? "Ride" : "Call lift";
    case "zip":
      return "Use zip-line";
    case "door":
      return p.name.startsWith("Close") ? "Close" : "Open";
    case "crate":
      return "Open";
    case "rappel":
      return "Rappel down";
    case "ladder":
      return p.detail.startsWith("Down")
        ? "Climb down"
        : p.name === "Climbing Rope"
          ? "Climb rope"
          : "Climb ladder";
    default:
      return "Pick up";
  }
}

/** Full-screen scope: dark surround, the lens, a hairline reticle (posts, mil-dots). */
function BrScope({ zoom, reticle }: { zoom: number; reticle: OpticDef["reticle"] | "awp" }) {
  return (
    <div className={`br-scope ${reticle}`} aria-hidden>
      <div className="br-scope-lens">
        <i className="h" />
        <i className="v" />
        {reticle === "mil-dot" &&
          [-4, -3, -2, -1, 1, 2, 3, 4].flatMap((k) => [
            <s key={`x${k}`} style={{ "--k": k } as React.CSSProperties} />,
            <s key={`y${k}`} className="y" style={{ "--k": k } as React.CSSProperties} />,
          ])}
        {/* The 15× (airdrop): mil-dots across, a drop ladder below, a lit centre dot. */}
        {reticle === "precision" && (
          <>
            {[-4, -3, -2, -1, 1, 2, 3, 4].map((k) => (
              <s key={`x${k}`} style={{ "--k": k } as React.CSSProperties} />
            ))}
            {[1, 2, 3, 4, 5, 6].map((k) => (
              <b key={`d${k}`} style={{ "--k": k } as React.CSSProperties} />
            ))}
            <em />
          </>
        )}
      </div>
      {/* (A variable scope eases between its settings: the setting it is going to.) */}
      <small>{Math.round(zoom)}×</small>
    </div>
  );
}

type Toast = { id: number; text: string; tone: "ok" | "warn"; at: number };
type Kill = {
  id: number;
  mine: boolean;
  at: number;
  killer: string | null;
  victim: string;
  weapon: BrKillWeapon;
  self: boolean;
};
/** Notifications (pickups, refusals) and the kill feed. (Damage: damage-feedback.ts.) */
export function useBrFeed() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [kills, setKills] = useState<Kill[]>([]);
  const [hit, setHit] = useState<{ at: number; head: boolean; kill: boolean } | null>(null);
  const [out, setOut] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<KillConfirm | null>(null);
  const confirmed = useRef(new Set<number>());
  const id = useRef(0);
  useEffect(() => {
    const t = setInterval(() => {
      const now = performance.now();
      setConfirm((c) => (c && now - c.at > CONFIRM_MS ? null : c));
      setToasts((ts) =>
        ts.some((x) => now - x.at > 2600) ? ts.filter((x) => now - x.at <= 2600) : ts,
      );
      setKills((ks) =>
        ks.some((x) => now - x.at > 7000) ? ks.filter((x) => now - x.at <= 7000) : ks,
      );
    }, 250);
    return () => clearInterval(t);
  }, []);
  const onFeed = (e: BrFeed) => {
    const now = performance.now();
    if (e.kind === "toast")
      setToasts((ts) => [
        ...ts.slice(-3),
        { id: id.current++, text: e.text, tone: e.tone, at: now },
      ]);
    else if (e.kind === "kill")
      setKills((ks) => [
        ...ks.slice(-4),
        {
          id: id.current++,
          mine: e.mine,
          at: now,
          killer: e.killer,
          victim: e.victim,
          weapon: e.weapon,
          self: e.self,
        },
      ]);
    else if (e.kind === "confirm")
      setConfirm((c) => nextConfirm(c, confirmed.current, e, now) ?? c);
    else if (e.kind === "hit") setHit({ at: now, head: e.head, kill: e.kill });
    else if (e.kind === "eliminated") setOut(e.by);
  };
  return { toasts, kills, hit, out, confirm, onFeed };
}

export function BrFeedView({ feed }: { feed: ReturnType<typeof useBrFeed> }) {
  const now = performance.now();
  return (
    <>
      <div className="br-toasts" aria-live="polite">
        {feed.toasts.map((t) => (
          <div key={t.id} className={`br-toast ${t.tone}`}>
            {t.text}
          </div>
        ))}
      </div>
      <div className="br-killfeed" aria-live="polite">
        {feed.kills.map((k) => (
          <div
            key={k.id}
            className={`${k.mine ? "mine" : ""} ${now - k.at > 6000 ? "fading" : ""}`}
          >
            {k.killer && !k.self && <span className="who">{k.killer}</span>}
            <KillIcon weapon={k.weapon} />
            <span className="whom">{k.victim}</span>
            {k.self && <em>self</em>}
          </div>
        ))}
      </div>
      <BrKillConfirm confirm={feed.confirm} />
    </>
  );
}

/**
 * The KILLED confirmation (owner, 2026-11-27: "a prominent blood-red KILLED confirmation ... the
 * eliminated player's name and the distance of the kill in meters ... a clean, short animation
 * that feels rewarding without obstructing gameplay"): below the crosshair, out of the line of
 * fire. A blood-red KILLED, the name, the weapon and the distance from the server's elimination
 * event, and the streak when kills come close together. One element; its entrance and exit are
 * one CSS animation (opacity and transform), restarted by the victim's seat as its key.
 */
export const BrKillConfirm = memo(function BrKillConfirm({
  confirm,
}: {
  confirm: KillConfirm | null;
}) {
  if (!confirm) return null;
  return (
    <div className="br-kc" key={confirm.seat} role="status" aria-live="assertive">
      <div className="br-kc-head">
        <i className="br-kc-mark" aria-hidden />
        <b>KILLED</b>
        {confirm.streak > 1 && <span className="br-kc-streak">×{confirm.streak}</span>}
      </div>
      <div className="br-kc-line">
        <span className="br-kc-name">{confirm.victim}</span>
        <span className="br-kc-meta">
          <KillIcon weapon={confirm.weapon} />
          {confirm.m !== null && (
            <span className="br-kc-dist">
              <b>{confirm.m}</b> m
            </span>
          )}
        </span>
      </div>
    </div>
  );
});

/** The kill feed's weapon: the arena's silhouettes, plus the gas and vehicles. */
function KillIcon({ weapon }: { weapon: BrKillWeapon }) {
  if (weapon === "gas")
    return (
      <svg className="br-kill-icon gas" viewBox="0 0 24 24" role="img" aria-label="Gas">
        <title>Gas</title>
        <path d="M4 15a4 4 0 0 1 3-6 6 6 0 0 1 11 1 3.5 3.5 0 0 1 1 7H7a3 3 0 0 1-3-2zM6 20h12" />
      </svg>
    );
  if (weapon === "fall")
    return (
      <svg className="br-kill-icon" viewBox="0 0 24 24" role="img" aria-label="Fall">
        <title>Fall</title>
        <path d="M4 4h8v6M12 10v10M8 16l4 4 4-4M4 20h3" />
      </svg>
    );
  if (weapon === "vehicle")
    return (
      <svg className="br-kill-icon" viewBox="0 0 24 24" role="img" aria-label="Vehicle">
        <title>Vehicle</title>
        <path d="M3 14l2-5h12l3 5v4H3zM6 18a2 2 0 1 0 4 0M14 18a2 2 0 1 0 4 0" />
      </svg>
    );
  if (
    weapon === "ak" ||
    weapon === "m4" ||
    weapon === "awp" ||
    weapon === "hunting" ||
    weapon === "mp5" ||
    weapon === "deagle" ||
    weapon === "spas12"
  )
    return <BrGunGlyph item={weapon === "ak" ? "ak47" : weapon} />;
  return <WeaponIcon weapon={weapon} />;
}

/** The counters' glyphs: a kill, a player standing. */
function CounterIcon({ kind }: { kind: "kill" | "alive" }) {
  const d = {
    kill: "M12 2a8 8 0 0 0-8 8c0 2.6 1.2 4.9 3 6.3V20a1 1 0 0 0 1 1h1.5v-2h1v2h3v-2h1v2H16a1 1 0 0 0 1-1v-3.7a8 8 0 0 0 3-6.3 8 8 0 0 0-8-8Zm-3.5 7.2a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6Zm7 0a1.8 1.8 0 1 1 0 3.6 1.8 1.8 0 0 1 0-3.6ZM12 13l1.3 2.4h-2.6L12 13Z",
    alive:
      "M12 2.5a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7ZM5 20.5v-2.2c0-2.8 3.1-5.3 7-5.3s7 2.5 7 5.3v2.2a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1Z",
  }[kind];
  return (
    <svg className="br-ctr-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

/**
 * Top right, over the minimap (owner, 2026-11-27: "redesign the players-alive counter and the
 * number of players remaining inside the transport airplane ... add the player's current kill
 * count beside the players-alive counter"): figures and labels on the world, no panel behind
 * them, the text's own shadow for any background. Your kills (the server's count in your kit)
 * and the players alive; the aircraft's count is gone (owner, 2026-11-30: "remove how many
 * people are aboard the plane just keep kills and alive"). Memoised on the two numbers: a view
 * that changes neither does not render it.
 */
export const BrCounters = memo(function BrCounters({
  alive,
  kills,
  watching,
}: {
  alive: number | null;
  kills: number;
  /**
   * Spectating: the watched player's name; `kills` are then theirs (owner, 2026-11-30: "fix
   * spectating to see how many kills that player have").
   */
  watching?: string | null;
}) {
  return (
    <div className="br-counters" role="status" aria-live="off">
      <div
        className={`br-ctr kills ${watching ? "is-watch" : ""}`}
        aria-label={watching ? `${watching}: ${kills} killed` : `${kills} killed`}
        title={watching ? `${watching}'s kills` : undefined}
      >
        <CounterIcon kind="kill" />
        <b key={kills} className={kills > 0 ? "bump" : ""}>
          {kills}
        </b>
        <span>Killed</span>
      </div>
      <div className="br-ctr alive" aria-label={`${alive ?? "unknown"} alive`}>
        <CounterIcon kind="alive" />
        <b>{alive ?? "—"}</b>
        <span>Alive</span>
      </div>
    </div>
  );
});

/**
 * The phase's line at the top (waiting, take-off, the doors, the jump, the end of the match):
 * the words over the world, no box (owner, 2026-11-27: "remove unnecessarily large dark
 * background windows").
 */
export function BrPhaseBanner({ hud }: { hud: BrHud }) {
  const n = Math.ceil(hud.countdown ?? 0);
  const [label, figure, unit] =
    hud.phase === "waiting"
      ? ["Waiting for players", null, null]
      : hud.phase === "starting"
        ? ["Take-off in", n, "s"]
        : hud.phase === "plane" && hud.myPhase === "plane"
          ? hud.jumpOpen
            ? ["Jump now", n, "s left"]
            : ["Doors open in", n, "s"]
          : hud.phase === "ending" || hud.phase === "completed"
            ? ["Match over", null, null]
            : [hud.alive !== null ? `${hud.alive} alive` : "Battle royale", null, null];
  const urgent = hud.phase === "plane" && hud.jumpOpen && n <= 5;
  return (
    <div className={`br-phase ${hud.jumpOpen && hud.phase === "plane" ? "jump" : ""}`}>
      <span>{label}</span>
      {figure !== null && (
        <b className={urgent ? "urgent" : ""}>
          {figure}
          <small>{unit}</small>
        </b>
      )}
    </div>
  );
}

const BEARINGS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;
/**
 * Top centre: the compass strip (where you look, the waypoint's bearing and distance) and the
 * match status: "ZONE 3 | 0:42" with the zone's state (the players alive are in BrCounters),
 * and short notices when the next zone is marked, the gas advances, the final circle starts (owner's spec §6, §8).
 */
export function BrTopStatus({ hud }: { hud: BrHud }) {
  const z = hud.zone;
  const final = !!z && z.phase >= z.of;
  const state = !z
    ? null
    : z.outside
      ? { cls: "out", text: "OUTSIDE THE SAFE ZONE" }
      : z.shrinking
        ? { cls: "adv", text: `GAS ADVANCING${z.left !== null ? ` — ${Math.ceil(z.left)}s` : ""}` }
        : final
          ? { cls: "final", text: "FINAL CIRCLE" }
          : { cls: "wait", text: "SAFE ZONE MARKED" };
  // A notice for a few seconds whenever the zone's state or phase changes.
  const key = z ? `${z.phase}:${z.shrinking ? 1 : 0}` : "";
  const [notice, setNotice] = useState<string | null>(null);
  const lastKey = useRef(key);
  useEffect(() => {
    if (!z || key === lastKey.current) return;
    lastKey.current = key;
    setNotice(
      z.shrinking
        ? `GAS ADVANCING — ${Math.ceil(z.left ?? 0)}s`
        : final
          ? "FINAL CIRCLE"
          : "SAFE ZONE MARKED",
    );
    const t = setTimeout(() => setNotice(null), 3200);
    return () => clearTimeout(t);
  }, [key, z, final]);
  const deg = (hud.heading * 180) / Math.PI;
  return (
    <div className="br-top">
      <div className="br-compass" aria-label={`Heading ${Math.round(deg)}°`}>
        <div className="br-compass-strip" style={{ transform: `translateX(${-deg * 2}px)` }}>
          {Array.from({ length: 3 * 24 }, (_, i) => {
            const d = (i - 24) * 15;
            const n = ((d % 360) + 360) % 360;
            return (
              <span key={i} style={{ left: `${d * 2}px` }} className={n % 45 === 0 ? "major" : ""}>
                {n % 45 === 0 ? BEARINGS[n / 45] : ""}
              </span>
            );
          })}
        </div>
        <i className="br-compass-tick" />
        {hud.waypoint && Math.abs(hud.waypoint.angle) < 1.5 && (
          <b
            className="br-compass-wp"
            style={{ transform: `translateX(${((hud.waypoint.angle * 180) / Math.PI) * 2}px)` }}
          >
            {Math.round(hud.waypoint.dist)} m
          </b>
        )}
      </div>
      {z && (
        <div className={`br-matchbar ${state?.cls ?? ""}`}>
          {/* Players alive: top right with your kills (BrCounters). */}
          <span>{final ? "FINAL" : `ZONE ${z.phase}`}</span>
          <i />
          <span className="mono">{z.left !== null ? clock(z.left) : "—"}</span>
        </div>
      )}
      {state && <div className={`br-zonestate ${state.cls}`}>{state.text}</div>}
      {notice && (
        <div className="br-notice" key={notice}>
          {notice}
        </div>
      )}
    </div>
  );
}

/**
 * The supply drop alert (owner, 2026-11-13: "when air drops is about to happen add a clean
 * alert to the players screen"; 2026-11-16: "upgrade the airdrop design to more clean/mordern"):
 * one card under the match status while a crate is coming, falling and for a moment after it
 * lands. An icon tile, the stage, where (map grid) and how far, the countdown on the right and a
 * thin bar along the bottom filling through the stage.
 */
export function BrAirdropAlert({ hud }: { hud: BrHud }) {
  const a = hud.airdrop;
  if (!a) return null;
  const title = a.stage === "incoming" ? "Incoming" : a.stage === "falling" ? "Falling" : "Landed";
  return (
    <div
      className={`br-airdrop is-${a.stage}`}
      role="status"
      aria-label={`Supply drop ${title.toLowerCase()}, ${a.grid}, ${Math.round(a.dist)} metres`}
    >
      <span className="br-airdrop-icon" aria-hidden>
        <svg viewBox="0 0 24 24">
          <path d="M12 2C6.5 2 2.5 5.6 2 10h20c-.5-4.4-4.5-8-10-8zM3 10l7 8M21 10l-7 8M12 10v8" />
          <rect x="8.5" y="17" width="7" height="5" rx="0.8" />
        </svg>
      </span>
      <div className="br-airdrop-body">
        <small>Supply drop</small>
        <b>{title}</b>
        <span>
          <i>{a.grid}</i>
          {Math.round(a.dist / 10) * 10} m
        </span>
      </div>
      {a.stage !== "landed" && (
        <strong className="br-airdrop-time">
          {a.seconds}
          <small>s</small>
        </strong>
      )}
      <em className="br-airdrop-bar" style={{ transform: `scaleX(${a.progress})` }} aria-hidden />
    </div>
  );
}

/** The atmosphere outside the zone: a tinted vignette that pulses with the gas damage. */
/**
 * Under the canopy (owner's parachute reference): altitude on the left, airspeed on the right,
 * each a tall scale with a marker and its reading.
 */
export function BrCanopyGauges({ hud }: { hud: BrHud }) {
  if (!hud.canopy) return null;
  const { agl, kmh } = hud.canopy;
  const scale = (value: number, max: number) =>
    `${Math.min(100, Math.max(0, (value / max) * 100))}%`;
  return (
    <div className="br-canopy-gauges" aria-label="Parachute gauges">
      <div className="br-gauge left">
        <div className="br-gauge-scale">
          <i style={{ bottom: scale(agl, 800) }} />
        </div>
        <b>
          {agl}
          <small>meters</small>
        </b>
        <span>Altitude</span>
      </div>
      <div className="br-gauge right">
        <div className="br-gauge-scale">
          <i style={{ bottom: scale(kmh, 100) }} />
        </div>
        <b>
          {kmh}
          <small>km/h</small>
        </b>
        <span>Speed</span>
      </div>
    </div>
  );
}

export function BrGasFx({ hud }: { hud: BrHud }) {
  if (!hud.zone?.outside) return null;
  return (
    <>
      <div className="br-gasfx" aria-hidden />
      <div className="br-gas" role="alert">
        Outside the zone · −{hud.zone.hurt ?? hud.zone.dps} HP/s
      </div>
    </>
  );
}

// ------------------------------------------------------------------ pre-match lobby

const LOBBY_TIPS = [
  "Warm-up: shoot anything, nobody is hurt. Everyone starts fresh on the plane.",
  "Jump with Space when the doors open, glide with WASD; the canopy opens itself at 300 m.",
  "Plates go straight into the three plate slots; spares ride in the bag (B).",
  "Every airdrop carries a Tactical Tablet: pick three perks. The third locks them in and uses it up.",
  "Stay ahead of the gas: the next circle shows on the map (M) as a dashed ring.",
  "A pistol has its own slot (3): the Desert Eagle takes a red dot and needs a trigger pull per shot.",
  "Bullets drop over distance: at 200 m and beyond, aim a little above the target.",
];

/**
 * The warm-up bar before take-off (owner, 2026-11-18): solo matches start a two-minute
 * countdown when the first real player joins; players warm up on the airfield, and bots take
 * every seat left, so a match can be one player and 99 bots.
 */
export function BrLobbyCard({ hud, connection }: { hud: BrHud; connection?: string }) {
  if (hud.phase !== "waiting" && hud.phase !== "starting") return null;
  // Not in the match yet (the room's server is starting, or the socket is being retried): say
  // so, not "Waiting for players" (owner, 2026-11-23: players stuck on it after a deploy).
  const joining = hud.phase === "waiting" && connection !== undefined && connection !== "Connected";
  const humans = Math.max(1, hud.humans ?? 1);
  const left = Math.ceil(hud.countdown ?? 0);
  const total = BR_RULES.countdownMs / 1000;
  const tip = LOBBY_TIPS[Math.floor((total - left) / 12) % LOBBY_TIPS.length]!;
  const waiting = hud.phase === "waiting";
  const clock = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
  // Owner, 2026-11-09: "not modern, less windows, clean": no card, just type on the scene.
  return (
    <section className="br-lobby" aria-live="polite">
      <small>
        {joining ? "Starting the match server" : waiting ? "Waiting for players" : "Take-off in"}
      </small>
      <b className={waiting ? "waiting" : ""}>{waiting ? "· · ·" : clock}</b>
      <i aria-hidden="true">
        <i style={{ transform: `scaleX(${waiting ? 0 : Math.min(1, 1 - left / total)})` }} />
      </i>
      <span>
        Solo · <b>{humans}</b> {humans === 1 ? "player" : "players"} · <b>{100 - humans}</b> bots
      </span>
      {joining ? (
        <p>Right after an update the server needs up to a minute to start. You join on its own.</p>
      ) : (
        <p key={tip}>{tip}</p>
      )}
    </section>
  );
}

// ------------------------------------------------------------------ inventory (B / I)

type Selection = { kind: "bag"; index: number } | { kind: "equip"; slot: EquipSlot } | null;

/** The guns an attachment fits, by name ("AK-47, M4, AWP, MP5, Desert Eagle"). */
const GUN_IDS = (Object.keys(ITEMS) as ItemId[]).filter((k) => ITEMS[k].category === "weapon");
const fitsList = (id: string) =>
  GUN_IDS.filter((g) => fitsGun(g as WeaponId, id as ItemId))
    .map((g) => ITEMS[g].name)
    .join(", ");

function stats(
  id: string,
  extra: { durability?: number; mag?: number; qty?: number; extMag?: ItemId | null },
) {
  const d = def(id);
  // No rarity (owner, 2026-11-29: "Remove the "rare and blue color" when looting items …
  // only name of the item no colors or rare/etc").
  const rows: Array<[string, string]> = [];
  switch (d.category) {
    case "weapon": {
      const w = d as WeaponDef;
      rows.push(
        ["Ammunition", def(w.ammo).name],
        [
          "Magazine",
          `${extra.mag ?? 0} / ${magSize({ item: id as WeaponId, extMag: extra.extMag ?? null })}`,
        ],
        // A shotgun: per pellet, and loaded a shell at a time.
        [
          "Damage (chest)",
          w.pellets ? `${w.pellets.count} × ${w.damage.chest}` : `${w.damage.chest}`,
        ],
        w.shells
          ? ["Reload", `${(w.shells.insertMs / 1000).toFixed(2)} s a shell`]
          : ["Reload", `${(w.reloadMs / 1000).toFixed(1)} s`],
      );
      break;
    }
    case "helmet":
    case "vest":
    case "plate":
      rows.push(
        ["Protection", `${Math.round(d.reduction * 100)} %`],
        ["Durability", `${Math.round(extra.durability ?? d.durability)} / ${d.durability}`],
      );
      break;
    case "heal":
      rows.push(
        d.regen
          ? [
              "Restores",
              `${d.regen.perTick} HP a second for ${(d.regen.ticks * d.regen.everyMs) / 1000} s (up to ${d.regen.perTick * d.regen.ticks})`,
            ]
          : ["Heals", `${d.heal} (up to ${d.upTo})`],
        ["Use time", `${d.useMs / 1000} s`],
        ["Quantity", `${extra.qty ?? 1}`],
      );
      if (d.regen) rows.push(["Stacks", "No: one dose at a time"]);
      break;
    case "ammo":
    case "grenade":
      rows.push(["Quantity", `${extra.qty ?? 1}`]);
      break;
    case "backpack":
      rows.push(["Capacity", `${d.slots} slots`]);
      break;
    case "optic":
      rows.push(
        ["Zoom", d.zoomSteps ? `${d.zoomSteps[0]}–${d.zoom}× (mouse wheel)` : `${d.zoom}×`],
        ["Fits", fitsList(id)],
      );
      break;
    case "muzzle":
      rows.push(
        ["Shot heard at", `${Math.round(d.hearScale * 100)} % range`],
        ["Recoil", `${Math.round(d.recoilScale * 100)} %`],
        ["Fits", fitsList(id)],
      );
      break;
    case "magazine":
      // Per gun: AK-47 +10, M4 +10, AWP +5, MP5 +10, Desert Eagle +5.
      for (const g of GUN_IDS) {
        const w = def(g) as WeaponDef;
        rows.push([w.name, `${w.magazine} → ${w.magazine + w.extMag} rounds`]);
      }
      break;
    case "laser":
      // Per gun, the hip-fire cone with it on (items.ts laserHipScale); L switches it.
      for (const g of GUN_IDS) {
        const w = def(g) as WeaponDef;
        const k = laserHipScale({ item: g as WeaponId, laser: id as ItemId }, false);
        rows.push([
          `${w.name} hip fire`,
          `${w.hipSpreadDeg}° → ${+(w.hipSpreadDeg * k).toFixed(2)}°`,
        ]);
      }
      rows.push(["Aimed fire", "Unchanged"], ["Switch", "L (on by default)"]);
      break;
  }
  return rows;
}

function equipped(
  kit: BrKitView,
  slot: EquipSlot,
): { item: string; durability?: number; mag?: number } | null {
  switch (slot) {
    case "gun0":
    case "gun1":
    case "gun2":
      return kit.guns[+slot.slice(3) as 0 | 1 | 2] ?? null;
    case "helmet":
      return kit.helmet;
    case "vest":
      return kit.vest;
    case "plate0":
    case "plate1":
    case "plate2":
      return kit.plates[+slot.slice(5)] ?? null;
    case "backpack":
      return kit.backpack ? { item: kit.backpack } : null;
    default: {
      const g = kit.guns[+slot.slice(-1) as 0 | 1 | 2];
      const id = g
        ? slot.startsWith("optic")
          ? g.optic
          : slot.startsWith("mag")
            ? (g.extMag ?? null)
            : slot.startsWith("laser")
              ? (g.laser ?? null)
              : g.muzzle
        : null;
      return id ? { item: id } : null;
    }
  }
}

const SLOT_LABEL: Record<EquipSlot, string> = {
  gun0: "Primary",
  gun1: "Secondary",
  gun2: "Pistol",
  helmet: "Helmet",
  vest: "Kevlar",
  plate0: "Plate 1",
  plate1: "Plate 2",
  plate2: "Plate 3",
  backpack: "Backpack",
  optic0: "Optic",
  optic1: "Optic",
  optic2: "Optic",
  muzzle0: "Muzzle",
  muzzle1: "Muzzle",
  muzzle2: "Muzzle",
  mag0: "Magazine",
  mag1: "Magazine",
  mag2: "Magazine",
  laser0: "Laser",
  laser1: "Laser",
  laser2: "Laser",
};

const CATEGORIES: Array<[string, string, (c: string) => boolean]> = [
  ["all", "All", () => true],
  ["ammo", "Ammo", (c) => c === "ammo"],
  ["med", "Medical", (c) => c === "heal"],
  ["nade", "Grenades", (c) => c === "grenade"],
  ["armour", "Armour", (c) => c === "helmet" || c === "vest" || c === "plate"],
  [
    "att",
    "Attachments",
    (c) => c === "optic" || c === "muzzle" || c === "magazine" || c === "laser",
  ],
  ["other", "Other", (c) => c === "backpack" || c === "tablet"],
];
/** The inventory icon of an item (scripts/br/icons renders them from the game's models). */
function ItemIcon({ id, ghost = false }: { id: string; ghost?: boolean }) {
  return (
    <img
      className={ghost ? "br-inv-icon ghost" : "br-inv-icon"}
      src={`/fps/br/icons/${id}.webp`}
      alt=""
      draggable={false}
      loading="lazy"
    />
  );
}
/** Faint stand-ins for empty equipment slots. */
const GHOST: Record<EquipSlot, string> = {
  gun0: "ak47",
  gun1: "m4",
  gun2: "deagle",
  helmet: "helmet-1",
  vest: "vest-2",
  backpack: "backpack-1",
  plate0: "plate",
  plate1: "plate",
  plate2: "plate",
  optic0: "sight-red",
  optic1: "sight-red",
  optic2: "sight-red",
  muzzle0: "silencer",
  muzzle1: "silencer",
  muzzle2: "silencer",
  mag0: "mag-ext",
  mag1: "mag-ext",
  mag2: "mag-ext",
  laser0: "laser",
  laser1: "laser",
  laser2: "laser",
};
/** A cell's name: levelled gear drops the "level N" (the badge shows it). */
const shortName = (id: string) => def(id).name.replace(/ level \d$/, "");

function PanelIcon({ kind }: { kind: "near" | "bag" | "equip" }) {
  const d = {
    near: "M12 3 3 7.5v9L12 21l9-4.5v-9L12 3Zm0 2.2 6.4 3.2L12 11.6 5.6 8.4 12 5.2ZM5 10l6 3v5.8l-6-3V10Zm8 8.8V13l6-3v5.8l-6 3Z",
    bag: "M9 4a3 3 0 0 1 6 0v1h1.5A3.5 3.5 0 0 1 20 8.5V18a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V8.5A3.5 3.5 0 0 1 7.5 5H9V4Zm2 1h2V4a1 1 0 0 0-2 0v1ZM7.5 7A1.5 1.5 0 0 0 6 8.5V11h12V8.5A1.5 1.5 0 0 0 16.5 7h-9ZM18 13h-5v1h-2v-1H6v5a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1v-5Z",
    equip:
      "M8 3h8l1 2 3 1v6c0 4.4-3.4 7.9-8 9-4.6-1.1-8-4.6-8-9V6l3-1 1-2Zm1.3 2-.8 1.6L6 7.4V12c0 3.3 2.4 6 6 7 3.6-1 6-3.7 6-7V7.4l-2.5-.8-.8-1.6H9.3Z",
  }[kind];
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} fill="currentColor" />
    </svg>
  );
}

/**
 * Your operator in the equipment panel (owner, 2026-11-04: "look more like our character"):
 * the officer as the battle royale shows him, wearing what you wear and holding what you hold
 * (owner, 2026-11-08), rendered live by the arena (operator-figure.ts). Until that first picture
 * is ready, the studio render from scripts/br/icons stands in.
 */
function Operator({ figure }: { figure: string | null }) {
  return (
    <div className="br-inv-figure">
      <img
        src={figure ?? "/fps/br/icons/char-police.webp"}
        alt="Your operator, as equipped"
        draggable={false}
      />
    </div>
  );
}

/**
 * The B inventory (owner's UI spec §1): nearby loot on the left (within reach, nearest first;
 * click or drag into the bag to take it), the bag in the middle (compact cells, category
 * filters, capacity), equipment on the right (guns with their attachments, helmet, kevlar,
 * backpack, plates). Drag between the panels to take, equip, unequip or drop, and within the
 * equipment panel to swap the main guns or move attachments and plates; click an item for
 * its details and actions. Every action goes to the server (BrAct); the panels show its answer.
 */
export function BrInventory({
  kit,
  nearby,
  act,
  close,
  figure = null,
  openTablet,
  tabletKey = "T",
}: {
  kit: BrKitView;
  nearby: BrNearby[];
  act: (a: BrAct) => void;
  close: () => void;
  /** Opens the Tactical Tablet (the tablet's own button in its detail panel). */
  openTablet?: () => void;
  tabletKey?: string;
  /** Your operator as equipped (BrArenaControls.operatorFigure), or null for the stand-in. */
  figure?: string | null;
}) {
  const [sel, setSel] = useState<Selection>(null);
  const [filter, setFilter] = useState("all");
  const [over, setOver] = useState<string | null>(null);
  const drag = useRef<InvDrag | null>(null);
  const picked =
    sel?.kind === "bag"
      ? (kit.bag[sel.index] ?? null)
      : sel?.kind === "equip"
        ? equipped(kit, sel.slot)
        : null;
  useEffect(() => {
    if (sel && !picked) setSel(null);
  }, [sel, picked]);
  const dropOn = (target: InvDropTarget) => {
    const d = drag.current;
    drag.current = null;
    setOver(null);
    const a = d ? dropAction(kit, nearby, d, target) : null;
    if (a) act(a);
  };
  // Handlers stop at the innermost target, so an attachment tile wins over its weapon card.
  const zone = (target: "bag" | "near" | EquipSlot) => ({
    onDragOver: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (over !== target) setOver(target);
    },
    onDragLeave: () => setOver((o) => (o === target ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      dropOn(target);
    },
  });
  /** Outside every panel: a drag from the bag or the equipment drops the item. */
  const away = {
    onDragOver: (e: React.DragEvent) => {
      if (!drag.current || drag.current.kind === "near") return;
      e.preventDefault();
      if (over !== "away") setOver("away");
    },
    onDragLeave: () => setOver((o) => (o === "away" ? null : o)),
    onDrop: (e: React.DragEvent) => {
      e.preventDefault();
      dropOn("near");
    },
  };
  const start = (d: InvDrag) => (e: React.DragEvent) => {
    e.stopPropagation();
    drag.current = d;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", "item");
  };
  const select = (s: Selection) => (e: React.MouseEvent) => {
    e.stopPropagation();
    setSel(s);
  };
  /** An equipment tile (armour, backpack, plates, attachments): the item's icon or a ghost. */
  const tile = (slot: EquipSlot) => {
    const e = equipped(kit, slot);
    const d = e ? def(e.item) : null;
    const full = d && "durability" in d ? d.durability : 0;
    const level = d && d.category !== "plate" && "level" in d ? d.level : 0;
    return (
      <button
        type="button"
        key={slot}
        className={`br-inv-tile ${e ? "" : "empty"} ${sel?.kind === "equip" && sel.slot === slot ? "sel" : ""} ${over === slot ? "over" : ""}`}
        title={d ? d.name : SLOT_LABEL[slot]}
        onClick={select(e ? { kind: "equip", slot } : null)}
        draggable={!!e}
        onDragStart={start({ kind: "equip", slot })}
        {...zone(slot)}
      >
        <ItemIcon id={e ? e.item : GHOST[slot]} ghost={!e} />
        {level ? <i className="br-inv-lv">Lv.{level}</i> : null}
        {e && full > 0 && <Bar value={e.durability ?? full} max={full} tone="#cfd6c5" />}
      </button>
    );
  };
  /** A weapon card: number, name, ammunition, magazine / reserve, the gun, its attachments. */
  const gunCard = (i: 0 | 1 | 2) => {
    const slot = `gun${i}` as EquipSlot;
    const g = kit.guns[i];
    const w = g ? (def(g.item) as WeaponDef) : null;
    return (
      <div
        key={slot}
        role="button"
        tabIndex={0}
        className={`br-inv-gun ${g ? "" : "empty"} ${kit.active === i ? "on" : ""} ${sel?.kind === "equip" && sel.slot === slot ? "sel" : ""} ${over === slot ? "over" : ""}`}
        onClick={select(g ? { kind: "equip", slot } : null)}
        draggable={!!g}
        onDragStart={start({ kind: "equip", slot })}
        {...zone(slot)}
      >
        <header>
          <kbd>{i + 1}</kbd>
          <b>{w ? w.name : "Empty"}</b>
          {g && w && (
            <span className="br-inv-mag">
              <small>{def(w.ammo).name.replace(" ammo", "")}</small>
              <strong>{g.mag}</strong>
              <span>{count(kit, w.ammo)}</span>
            </span>
          )}
        </header>
        <div className="br-inv-gun-art">
          <ItemIcon id={g ? g.item : i === 2 ? "deagle" : "ak47"} ghost={!g} />
        </div>
        <div className="br-inv-att">
          {tile(`optic${i}` as EquipSlot)}
          {/* The pistol's muzzle slot too: the Desert Eagle takes the Silencer (items.ts). */}
          {tile(`muzzle${i}` as EquipSlot)}
          {tile(`mag${i}` as EquipSlot)}
          {tile(`laser${i}` as EquipSlot)}
        </div>
      </div>
    );
  };
  const d = picked ? def(picked.item) : null;
  const actions: Array<[string, BrAct]> = [];
  if (picked && sel?.kind === "bag" && d) {
    const index = sel.index;
    if (d.category === "heal")
      actions.push([
        `Use`,
        { act: "heal", item: picked.item as "bandage" | "medkit" | "painkillers" },
      ]);
    if (d.category === "helmet" || d.category === "vest")
      actions.push(["Equip", { act: "equip", index, target: 0 }]);
    if (d.category === "plate")
      for (const t of [0, 1, 2])
        actions.push([`Plate ${t + 1}`, { act: "equip", index, target: t }]);
    if (
      d.category === "optic" ||
      d.category === "muzzle" ||
      d.category === "magazine" ||
      d.category === "laser"
    )
      for (const t of [0, 1, 2] as const) {
        const g = kit.guns[t];
        if (g && fitsGun(g.item, picked.item as ItemId))
          actions.push([`On ${def(g.item).name}`, { act: "equip", index, target: t }]);
      }
    if ((picked as { qty: number }).qty > 1)
      actions.push(["Drop one", { act: "dropBag", index, qty: 1 }]);
    actions.push(["Drop", { act: "dropBag", index }]);
  } else if (picked && sel?.kind === "equip") {
    if (!sel.slot.startsWith("gun") && sel.slot !== "backpack")
      actions.push(["To bag", { act: "unequip", slot: sel.slot }]);
    actions.push(["Drop", { act: "dropEquip", slot: sel.slot }]);
  }
  const keep = CATEGORIES.find(([k]) => k === filter)![2];
  const shown = kit.bag.map((s, i) => [s, i] as const).filter(([s]) => keep(def(s.item).category));
  const nades = count(kit, "grenade-he") + count(kit, "grenade-smoke") + count(kit, "grenade-fire");
  const nadeIcon =
    (["grenade-he", "grenade-smoke", "grenade-fire"] as const).find((g) => count(kit, g) > 0) ??
    "grenade-he";
  const quick: Array<[string, string, string, number, (() => void) | null]> = [
    ["5", "Grenades", nadeIcon, nades, null],
    ["6", "Medkit", "medkit", count(kit, "medkit"), () => act({ act: "heal", item: "medkit" })],
    ["7", "Bandage", "bandage", count(kit, "bandage"), () => act({ act: "heal", item: "bandage" })],
    [
      "8",
      "Painkillers",
      "painkillers",
      count(kit, "painkillers"),
      () => act({ act: "heal", item: "painkillers" }),
    ],
  ];
  /** A row of nearby loot (on the ground or in an opened supply crate). */
  const nearRow = (n: BrNearby) => (
    <li key={n.id}>
      <button
        type="button"
        className="br-inv-row"
        draggable
        onDragStart={start({ kind: "near", id: n.id })}
        onClick={(e) => {
          e.stopPropagation();
          act({ act: "pickup", id: n.id });
        }}
        title={`Take ${n.name}`}
      >
        <span className="br-inv-thumb">
          <ItemIcon id={n.item} />
        </span>
        <span className="br-inv-row-text">
          <b>{n.name}</b>
          <small>{n.detail}</small>
        </span>
        {n.qty > 1 && <em>{n.qty}</em>}
      </button>
    </li>
  );
  const crateLoot = nearby.filter((n) => n.crate);
  const groundLoot = nearby.filter((n) => !n.crate);
  return (
    <>
      {/* Dragged out of the panels, into the world: dropped on the ground, as on the Nearby
        panel (owner, 2026-11-29: "cannot drop any weapon"). */}
      <div className="br-inv-away" onClick={() => setSel(null)} {...away} />
      <div
        className={`br-inventory ${over === "away" ? "dropping" : ""}`}
        role="dialog"
        aria-label="Inventory"
        onClick={() => setSel(null)}
        {...away}
      >
        <section
          className={`br-inv-panel br-inv-near ${over === "near" ? "over" : ""}`}
          {...zone("near")}
        >
          <h3>
            <PanelIcon kind="near" /> Nearby
          </h3>
          {crateLoot.length > 0 && (
            <>
              <p className="br-inv-sub br-inv-crate">Supply crate ({crateLoot.length})</p>
              <ul>{crateLoot.map(nearRow)}</ul>
            </>
          )}
          <p className="br-inv-sub">Ground ({groundLoot.length})</p>
          {groundLoot.length ? (
            <ul>{groundLoot.map(nearRow)}</ul>
          ) : crateLoot.length ? null : (
            <p className="br-inv-note">Nothing within reach. Walk up to loot to see it here.</p>
          )}
          <footer className="br-inv-note">
            Click or drag into the bag to take · drag here or out of the panels to drop
          </footer>
        </section>

        <section
          className={`br-inv-panel br-inv-bag ${over === "bag" ? "over" : ""}`}
          {...zone("bag")}
        >
          <h3>
            <PanelIcon kind="bag" /> Inventory
            <span className="br-inv-cap">
              <span>
                <b>{kit.bag.length}</b> / {kit.capacity} slots
              </span>
              <Bar
                value={kit.bag.length}
                max={kit.capacity}
                tone={kit.bag.length >= kit.capacity ? "#f0c24b" : "#6fcf5a"}
              />
            </span>
          </h3>
          <nav className="br-inv-tabs">
            {CATEGORIES.map(([k, label]) => (
              <button
                type="button"
                key={k}
                className={filter === k ? "on" : ""}
                onClick={(e) => {
                  e.stopPropagation();
                  setFilter(k);
                }}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="br-inv-grid">
            {shown.map(([s, i]) => {
              const sd = def(s.item);
              const level = sd.category !== "plate" && "level" in sd ? sd.level : 0;
              return (
                <button
                  type="button"
                  key={i}
                  draggable
                  onDragStart={start({ kind: "bag", index: i })}
                  className={`br-inv-cell ${sel?.kind === "bag" && sel.index === i ? "sel" : ""}`}
                  title={sd.name}
                  onClick={select({ kind: "bag", index: i })}
                  onDoubleClick={() => {
                    if (sd.category === "heal")
                      act({ act: "heal", item: s.item as "bandage" | "medkit" | "painkillers" });
                    else {
                      const t = equipTarget(kit, s.item);
                      if (t !== null) act({ act: "equip", index: i, target: t });
                    }
                  }}
                >
                  <ItemIcon id={s.item} />
                  {level ? <i className="br-inv-lv">Lv.{level}</i> : null}
                  <b>{shortName(s.item)}</b>
                  {s.qty > 1 && <em>{s.qty}</em>}
                  {s.durability !== undefined && "durability" in sd && (
                    <Bar value={s.durability} max={sd.durability} tone="#cfd6c5" />
                  )}
                </button>
              );
            })}
            {Array.from(
              { length: filter === "all" ? Math.max(0, kit.capacity - kit.bag.length) : 0 },
              (_, i) => (
                <div key={`e${i}`} className="br-inv-cell empty" />
              ),
            )}
          </div>
          <div className="br-inv-detail" onClick={(e) => e.stopPropagation()}>
            {picked && d ? (
              <>
                <span className="br-inv-thumb big">
                  <ItemIcon id={picked.item} />
                </span>
                <div className="br-inv-detail-text">
                  <h4>{d.name}</h4>
                  <dl>
                    {stats(
                      picked.item,
                      picked as {
                        durability?: number;
                        mag?: number;
                        qty?: number;
                        extMag?: ItemId | null;
                      },
                    )
                      .slice(1)
                      .map(([k, v]) => (
                        <div key={k}>
                          <dt>{k}</dt>
                          <dd>{v}</dd>
                        </div>
                      ))}
                  </dl>
                </div>
                <div className="br-inv-actions">
                  {d.category === "tablet" && openTablet && (
                    <button type="button" className="br-inv-primary" onClick={openTablet}>
                      Open · choose perks ({tabletKey})
                    </button>
                  )}
                  {actions.map(([label, a]) => (
                    <button type="button" key={label} onClick={() => act(a)}>
                      {label}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="br-inv-note">
                Select an item for details · double-click to use or equip · drag to move
              </p>
            )}
          </div>
        </section>

        <section className="br-inv-panel br-inv-equip">
          <h3>
            <PanelIcon kind="equip" /> Equipment
            <button
              type="button"
              className="br-inv-close"
              onClick={(e) => {
                e.stopPropagation();
                close();
              }}
              aria-label="Close inventory"
            >
              <kbd>B</kbd>
            </button>
          </h3>
          <div className="br-inv-body">
            <div className="br-inv-wear">{(["helmet", "vest", "backpack"] as const).map(tile)}</div>
            <Operator figure={figure} />
            <div className="br-inv-plates">
              <small>Plates</small>
              {(["plate0", "plate1", "plate2"] as const).map(tile)}
            </div>
            <div className="br-inv-guns">{([0, 1, 2] as const).map(gunCard)}</div>
            {/* Grenades and healing under the character, beside the guns (owner, 2026-11-29:
                "make the granades and healing spot placed below the character, better ux
                cleaner and easier to see"): the panel no longer scrolls. */}
            <div className="br-inv-quick">
              {quick.map(([key, label, icon, n, use]) => (
                <button
                  type="button"
                  key={key}
                  className={`br-inv-q ${n ? "" : "empty"}`}
                  disabled={!use || !n}
                  onClick={(e) => {
                    e.stopPropagation();
                    use?.();
                  }}
                  title={use && n ? `Use ${label.toLowerCase()}` : label}
                >
                  <kbd>{key}</kbd>
                  <b>{label}</b>
                  <ItemIcon id={icon} ghost={!n} />
                  <em>{n}</em>
                </button>
              ))}
            </div>
          </div>
        </section>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ zone, minimap, end (Phase 3)

const HALF = 5000;
const toMap = (v: number) => ((v + HALF) / (2 * HALF)) * 256;
/** The minimap's magnification of the whole island (3: about 3.3 km across). */
const MINI_ZOOM = 3;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

/**
 * Top-right minimap: the island with the gas, the current (white) and next (yellow) circles,
 * supply drops, your marker and you. Compact; M opens the full tactical map.
 */
export function BrZone({
  hud,
  map,
  waypoint,
  vehicles,
}: {
  hud: BrHud;
  map: string | null;
  waypoint: [number, number] | null;
  /**
   * The enemy vehicle markers' layer (BrArenaControls.minimapLayer): React renders it empty
   * and never touches what the frame loop draws into it (minimap-vehicles.ts).
   */
  vehicles?: ((layer: SVGGElement | null) => void) | undefined;
}) {
  const z = hud.zone;
  // Around you (owner, 2026-11-11: the minimap upgraded with the map): a window of
  // 256 / MINI_ZOOM map units (≈ 3.3 km) on the island's picture, kept inside the island's edges.
  const V = 256 / MINI_ZOOM;
  const clampView = (v: number) => Math.max(V / 2, Math.min(256 - V / 2, v));
  const vx = clampView(toMap(hud.me.x)),
    vy = clampView(toMap(hud.me.z));
  const k = 1 / MINI_ZOOM; // markers keep their on-screen size
  return (
    <div className="br-map" aria-label="Map">
      <svg viewBox={`${vx - V / 2} ${vy - V / 2} ${V} ${V}`}>
        {map && <image href={map} x={0} y={0} width={256} height={256} />}
        <defs>
          <mask id="br-gas-mask">
            <rect width="256" height="256" fill="white" />
            {z && z.r > 0 && (
              <circle cx={toMap(z.x)} cy={toMap(z.z)} r={(z.r / (2 * HALF)) * 256} fill="black" />
            )}
          </mask>
        </defs>
        {z && <rect width="256" height="256" className="gas" mask="url(#br-gas-mask)" />}
        {z && (
          <>
            <circle cx={toMap(z.x)} cy={toMap(z.z)} r={(z.r / (2 * HALF)) * 256} className="now" />
            {z.nr > 0 && (z.nr !== z.r || z.nx !== z.x || z.nz !== z.z) && (
              <circle
                cx={toMap(z.nx)}
                cy={toMap(z.nz)}
                r={(z.nr / (2 * HALF)) * 256}
                className="next"
              />
            )}
          </>
        )}
        {hud.drops.map((d, i) => (
          <rect
            key={i}
            x={toMap(d.x) - 3 * k * 1.6}
            y={toMap(d.z) - 3 * k * 1.6}
            width={6 * k * 1.6}
            height={6 * k * 1.6}
            className={`drop ${d.falling ? "falling" : ""}`}
          />
        ))}
        {waypoint && (
          <circle
            cx={toMap(waypoint[0])}
            cy={toMap(waypoint[1])}
            r={3.5 * k * 1.6}
            className="wp"
          />
        )}
        <g ref={vehicles} className="br-map-vehicles" />
        <g
          transform={`translate(${toMap(hud.me.x)} ${toMap(hud.me.z)}) rotate(${(-hud.me.yaw * 180) / Math.PI}) scale(${k * 1.4})`}
        >
          <path d="M0 -6 L4 4 L0 2 L-4 4 Z" className="me" />
        </g>
      </svg>
      <span className="br-map-key">
        <kbd>M</kbd>
      </span>
    </div>
  );
}

/** Eliminated (spectating) and the end of the match. */
/**
 * Placement (owner, 2026-11-17: "the placement window/winning looks old not modern"): no box.
 * The game blurs behind, and on the left the place in large gradient figures, what happened in
 * one line, and the match in counting numbers, each part rising in after the one before.
 */
export function BrEnd({
  hud,
  out,
  leave,
}: {
  hud: BrHud;
  out: string | null;
  leave: React.ReactNode;
}) {
  const [hidden, setHidden] = useState(false);
  const r = hud.result;
  if (r) {
    const won = r.place === 1;
    return (
      <BrPlacement
        tone={won ? "won" : "over"}
        label="Match result"
        tag={won ? "Winner" : "Match over"}
        place={r.place}
        of={r.of}
        title={won ? "Last one standing" : r.winnerName ? `${r.winnerName} won` : "No winner"}
        line={
          won
            ? "You outlasted everyone on the island."
            : r.winnerName
              ? "Better luck on the next drop."
              : "Nobody survived the zone."
        }
        stats={[
          ["Eliminations", r.kills],
          ["Damage", r.damage],
          ...(r.of ? ([["Players", r.of]] as const) : []),
        ]}
        reward={
          // The launch reward (launch-reward.ts): the server grants it with the match result.
          won && launchRewardPhase() === "live" ? (
            <p className="br-placement-reward">
              <b>{LAUNCH_REWARD.name} unlocked</b>
              <span>Founder&apos;s Legacy reward · equip her in My Locker</span>
            </p>
          ) : undefined
        }
        actions={leave}
      />
    );
  }
  if (!out || hidden)
    return hud.watch ? (
      <SpectatorCard
        userId={hud.watch.userId}
        name={hud.watch.name}
        avatar={hud.watch.avatar}
        bot={hud.watch.bot}
        hp={hud.watch.hp}
        kills={hud.watch.kills}
        ammo={hud.watch.ammo}
        weapon={
          hud.watch.weapon ? (
            hud.watch.weapon === "knife" ? (
              <WeaponIcon weapon="knife" />
            ) : (
              <GunGlyph item={hud.watch.weapon} className="weapon-glyph" />
            )
          ) : undefined
        }
        weaponName={
          hud.watch.weapon === "knife"
            ? "Karambit"
            : hud.watch.weapon
              ? ITEMS[hud.watch.weapon as ItemId]?.name
              : undefined
        }
      />
    ) : null;
  const placed = hud.placed;
  return (
    <BrPlacement
      tone="out"
      label="Eliminated"
      tag="Eliminated"
      place={placed?.place}
      of={placed?.of}
      title={
        out === "the gas"
          ? "The gas got you"
          : out === "a fall"
            ? "You fell to your death"
            : `Killed by ${out}`
      }
      stats={[
        ["Eliminations", hud.kit?.kills ?? 0],
        ...(placed ? ([["Damage", placed.damage]] as const) : []),
        ...(hud.alive !== undefined && hud.alive !== null
          ? ([["Still alive", hud.alive]] as const)
          : []),
      ]}
      actions={
        <>
          {leave}
          {hud.watch && (
            <button type="button" className="duel-secondary" onClick={() => setHidden(true)}>
              Watch {hud.watch.name}
            </button>
          )}
        </>
      }
    />
  );
}

function BrPlacement({
  tone,
  label,
  tag,
  place,
  of,
  title,
  line,
  stats,
  reward,
  actions,
}: {
  tone: "won" | "over" | "out";
  label: string;
  tag: string;
  place?: number | undefined;
  of?: number | undefined;
  title: string;
  line?: string;
  stats: readonly (readonly [string, number])[];
  reward?: React.ReactNode;
  actions: React.ReactNode;
}) {
  return (
    <div className={`br-placement ${tone}`} role="dialog" aria-label={label}>
      <div className="br-placement-glow" aria-hidden />
      <section className="br-placement-body">
        <p className="br-placement-tag">
          <i aria-hidden />
          {tag}
        </p>
        {place !== undefined && (
          <div className="br-placement-place" aria-label={`Place ${place}${of ? ` of ${of}` : ""}`}>
            <i aria-hidden>#</i>
            <b data-place={place}>{place}</b>
            {of ? <span>/ {of}</span> : null}
          </div>
        )}
        <h1>{title}</h1>
        {line && <p className="br-placement-line">{line}</p>}
        <dl className="br-placement-stats">
          {stats.map(([name, value], i) => (
            <div key={name} style={{ animationDelay: `${420 + i * 90}ms` }}>
              <dd>
                <CountUp to={value} delay={420 + i * 90} />
              </dd>
              <dt>{name}</dt>
            </div>
          ))}
        </dl>
        {reward}
        <div className="br-placement-actions">{actions}</div>
      </section>
    </div>
  );
}

/** A number that counts up from 0 once (instant with reduced motion). */
function CountUp({ to, delay = 0 }: { to: number; delay?: number }) {
  const [shown, setShown] = useState(0);
  useEffect(() => {
    if (
      to <= 0 ||
      typeof matchMedia === "undefined" ||
      matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      setShown(to);
      return;
    }
    let frame = 0;
    const start = performance.now() + delay;
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, (now - start) / 900));
      setShown(Math.round(to * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [to, delay]);
  return <>{shown.toLocaleString("en-US")}</>;
}

// ------------------------------------------------------------------ tactical tablet (T)

export { BrTablet } from "./BrTablet";

/**
 * Driving (owner, 2026-11-09: "modern design for the km/h, no windows"): no panel, just the
 * speed in large figures over a thin arc that fills toward the vehicle's top speed, its name and
 * a hairline for its health under it; the keys show for a few seconds after you get in.
 */
function BrSpeedometer({ car }: { car: NonNullable<BrHud["vehicle"]> }) {
  const r = 46,
    sweep = 240,
    arc = (Math.PI * 2 * r * sweep) / 360;
  const fill = Math.min(1, car.kmh / Math.max(1, car.top));
  const hp = car.health / Math.max(1, car.max);
  return (
    <div className="br-speed" role="status" aria-label={`${car.name} ${Math.round(car.kmh)} km/h`}>
      <svg viewBox="0 0 120 120" aria-hidden>
        <circle
          className="br-speed-track"
          cx="60"
          cy="60"
          r={r}
          strokeDasharray={`${arc} 999`}
          transform="rotate(150 60 60)"
        />
        <circle
          className="br-speed-fill"
          cx="60"
          cy="60"
          r={r}
          strokeDasharray={`${arc * fill} 999`}
          transform="rotate(150 60 60)"
        />
      </svg>
      <div className="br-speed-read">
        <b>{Math.round(car.kmh)}</b>
        <small>km/h</small>
      </div>
      <div className="br-speed-name">
        <span>{car.name}</span>
        {/* The vehicle's health (owner, 2026-11-11: "a life bar to see when it will explode"):
            amber under half, red and pulsing under a quarter. */}
        <i
          className={hp < 0.25 ? "critical" : hp < 0.5 ? "low" : ""}
          role="meter"
          aria-label="Vehicle health"
          aria-valuenow={Math.round(hp * 100)}
        >
          <i style={{ width: `${Math.max(0, Math.min(1, hp)) * 100}%` }} />
        </i>
        <em>
          {Math.round(Math.max(0, hp) * 100)} %
          {car.flats > 0 && ` · ${car.flats} flat ${car.flats > 1 ? "tyres" : "tyre"}`}
        </em>
      </div>
      <div className="br-speed-keys" key={car.id}>
        <span>
          <kbd>W</kbd>
          <kbd>S</kbd> drive
        </span>
        <span>
          <kbd>A</kbd>
          <kbd>D</kbd> steer
        </span>
        <span>
          <kbd>Space</kbd> {car.bike ? "brake" : "handbrake"}
        </span>
        <span>
          <kbd>E</kbd> exit
        </span>
      </div>
    </div>
  );
}

/**
 * In the aircraft (aircraft-client.ts flightHud): the instruments a light aircraft's panel shows
 * (airspeed in knots, altitude in feet, the climb in feet per minute, an attitude indicator and
 * the heading), the engine's throttle, RPM and fuel, the airframe's health, flaps and brakes,
 * the warnings, and what the keys do from this seat.
 */
export function BrFlight({ hud }: { hud: BrHud }) {
  const f = hud.flight;
  if (!f) return null;
  const pitchDeg = (f.pitch * 180) / Math.PI;
  const bankDeg = (f.bank * 180) / Math.PI;
  const mmss = (s: number) =>
    `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
  const warnings = [
    f.stall && "STALL",
    f.engine === "dead" && (f.fuel <= 0 ? "OUT OF FUEL" : "ENGINE FAILURE"),
    f.engine !== "dead" && f.fuel > 0 && f.fuel < 0.15 && "LOW FUEL",
    f.health < 0.3 ? "AIRFRAME CRITICAL" : f.health < 0.6 ? "AIRFRAME DAMAGED" : null,
  ].filter((w): w is string => !!w);
  const exit = f.exit === "parachute" ? "Bail out" : "Exit";
  return (
    <div className="br-flight" role="status" aria-label="Aircraft instruments">
      <div className="br-flight-tape left">
        <b>{Math.round(f.kt)}</b>
        <small>KT</small>
        <span>Airspeed</span>
      </div>
      <div className="br-flight-tape right">
        <b>{Math.round(f.ft).toLocaleString("en-US")}</b>
        <small>FT</small>
        <span>
          {f.vsFpm >= 0 ? "▲" : "▼"} {Math.abs(Math.round(f.vsFpm / 10) * 10)} ft/min
        </span>
      </div>
      {warnings.length > 0 && (
        <div className="br-flight-warn" role="alert">
          {warnings.map((w) => (
            <span key={w} className={w === "STALL" ? "stall" : ""}>
              {w}
            </span>
          ))}
        </div>
      )}
      <div className="br-flight-panel">
        <svg className="br-attitude" viewBox="-60 -60 120 120" aria-hidden>
          <defs>
            <clipPath id="br-att-clip">
              <circle r="56" />
            </clipPath>
          </defs>
          <g clipPath="url(#br-att-clip)">
            <g transform={`rotate(${-bankDeg}) translate(0 ${pitchDeg * 1.6})`}>
              <rect x="-200" y="-400" width="400" height="400" fill="#3b7fc4" />
              <rect x="-200" y="0" width="400" height="400" fill="#7a5532" />
              <line x1="-200" x2="200" y1="0" y2="0" stroke="#fff" strokeWidth="1.5" />
              {[-20, -10, 10, 20].map((d) => (
                <line
                  key={d}
                  x1={Math.abs(d) === 10 ? -12 : -20}
                  x2={Math.abs(d) === 10 ? 12 : 20}
                  y1={-d * 1.6}
                  y2={-d * 1.6}
                  stroke="#fff"
                  strokeWidth="1"
                />
              ))}
            </g>
          </g>
          <circle r="56" fill="none" stroke="#ffffffb0" strokeWidth="2" />
          <path d="M -30 0 H -10 L 0 6 L 10 0 H 30" fill="none" stroke="#f6c343" strokeWidth="3" />
          <circle r="2" fill="#f6c343" />
        </svg>
        <div className="br-flight-heading">
          {String(Math.round(f.heading) % 360).padStart(3, "0")}°
        </div>
        <dl className="br-flight-gauges">
          <dt>Throttle</dt>
          <dd>
            <Bar value={f.throttle} max={1} tone="#e9eef0" />
            <small>{Math.round(f.throttle * 100)} %</small>
          </dd>
          <dt>Fuel</dt>
          <dd>
            <Bar value={f.fuel} max={1} tone={f.fuel < 0.15 ? "#ff5a4e" : "#9fd27e"} />
            <small>{f.engine === "running" ? mmss(f.fuelS) : `${Math.round(f.fuel * 100)}%`}</small>
          </dd>
          <dt>Airframe</dt>
          <dd>
            <Bar
              value={f.health}
              max={1}
              tone={f.health < 0.3 ? "#ff5a4e" : f.health < 0.6 ? "#f0c24b" : "#e9eef0"}
            />
            <small>{Math.round(f.health * 100)} %</small>
          </dd>
          <dt>Flaps</dt>
          <dd>
            <small>
              {["Up", "10°", "30°"][f.flaps]}
              {f.brake && f.grounded ? " · Brakes" : ""}
            </small>
          </dd>
        </dl>
      </div>
      <div className="br-flight-keys">
        <span className="br-flight-seat">{f.seat === 0 ? "Pilot" : "Passenger"}</span>
        {f.seat === 0 ? (
          <>
            <span>
              <kbd>W</kbd>
              <kbd>S</kbd> Throttle
            </span>
            <span>
              <kbd>Left mouse</kbd> Hold + drag to steer and pitch
            </span>
            {f.grounded && <span>Drag up at 55 KT to lift off</span>}
            {f.grounded && (
              <span>
                <kbd>Space</kbd> Brake
              </span>
            )}
          </>
        ) : (
          f.canTakeControls && (
            <span>
              <kbd>F</kbd> take the controls
            </span>
          )
        )}
        <span>
          <kbd>E</kbd> {exit}
        </span>
      </div>
    </div>
  );
}
