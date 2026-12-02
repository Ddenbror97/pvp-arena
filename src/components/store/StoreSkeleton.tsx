/** Reserve the desktop rail and catalog while the products load. */
export function StoreSkeleton() {
  return (
    <div
      className="store-shell hidden min-h-[inherit] bg-[#09071a] [@media(min-width:64rem)_and_(any-pointer:fine)]:block"
      aria-busy
    >
      <div className="mx-auto w-full max-w-[80rem] px-10 pt-8 pb-14">
        <div className="h-9 w-24 animate-pulse rounded-lg bg-white/5" />
        <div className="mt-1 h-5 w-56 animate-pulse rounded-lg bg-white/5" />
        <div className="mt-6 grid items-start grid-cols-[11rem_minmax(0,1fr)] gap-7">
          <div className="h-64 animate-pulse rounded-2xl bg-white/5" />
          <div>
            <div className="mb-4 h-7 w-24 animate-pulse rounded-lg bg-white/5" />
            <div className="mb-4 h-6 w-20 animate-pulse rounded-lg bg-white/5" />
            <div className="grid grid-cols-4 gap-3 xl:grid-cols-5">
              {Array.from({ length: 5 }, (_, i) => (
                <div
                  key={i}
                  className="overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] motion-safe:animate-pulse"
                >
                  <div className="aspect-[5/4] bg-white/5" />
                  <div className="m-2.5 h-9 rounded bg-white/5" />
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
