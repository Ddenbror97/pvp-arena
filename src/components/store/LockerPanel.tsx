import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHARACTER_SKINS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { PARACHUTE_SKINS, type ParachuteSkinId } from "@/lib/fps/parachute-skins";
import { WEAPON_SKINS, type SkinnableGun, type WeaponSkinId } from "@/lib/fps/weapon-skins";
import {
  equipParachute,
  equipSkin,
  equipWeaponSkin,
  lockerError,
  type StoreCatalog,
} from "@/lib/store/api";
import { ProductArt } from "./ProductArt";
import {
  DEFAULT_ART,
  GUN_LABEL,
  chuteAccent,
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
  /** The standard item: always there, cannot be taken off (only replaced). */
  standard: boolean;
  equip: () => Promise<unknown>;
  unequip: (() => Promise<unknown>) | null;
  equippedText: string;
};

/**
 * My Locker (redesign 2026-12-02): what the player owns, in three calm grids (Characters,
 * Weapons, Parachutes) with the Store's tiles. Equipping is saved on the server (locker_equip,
 * locker_equip_weapon, locker_equip_parachute) and is what the next match signs into the
 * player's ticket; a match in progress keeps what it started with.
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

  const characters: Entry[] = (["default", ...catalog.ownedSkins] as CharacterSkinId[]).map(
    (skin) => {
      const def = CHARACTER_SKINS[skin];
      const on = (catalog.equippedSkin ?? "default") === skin;
      return {
        key: `c:${skin}`,
        name: def.name,
        subtitle:
          skin === "default"
            ? "Standard issue"
            : def.collection === "founders_legacy"
              ? `Founder Exclusive · ${modesShort(def.modes)}`
              : `Character · ${modesShort(def.modes)}`,
        art: skin === "default" ? DEFAULT_ART : `/store/skins/${skin}-card.webp`,
        portrait: true,
        accent: skinAccent(skin),
        equipped: on,
        standard: skin === "default",
        equip: () => equipSkin(skin),
        unequip: skin === "default" ? null : () => equipSkin("default"),
        equippedText:
          skin === "default"
            ? "Default outfit selected."
            : `${def.name} equipped. It applies from your next match.`,
      };
    },
  );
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
      standard: false,
      equip: () => equipWeaponSkin(id),
      unequip: () => equipWeaponSkin({ clear: gun }),
      equippedText: `${def.name} equipped. It applies from your next match.`,
    };
  });
  const chutes: Entry[] = (["default", ...catalog.ownedParachutes] as ParachuteSkinId[]).map(
    (chute) => {
      const def = PARACHUTE_SKINS[chute];
      const product = catalog.parachutes.find((p) => p.chute === chute);
      return {
        key: `p:${chute}`,
        name: product?.name ?? def.name,
        subtitle: chute === "default" ? "Standard issue" : "Parachute · Battle Royale",
        art: `/store/parachutes/${chute}-card.webp`,
        portrait: false,
        accent: chuteAccent(chute),
        equipped: (catalog.equippedParachute ?? "default") === chute,
        standard: chute === "default",
        equip: () => equipParachute(chute),
        unequip: chute === "default" ? null : () => equipParachute("default"),
        equippedText:
          chute === "default"
            ? "Standard canopy selected."
            : `${product?.name ?? def.name} equipped. It applies from your next Battle Royale match.`,
      };
    },
  );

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
    catalog.ownedSkins.length + catalog.ownedWeaponSkins.length + catalog.ownedParachutes.length;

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
      ]
        .filter((s) => s.items.length > 0)
        .map((s) => (
          <section key={s.id} aria-labelledby={`locker-${s.id}`}>
            <h2 id={`locker-${s.id}`} className="mb-4 text-lg font-semibold tracking-tight">
              {s.title}
            </h2>
            <ul className="grid grid-cols-2 gap-x-3 gap-y-6 sm:gap-x-4 md:grid-cols-3 xl:grid-cols-4">
              {s.items.map((e) => (
                <LockerTile
                  key={e.key}
                  entry={e}
                  busy={busy}
                  onToggle={() =>
                    void (e.equipped
                      ? e.unequip &&
                        run(e, e.unequip, `${e.name} unequipped. It applies from your next match.`)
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
  const locked = entry.equipped && entry.standard;
  return (
    <li className="flex flex-col">
      <div
        className={cn(
          "relative w-full overflow-hidden rounded-2xl ring-1 transition",
          entry.portrait ? "aspect-square" : "aspect-[4/3]",
          entry.equipped ? "ring-2 ring-primary" : "ring-white/[0.06]",
        )}
        style={{
          backgroundImage: `radial-gradient(circle at 50% 62%, ${entry.accent}40, transparent 65%), linear-gradient(180deg, #17122c, #0e0a1f)`,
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
              ? "object-contain object-bottom pt-3"
              : entry.key.startsWith("p:")
                ? "object-cover"
                : "object-contain px-3 py-2",
          )}
        />
        {entry.equipped ? (
          <span className="absolute top-3 right-3 inline-flex items-center gap-1 rounded-full bg-primary px-2.5 py-1 text-[11px] font-medium text-primary-foreground">
            <Check className="h-3 w-3" aria-hidden /> Equipped
          </span>
        ) : null}
      </div>
      <div className="mt-3 flex items-center justify-between gap-3 px-0.5">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-medium leading-snug">{entry.name}</p>
          <p className="mt-0.5 truncate text-xs text-muted-foreground">{entry.subtitle}</p>
        </div>
        <Button
          type="button"
          size="sm"
          variant={entry.equipped ? "secondary" : "default"}
          className="min-h-9 shrink-0 rounded-full px-4"
          disabled={busy !== null || locked}
          onClick={onToggle}
          aria-label={
            locked
              ? `${entry.name} equipped`
              : entry.equipped
                ? `Unequip ${entry.name}`
                : `Equip ${entry.name}`
          }
        >
          {busy === entry.key ? (
            <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
          ) : null}
          {locked ? "In use" : entry.equipped ? "Unequip" : "Equip"}
        </Button>
      </div>
    </li>
  );
}
