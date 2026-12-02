import { cn } from "@/lib/utils";

/**
 * A rendered preview (scripts/store/render-previews.mjs): AVIF where supported, else WebP.
 * Transparent, so the panel behind it shows through.
 */
export function ProductArt({
  src,
  alt,
  width,
  height,
  className,
  eager = false,
}: {
  src: string | undefined;
  alt: string;
  width: number;
  height: number;
  className?: string;
  eager?: boolean;
}) {
  if (!src) return null;
  const avif = src.replace(/\.(webp|png|jpg)$/, ".avif");
  return (
    <picture>
      {avif !== src ? <source srcSet={avif} type="image/avif" /> : null}
      <img
        src={src}
        alt={alt}
        width={width}
        height={height}
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        {...(eager ? { fetchPriority: "high" as const } : {})}
        className={cn("select-none", className)}
        draggable={false}
      />
    </picture>
  );
}
