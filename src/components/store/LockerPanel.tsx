import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, Rotate3d } from "lucide-react";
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
  modesText,
  rarityClass,
  rarityLabel,
  weaponAccent,
} from "./labels";
import type { InspectTarget } from "./InspectDialog";
import { cn } from "@/lib/utils";

/**
 * My Locker: every character skin the player owns, plus the default outfit (always there), and
 * their parachutes (the standard canopy always there). Equipping is saved on the server
 * (locker_equip, locker_equip_parachute) and is what the next match signs into the player's
 * ticket; a match in progress keeps what it started with.
 */
export function LockerPanel({
  catalog,
  signedIn,
  onInspect,
  onStore,
}: {
  catalog: StoreCatalog;
  signedIn: boolean;
  onInspect: (t: InspectTarget) => void;
  onStore: () => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<CharacterSkinId | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  if (!signedIn) {
    return (
      <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-6 text-center">
        <p className="font-display text-lg">My Locker</p>
        <p className="mt-2 text-sm text-muted-foreground">
          Sign in to see the skins you own and choose what you wear.
        </p>
        <Button asChild className="mt-4 min-h-11">
          <Link to="/auth">Sign in</Link>
        </Button>
      </div>
    );
  }
  const equipped: CharacterSkinId = catalog.equippedSkin ?? "default";
  const items: CharacterSkinId[] = ["default", ...catalog.ownedSkins];

  async function wear(skin: CharacterSkinId) {
    setBusy(skin);
    setMessage(null);
    try {
      await equipSkin(skin);
      await qc.invalidateQueries({ queryKey: ["store-catalog"] });
      setMessage({
        text:
          skin === "default"
            ? "Default outfit selected. It applies from your next match."
            : `${CHARACTER_SKINS[skin].name} equipped. It applies from your next match.`,
        error: false,
      });
    } catch (error) {
      setMessage({ text: lockerError(error), error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        What you equip here is what you wear in 1v1, 5v5 and Battle Royale. Changes apply from your
        next match.
      </p>
      <p
        className={cn("min-h-5 text-sm", message?.error ? "text-destructive" : "text-emerald-200")}
        role="status"
        aria-live="polite"
      >
        {message?.text ?? ""}
      </p>
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {items.map((skin) => {
          const def = CHARACTER_SKINS[skin];
          const product = catalog.products.find((p) => p.skin === skin);
          const on = equipped === skin;
          const art = skin === "default" ? DEFAULT_ART : `/store/skins/${skin}-card.webp`;
          return (
            <li
              key={skin}
              className={cn(
                "group relative flex flex-col overflow-hidden rounded-xl border bg-[linear-gradient(170deg,#1a1130,#0c0818)] transition-colors",
                on
                  ? "border-primary/70 shadow-[0_0_24px_-6px_rgb(139_53_236/0.7)]"
                  : "border-white/10",
              )}
            >
              <div className="relative aspect-[4/3] overflow-hidden">
                <ProductArt
                  src={art}
                  alt={`${def.name} outfit`}
                  width={600}
                  height={760}
                  className="absolute inset-x-0 -top-2 mx-auto h-[115%] w-auto object-contain"
                />
                {on ? (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                    <Check className="h-3 w-3" aria-hidden /> Equipped
                  </span>
                ) : null}
              </div>
              <div className="flex flex-1 flex-col gap-2 border-t border-white/5 bg-black/30 p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="truncate font-semibold">{def.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {skin === "default" ? "Standard issue" : modesText(def.modes)}
                    </p>
                  </div>
                  {skin !== "default" ? (
                    <span
                      className={cn(
                        "shrink-0 rounded-full border px-1.5 py-0.5 text-[10px] font-semibold uppercase",
                        rarityClass(def.rarity),
                      )}
                    >
                      {rarityLabel(def.rarity)}
                    </span>
                  ) : null}
                </div>
                <div className="mt-auto flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-10 flex-1"
                    variant={on ? "secondary" : "default"}
                    disabled={busy !== null || (on && skin === "default")}
                    onClick={() => void wear(on ? "default" : skin)}
                    aria-label={
                      on && skin !== "default"
                        ? `Unequip ${def.name}`
                        : on
                          ? "Default outfit equipped"
                          : `Equip ${def.name}`
                    }
                  >
                    {busy === skin || (on && busy === "default") ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                    ) : null}
                    {on ? (skin === "default" ? "Equipped" : "Unequip") : "Equip"}
                  </Button>
                  {skin !== "default" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-10"
                      aria-label={`Inspect ${def.name} in 3D`}
                      onClick={() =>
                        onInspect({
                          skin,
                          name: def.name,
                          description: product?.description ?? def.description,
                          rarity: def.rarity,
                          modes: [...def.modes],
                          priceCents: null,
                          owned: true,
                        })
                      }
                    >
                      <Rotate3d className="h-4 w-4" aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      {catalog.ownedSkins.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/10 p-5 text-center text-sm text-muted-foreground">
          You don't own any premium skins yet.{" "}
          <button type="button" className="text-primary hover:underline" onClick={onStore}>
            Browse the Store
          </button>
        </div>
      ) : null}
      <WeaponLocker catalog={catalog} />
      <ParachuteLocker catalog={catalog} onInspect={onInspect} />
    </div>
  );
}

/** The Locker's canopies: the standard one and those owned; Battle Royale only. */
function ParachuteLocker({
  catalog,
  onInspect,
}: {
  catalog: StoreCatalog;
  onInspect: (t: InspectTarget) => void;
}) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<ParachuteSkinId | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const equipped: ParachuteSkinId = catalog.equippedParachute ?? "default";
  const items: ParachuteSkinId[] = ["default", ...catalog.ownedParachutes];

  async function fly(chute: ParachuteSkinId) {
    setBusy(chute);
    setMessage(null);
    try {
      await equipParachute(chute);
      await qc.invalidateQueries({ queryKey: ["store-catalog"] });
      setMessage({
        text:
          chute === "default"
            ? "Standard canopy selected. It applies from your next Battle Royale match."
            : `${PARACHUTE_SKINS[chute].name} equipped. It applies from your next Battle Royale match.`,
        error: false,
      });
    } catch (error) {
      setMessage({ text: lockerError(error), error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="locker-chutes" className="space-y-3 pt-4">
      <h2
        id="locker-chutes"
        className="font-display text-base uppercase italic tracking-wide sm:text-lg"
      >
        Parachutes
      </h2>
      <p
        className={cn("min-h-5 text-sm", message?.error ? "text-destructive" : "text-emerald-200")}
        role="status"
        aria-live="polite"
      >
        {message?.text ?? ""}
      </p>
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {items.map((chute) => {
          const def = PARACHUTE_SKINS[chute];
          const product = catalog.parachutes.find((p) => p.chute === chute);
          const on = equipped === chute;
          return (
            <li
              key={chute}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-xl border bg-[linear-gradient(170deg,#1a1130,#0c0818)]",
                on
                  ? "border-primary/70 shadow-[0_0_24px_-6px_rgb(139_53_236/0.7)]"
                  : "border-white/10",
              )}
            >
              <div className="relative aspect-[4/3] overflow-hidden bg-[linear-gradient(180deg,#4a5a86,#1d1236)]">
                <ProductArt
                  src={`/store/parachutes/${chute}-card.webp`}
                  alt={`${def.name} canopy`}
                  width={800}
                  height={600}
                  className="absolute inset-0 h-full w-full object-cover"
                />
                {on ? (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                    <Check className="h-3 w-3" aria-hidden /> Equipped
                  </span>
                ) : null}
              </div>
              <div className="flex flex-1 flex-col gap-2 border-t border-white/5 bg-black/30 p-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{def.name}</p>
                  <p className="text-xs text-muted-foreground">
                    {chute === "default" ? "Standard issue" : "Battle Royale"}
                  </p>
                </div>
                <div className="mt-auto flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    className="min-h-10 flex-1"
                    variant={on ? "secondary" : "default"}
                    disabled={busy !== null || (on && chute === "default")}
                    onClick={() => void fly(on ? "default" : chute)}
                    aria-label={
                      on && chute !== "default"
                        ? `Unequip ${def.name}`
                        : on
                          ? "Standard canopy equipped"
                          : `Equip ${def.name}`
                    }
                  >
                    {busy === chute || (on && busy === "default") ? (
                      <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                    ) : null}
                    {on ? (chute === "default" ? "Equipped" : "Unequip") : "Equip"}
                  </Button>
                  {chute !== "default" ? (
                    <Button
                      type="button"
                      size="sm"
                      variant="secondary"
                      className="min-h-10"
                      aria-label={`Inspect ${def.name} in 3D`}
                      onClick={() =>
                        onInspect({
                          chute,
                          name: def.name,
                          description: product?.description ?? def.description,
                          rarity: def.rarity,
                          modes: ["br"],
                          priceCents: null,
                          owned: true,
                        })
                      }
                    >
                      <Rotate3d className="h-4 w-4" aria-hidden />
                    </Button>
                  ) : null}
                </div>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** The Locker's weapon skins: each owned skin, equipped on its own gun (one per gun). */
function WeaponLocker({ catalog }: { catalog: StoreCatalog }) {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<WeaponSkinId | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  if (!catalog.ownedWeaponSkins.length) return null;

  async function toggle(id: WeaponSkinId, gun: SkinnableGun, on: boolean) {
    setBusy(id);
    setMessage(null);
    try {
      await equipWeaponSkin(on ? { clear: gun } : id);
      await qc.invalidateQueries({ queryKey: ["store-catalog"] });
      setMessage({
        text: on
          ? `Standard ${GUN_LABEL[gun]} selected. It applies from your next match.`
          : `${WEAPON_SKINS[id].name} equipped. It applies from your next match.`,
        error: false,
      });
    } catch (error) {
      setMessage({ text: lockerError(error), error: true });
    } finally {
      setBusy(null);
    }
  }

  return (
    <section aria-labelledby="locker-weapons" className="space-y-3 pt-4">
      <h2
        id="locker-weapons"
        className="font-display text-base uppercase italic tracking-wide sm:text-lg"
      >
        Weapon skins
      </h2>
      <p
        className={cn("min-h-5 text-sm", message?.error ? "text-destructive" : "text-emerald-200")}
        role="status"
        aria-live="polite"
      >
        {message?.text ?? ""}
      </p>
      <ul className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 md:grid-cols-3 xl:grid-cols-4">
        {catalog.ownedWeaponSkins.map((id) => {
          const def = WEAPON_SKINS[id];
          const on = catalog.equippedWeaponSkins[def.gun] === id;
          return (
            <li
              key={id}
              className={cn(
                "relative flex flex-col overflow-hidden rounded-xl border bg-[linear-gradient(170deg,#1a1130,#0c0818)]",
                on
                  ? "border-primary/70 shadow-[0_0_24px_-6px_rgb(139_53_236/0.7)]"
                  : "border-white/10",
              )}
            >
              <div
                className="relative aspect-[4/3] overflow-hidden"
                style={{
                  backgroundImage: `radial-gradient(ellipse 70% 60% at 50% 50%, ${weaponAccent(id)}40, transparent 70%)`,
                }}
              >
                <ProductArt
                  src={`/store/weapon-skins/${id}-card.webp`}
                  alt={`${def.name} weapon skin`}
                  width={800}
                  height={600}
                  className="absolute inset-0 h-full w-full object-contain"
                />
                {on ? (
                  <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground">
                    <Check className="h-3 w-3" aria-hidden /> Equipped
                  </span>
                ) : null}
              </div>
              <div className="flex flex-1 flex-col gap-2 border-t border-white/5 bg-black/30 p-3">
                <div className="min-w-0">
                  <p className="truncate font-semibold">{def.name}</p>
                  <p className="text-xs text-muted-foreground">{GUN_LABEL[def.gun]} · All modes</p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  className="mt-auto min-h-10"
                  variant={on ? "secondary" : "default"}
                  disabled={busy !== null}
                  onClick={() => void toggle(id, def.gun, on)}
                  aria-label={on ? `Unequip ${def.name}` : `Equip ${def.name}`}
                >
                  {busy === id ? (
                    <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />
                  ) : null}
                  {on ? "Unequip" : "Equip"}
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
