import type { CSSProperties } from "react";
import { PlayerAvatar } from "@/components/jackpot/Avatar";
import {
  AvatarFrame,
  CROWN_ASSET_KEYS,
  CrownAccessory,
  FRAME_ASSET_KEYS,
  crownAspect,
  frameClip,
  frameOpening,
  framePhotoWindow,
} from "./frames";

/**
 * Where a crown sits on an identity of `size` px: its base rests on the top
 * rim (the frame's ring, or the avatar's edge without a frame) and only the
 * base overlaps it. `headroom` is how far the crown rises above the avatar
 * box; the component reserves that space so lists and scroll areas never clip it.
 */
export function crownPlacement(
  size: number,
  frame: string | null | undefined,
  crown: string | null | undefined,
) {
  const inset = Math.round(size * (frame ? 0.5 - frameOpening(frame) : 0.16));
  if (!crown) return { inset, width: 0, height: 0, top: 0, headroom: 0 };
  const width = size * 0.5;
  const height = width * crownAspect(crown);
  const rim = frame ? inset * 0.45 : inset + size * 0.02;
  const top = rim + height * 0.14 - height;
  return { inset, width, height, top, headroom: Math.max(0, Math.ceil(-top)) };
}

/**
 * Tallest crown this avatar size can wear. Chat rows reserve it on the first
 * paint, so a late identity never pushes the name or the message down.
 */
export function reservedCrownHeadroom(size: number): number {
  let max = 0;
  for (const crown of CROWN_ASSET_KEYS) {
    max = Math.max(max, crownPlacement(size, undefined, crown).headroom);
    for (const frame of FRAME_ASSET_KEYS) {
      max = Math.max(max, crownPlacement(size, frame, crown).headroom);
    }
  }
  return max;
}

export function PlayerPrestigeIdentity({
  avatar,
  name,
  frame,
  crown,
  level,
  tier,
  size = 48,
  showMeta = false,
  previewSrc,
  reserveHeadroom = true,
  minHeadroom = 0,
  priority = false,
  className,
  fluid = false,
}: {
  previewSrc?: string | null | undefined;
  /** Off where the parent has fixed height with spare room above (e.g. the site header). */
  reserveHeadroom?: boolean | undefined;
  /** Always keep at least this many pixels, even before a crown is known. */
  minHeadroom?: number | undefined;
  /** Fetch the face, frame, and crown with the first paint. */
  priority?: boolean | undefined;
  avatar?: string | null | undefined;
  name?: string | null | undefined;
  frame?: string | null | undefined;
  crown?: string | null | undefined;
  level?: number | null | undefined;
  tier?: string | null | undefined;
  size?: number | undefined;
  showMeta?: boolean | undefined;
  className?: string | undefined;
  /** Fill a responsive, already-sized game portrait slot. Parent reserves crown space. */
  fluid?: boolean;
}) {
  const label = [name, tier, level ? `level ${level}` : null].filter(Boolean).join(", ");
  const place = crownPlacement(size, frame, crown);
  const clip = frameClip(frame);
  const style: CSSProperties = { width: fluid ? "100%" : size, height: fluid ? "100%" : size };
  const photo = framePhotoWindow(frame);
  const pad = reserveHeadroom ? Math.max(place.headroom, minHeadroom) : 0;
  return (
    <span
      className={
        className
          ? `inline-flex shrink-0 flex-col items-center ${className}`
          : "inline-flex shrink-0 flex-col items-center"
      }
      style={fluid ? { width: "100%", height: "100%" } : pad ? { paddingTop: pad } : undefined}
    >
      <span
        className="relative inline-flex shrink-0"
        data-avatar-frame={frame || undefined}
        style={style}
        role="img"
        aria-label={label || "Player"}
      >
        <span
          className={`absolute overflow-clip ${clip ? "" : "rounded-[8%]"}`}
          style={{
            top: `${photo.top * 100}%`,
            left: `${photo.left * 100}%`,
            width: `${photo.width * 100}%`,
            height: `${photo.height * 100}%`,
            clipPath: clip,
          }}
        >
          <PlayerAvatar
            src={avatar}
            previewSrc={previewSrc}
            name={name ?? undefined}
            className="h-full w-full ring-0"
            priority={priority}
          />
        </span>
        {frame ? (
          <AvatarFrame
            assetKey={frame}
            priority={priority}
            className="pointer-events-none absolute inset-0 z-10 h-full w-full"
          />
        ) : null}
        <CrownAccessory
          assetKey={crown}
          priority={priority}
          className="pointer-events-none absolute left-1/2 z-20 -translate-x-1/2"
          style={{
            top: `${(place.top / size) * 100}%`,
            width: `${(place.width / size) * 100}%`,
            height: `${(place.height / size) * 100}%`,
            filter: `drop-shadow(0 ${Math.max(1, size * 0.02)}px ${Math.max(1, size * 0.03)}px rgb(0 0 0 / 0.55))`,
          }}
        />
      </span>
      {showMeta && (tier || level) ? (
        <span className="mt-2 text-center">
          {tier ? (
            <span className="block font-display text-[10px] uppercase tracking-[0.22em] text-gold">
              {tier}
            </span>
          ) : null}
          {level ? (
            <span className="mt-0.5 block text-xs text-muted-foreground">Level {level}</span>
          ) : null}
        </span>
      ) : null}
    </span>
  );
}
