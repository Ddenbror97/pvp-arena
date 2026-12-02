/** Reserve the desktop rail and catalog while the products load. */
export function StoreSkeleton() {
  return (
    <div
      className="store-shell hidden min-h-[inherit] bg-[#09071a] [@media(min-width:64rem)_and_(any-pointer:fine)]:block"
      aria-busy
    >
      <div className="grid min-h-[inherit] grid-cols-[12.5rem_minmax(0,1fr)]">
        <div className="border-r border-white/10 bg-[#0d0d1b] px-5 pt-7">
          <div className="mb-5 h-3 w-16 animate-pulse rounded bg-white/5" />
          {Array.from({ length: 5 }, (_, i) => (
            <div key={i} className="mb-3 h-11 animate-pulse rounded bg-white/5" />
          ))}
        </div>
        <div className="min-w-0">
          <div className="h-28 border-b border-violet-400/20 bg-[#151026] px-8 py-5">
            <div className="h-8 w-28 animate-pulse rounded bg-white/10" />
            <div className="mt-2 h-4 w-56 animate-pulse rounded bg-white/5" />
          </div>
          <div className="px-9 pt-6">
            <div className="mb-4 h-6 w-24 animate-pulse rounded bg-white/5" />
            <div className="grid grid-cols-[repeat(auto-fill,minmax(170px,1fr))] gap-3">
              {Array.from({ length: 6 }, (_, i) => (
                <div
                  key={i}
                  className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] motion-safe:animate-pulse"
                >
                  <div className="aspect-[3/2] bg-white/5" />
                  <div className="m-2.5 h-12 rounded bg-white/5" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
