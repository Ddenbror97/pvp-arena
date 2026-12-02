/** The Store's first paint: the rail and panels in place, no layout shift when data lands. */
export function StoreSkeleton() {
  return (
    <div className="store-shell grid min-h-[inherit] lg:grid-cols-[15rem_minmax(0,1fr)]" aria-busy>
      <div className="hidden border-r border-white/5 bg-black/20 lg:block" />
      <div className="space-y-6 px-4 py-5 sm:px-6 lg:px-8 lg:py-7">
        <div className="h-9 w-48 animate-pulse rounded-lg bg-white/5" />
        <div className="grid gap-4 xl:grid-cols-2">
          <div className="aspect-[16/9] animate-pulse rounded-2xl bg-white/5" />
          <div className="aspect-[16/9] animate-pulse rounded-2xl bg-white/5" />
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="aspect-[3/4] animate-pulse rounded-xl bg-white/5" />
          ))}
        </div>
      </div>
    </div>
  );
}
