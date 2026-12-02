/** The Store's first paint: header, tabs, hero and tiles in place, no layout shift on load. */
export function StoreSkeleton() {
  return (
    <div className="store-shell min-h-[inherit] bg-[#09071a]" aria-busy>
      <div className="mx-auto w-full max-w-[90rem] space-y-8 px-4 pt-6 sm:px-6 lg:px-10 lg:pt-8">
        <div className="h-9 w-40 animate-pulse rounded-lg bg-white/5" />
        <div className="h-12 w-full animate-pulse rounded-lg bg-white/[0.03]" />
        <div className="aspect-[16/7] animate-pulse rounded-3xl bg-white/5" />
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-4">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="aspect-[4/3] animate-pulse rounded-2xl bg-white/5" />
          ))}
        </div>
      </div>
    </div>
  );
}
