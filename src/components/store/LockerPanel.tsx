import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHARACTER_SKINS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { BACKPACK_SKINS, type BackpackSkinId } from "@/lib/fps/backpack-skins";
import { WEAPON_SKINS, type SkinnableGun, type WeaponSkinId } from "@/lib/fps/weapon-skins";
import {
  equipBackpack,
  equipParachute,
  equipSkin,
  equipWeaponSkin,
  lockerError,
  type StoreCatalog,
} from "@/lib/store/api";
import { ProductArt } from "./ProductArt";
import {
  GUN_LABEL,
  chuteAccent,
  packAccent,
  displayName,
  modesShort,
  skinAccent,
  weaponAccent,
} from "./labels";
import { cn } from "@/lib/utils";

/** One thing in the Locker, whatever its kind. */
type Entry = {
  key: string;
  name: string;
  subtitle: string;
  art: string;
  portrait: boolean;
  accent: string;
  equipped: boolean;
  equip: () => Promise<unknown>;
  unequip: () => Promise<unknown>;
  equippedText: string;
};

/**
 * My Locker (redesign 2026-12-02): what the player owns, in calm grids (Characters, Weapons,
 * Parachutes, Backpacks) with the Store's tiles. Equipping is saved on the server (locker_equip,
 * locker_equip_weapon, locker_equip_parachute, locker_equip_backpack) and is what the next match
 * signs into the player's ticket; a match in progress keeps what it started with.
 */
