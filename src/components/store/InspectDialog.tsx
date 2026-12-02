import { lazy, Suspense, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { formatUsd } from "@/lib/jackpot/math";
import type { CharacterSkinId, SkinMode } from "@/lib/fps/character-skins";
import type { ParachuteSkinId } from "@/lib/fps/parachute-skins";
import type { ViewerPose, ViewerRig, ViewerView } from "./SkinViewer";
import type { CanopyView } from "./CanopyViewer";
import { MODE_LABEL, rarityClass, rarityLabel } from "./labels";
import { cn } from "@/lib/utils";

// three.js and the operator models load only when a player opens a preview.
const SkinViewer = lazy(() => import("./SkinViewer"));
const CanopyViewer = lazy(() => import("./CanopyViewer"));

type InspectCommon = {
  name: string;
  description: string;
  rarity: string;
  modes: SkinMode[];
  priceCents: number | null;
  owned: boolean;
};
/** A character skin (on the operators) or a parachute skin (the canopy in flight). */
export type InspectTarget =
  | (InspectCommon & { skin: CharacterSkinId; chute?: undefined })
  | (InspectCommon & { chute: ParachuteSkinId; skin?: undefined });

/** The single 3D preview: mounted while open, disposed (renderer and models) when closed. */
export function InspectDialog({
  target,
  onClose,
  onBuy,
}: {
  target: InspectTarget | null;
  onClose: () => void;
  onBuy: (() => void) | null;
}) {
  const [rig, setRig] = useState<ViewerRig>("terrorist");
  const [pose, setPose] = useState<ViewerPose>("idle");
  const [view, setView] = useState<ViewerView>("third");
  const [canopyView, setCanopyView] = useState<CanopyView>("orbit");
  if (!target) return null;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="flex h-[min(52rem,calc(100dvh-1.5rem))] w-[calc(100vw-1.5rem)] max-w-5xl flex-col gap-3 rounded-2xl border-white/10 bg-[#0d0920] p-3 sm:p-5 lg:grid lg:grid-cols-[minmax(0,1fr)_18rem] lg:grid-rows-1">
        <div className="min-h-0 flex-1">
          <Suspense
            fallback={
              <div
                role="status"
                className="grid h-full min-h-[16rem] place-items-center rounded-xl bg-black/30 text-sm text-muted-foreground"
              >
                Loading 3D preview…
              </div>
            }
          >
            {target.chute ? (
              <CanopyViewer
                chute={target.chute}
                name={target.name}
                fallback={`/store/parachutes/${target.chute}-card.webp`}
                view={canopyView}
                onView={setCanopyView}
              />
            ) : (
              <SkinViewer
                skin={target.skin}
                name={target.name}
                fallback={`/store/skins/${target.skin}-card.webp`}
                rig={rig}
                pose={pose}
                view={view}
                onRig={setRig}
                onPose={setPose}
                onView={setView}
              />
            )}
          </Suspense>
        </div>
        <aside className="flex shrink-0 flex-col gap-3 lg:pt-8">
          <DialogHeader className="space-y-1.5 text-left">
            <span
              className={cn(
                "inline-flex w-fit rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
                rarityClass(target.rarity),
              )}
            >
              {rarityLabel(target.rarity)}
            </span>
            <DialogTitle className="font-display text-xl uppercase italic">
              {target.name}
            </DialogTitle>
            <DialogDescription className="hidden text-sm leading-relaxed text-muted-foreground sm:block">
              {target.description}
            </DialogDescription>
          </DialogHeader>
          <div className="hidden sm:block">
            <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Works in
            </p>
            <ul className="mt-1.5 flex flex-wrap gap-1.5">
              {target.modes.map((m) => (
                <li
                  key={m}
                  className="rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs"
                >
                  {MODE_LABEL[m]}
                </li>
              ))}
            </ul>
          </div>
          <p className="hidden text-xs text-muted-foreground lg:block">
            {target.chute
              ? "Your canopy in Battle Royale: every player and spectator sees it and its smoke. Cosmetic only: the same glide, descent and steering as the standard canopy."
              : "Both sides wear it: Police and Terrorist, in third person and in your own first-person view. Cosmetic only."}
          </p>
          <div className="mt-auto">
            {target.owned ? (
              <p className="text-sm text-emerald-200">Owned · in your Locker</p>
            ) : onBuy && target.priceCents !== null ? (
              <Button type="button" className="min-h-11 w-full" onClick={onBuy}>
                Buy — {formatUsd(target.priceCents)}
              </Button>
            ) : null}
          </div>
        </aside>
      </DialogContent>
    </Dialog>
  );
}
