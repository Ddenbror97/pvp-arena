import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { Check, LoaderCircle, Rotate3d } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CHARACTER_SKINS, type CharacterSkinId } from "@/lib/fps/character-skins";
import { equipSkin, lockerError, type StoreCatalog } from "@/lib/store/api";
import { ProductArt } from "./ProductArt";
import { DEFAULT_ART, modesText, rarityClass, rarityLabel } from "./labels";
import type { InspectTarget } from "./InspectDialog";
import { cn } from "@/lib/utils";

/**
 * My Locker: every character skin the player owns, plus the default outfit (always there).
 * Equipping is saved on the server (locker_equip) and is what the next match signs into the
 * player's ticket; a match in progress keeps the outfit it started with.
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
    </div>
  );
}