export function LockerPanel({
  catalog,
  signedIn,
  onStore,
}: {
  catalog: StoreCatalog;
  signedIn: boolean;
  onStore: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  if (!signedIn) {
    return (
      <div className="mx-auto max-w-md rounded-3xl border border-white/[0.06] bg-white/[0.02] p-8 text-center">
        <p className="text-lg font-semibold">My Locker</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in to see what you own and choose what you wear.
        </p>
        <Button asChild className="mt-5 min-h-11 rounded-full px-6">
          <Link to="/auth">Sign in</Link>
        </Button>
      </div>
    );
  }

  const characters: Entry[] = catalog.ownedSkins.map((skin: CharacterSkinId) => {
    const def = CHARACTER_SKINS[skin];
    return {
      key: `c:${skin}`,
      name: def.name,
      subtitle:
        def.collection === "founders_legacy"
          ? `Founder Exclusive · ${modesShort(def.modes)}`
          : `Character · ${modesShort(def.modes)}`,
      art: `/store/skins/${skin}-card.webp`,
      portrait: true,
      accent: skinAccent(skin),
      equipped: catalog.equippedSkin === skin,
      equip: () => equipSkin(skin),
      unequip: () => equipSkin("default"),
      equippedText: `${def.name} equipped. It applies from your next match.`,
    };
  });
  const weapons: Entry[] = catalog.ownedWeaponSkins.map((id: WeaponSkinId) => {
    const def = WEAPON_SKINS[id];
    const gun: SkinnableGun = def.gun;
    return {
      key: `w:${id}`,
      name: displayName({ kind: "weapon_skin", name: def.name }),
      subtitle: `${GUN_LABEL[gun]} · All modes`,
      art: `/store/weapon-skins/${id}-card.webp`,
      portrait: false,
      accent: weaponAccent(id),
      equipped: catalog.equippedWeaponSkins[gun] === id,
      equip: () => equipWeaponSkin(id),
      unequip: () => equipWeaponSkin({ clear: gun }),
      equippedText: `${def.name} equipped. It applies from your next match.`,
    };
  });
  const chutes: Entry[] = catalog.ownedParachutes.map((chute: ParachuteSkinId) => {
    const def = PARACHUTE_SKINS[chute];
    const product = catalog.parachutes.find((p) => p.chute === chute);
    return {
      key: `p:${chute}`,
      name: product?.name ?? def.name,
      subtitle: "Parachute · Battle Royale",
      art: `/store/parachutes/${chute}-card.webp`,
      portrait: false,
      accent: chuteAccent(chute),
      equipped: catalog.equippedParachute === chute,
      equip: () => equipParachute(chute),
      unequip: () => equipParachute("default"),
      equippedText: `${product?.name ?? def.name} equipped. It applies from your next Battle Royale match.`,
    };
  });

  // Backpack skins: one per player, worn on every pack level they pick up.
  const packs: Entry[] = catalog.ownedBackpacks.map((pack: BackpackSkinId) => {
    const def = BACKPACK_SKINS[pack];
    const product = catalog.backpacks.find((p) => p.pack === pack);
    return {
      key: `b:${pack}`,
      name: product?.name ?? def.name,
      subtitle: "Backpack · Levels 1–3 · BR",
      art: `/store/backpacks/${pack}-card.webp`,
      portrait: false,
      accent: packAccent(pack),
      equipped: catalog.equippedBackpack === pack,
      equip: () => equipBackpack(pack),
      unequip: () => equipBackpack("default"),
      equippedText: `${product?.name ?? def.name} equipped on every backpack level. It applies from your next Battle Royale match.`,
    };
  });

  async function run(entry: Entry, action: () => Promise<unknown>, text: string) {
    setBusy(entry.key);
    setMessage(null);
    try {
      await action();
      await qc.invalidateQueries({ queryKey: ["store-catalog"] });
      setMessage({ text, error: false });
    } catch (error) {
      setMessage({ text: lockerError(error), error: true });
    } finally {
      setBusy(null);
    }
  }

  const owned =
    catalog.ownedSkins.length +
    catalog.ownedWeaponSkins.length +
    catalog.ownedParachutes.length +
    catalog.ownedBackpacks.length;

  return (
    <div className="space-y-10">
      <p
        className={cn("min-h-5 text-sm", message?.error ? "text-destructive" : "text-emerald-300")}
        role="status"
        aria-live="polite"
      >
        {message?.text ?? ""}
      </p>
      {owned === 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.02] px-5 py-4 text-sm text-muted-foreground">
          You don't own any cosmetics yet.
          <Button type="button" className="min-h-10 rounded-full px-5" onClick={onStore}>
            Browse the Store
          </Button>
        </div>
      ) : null}
      {[
        { id: "characters", title: "Characters", items: characters },
        { id: "weapons", title: "Weapons", items: weapons },
        { id: "parachutes", title: "Parachutes", items: chutes },
        { id: "backpacks", title: "Backpacks", items: packs },
      ]
        .filter((s) => s.items.length > 0)
        .map((s) => (
          <section key={s.id} aria-labelledby={`locker-${s.id}`}>
            <h2 id={`locker-${s.id}`} className="mb-4 text-lg font-semibold tracking-tight">
              {s.title}
            </h2>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-[repeat(auto-fill,minmax(170px,1fr))]">
              {s.items.map((e) => (
                <LockerTile
                  key={e.key}
                  entry={e}
                  busy={busy}
                  onToggle={() =>
                    void (e.equipped
                      ? run(e, e.unequip, `${e.name} unequipped. It applies from your next match.`)
                      : run(e, e.equip, e.equippedText))
                  }
                />
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

function LockerTile({
  entry,
  busy,
  onToggle,
}: {
  entry: Entry;
  busy: string | null;
  onToggle: () => void;
}) {
  return (
    <li className="group relative flex h-full flex-col overflow-hidden rounded-xl border border-white/10 bg-[#131222] shadow-[0_12px_32px_rgb(0_0_0/0.16)] transition-colors hover:border-violet-400/60 focus-within:border-violet-400/60">
      <div
        className="relative aspect-[3/2] w-full overflow-hidden"
        style={{
          backgroundImage: `radial-gradient(circle at 50% 80%, ${entry.accent}48, transparent 68%), linear-gradient(180deg, #17152a, #0c0b1d)`,
        }}
      >
        <ProductArt
          src={entry.art}
          alt={entry.name}
          width={entry.portrait ? 600 : 800}
          height={entry.portrait ? 760 : 600}
          className={cn(
            "absolute inset-0 h-full w-full",
            entry.portrait
              ? "object-contain object-bottom pt-1"
              : entry.key.startsWith("p:")
                ? "object-cover"
                : "object-contain px-3 py-2",
          )}
        />
        {entry.equipped ? (
          <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md border border-violet-300/30 bg-violet-700/85 px-2 py-1 text-[11px] font-semibold text-white backdrop-blur">
            <Check className="size-3" aria-hidden /> Equipped
          </span>
        ) : null}
      </div>
      <div className="relative flex min-h-[4.25rem] w-full flex-col justify-between gap-1 border-t border-white/5 bg-[#11101f]/95 px-3 py-2.5">
        <div className="flex min-w-0 items-center justify-between gap-1.5">
          <p
            className="min-w-0 truncate text-[13px] font-semibold leading-snug text-white"
            title={entry.name}
          >
            {entry.name}
          </p>
          <Button
            type="button"
            size="sm"
            variant={entry.equipped ? "secondary" : "default"}
            className="min-h-7 h-7 shrink-0 rounded-md px-2 text-[11px]"
            disabled={busy !== null}
            onClick={onToggle}
            aria-label={`${entry.equipped ? "Unequip" : "Equip"} ${entry.name}`}
          >
            {busy === entry.key ? (
              <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
            ) : null}
            {entry.equipped ? "Unequip" : "Equip"}
          </Button>
        </div>
        <p className="truncate text-[11px] text-white/55">{entry.subtitle}</p>
      </div>
      <span
        aria-hidden
        className="pointer-events-none absolute right-0 bottom-0 size-5 bg-[linear-gradient(135deg,transparent_50%,rgb(139_53_236/0.85)_50%)] opacity-70"
      />
    </li>
  );
}
