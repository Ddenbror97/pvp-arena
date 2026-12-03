import { useEffect, useState, type ReactNode } from "react";
import { Crown, Map, Trophy } from "lucide-react";

const sections = [
  { id: "rewards-overview", label: "Overview", icon: Trophy },
  { id: "rewards-roadmap", label: "Level roadmap", icon: Map },
  { id: "wardrobe", label: "Wardrobe", icon: Crown },
] as const;

export function RewardsShell({ children }: { children: ReactNode }) {
  const [selected, setSelected] = useState<string>(sections[0].id);

  useEffect(() => {
    const syncHash = () => {
      const id = window.location.hash.slice(1);
      setSelected(sections.some((section) => section.id === id) ? id : sections[0].id);
    };
    syncHash();
    window.addEventListener("hashchange", syncHash);
    return () => window.removeEventListener("hashchange", syncHash);
  }, []);

  return (
    <div className="min-h-[inherit] bg-[#090915] text-foreground lg:grid lg:grid-cols-[12.5rem_minmax(0,1fr)]">
      <nav
        aria-label="Rewards sections"
        className="min-w-0 border-b border-white/10 bg-[#0d0d1b] lg:border-r lg:border-b-0"
      >
        <div className="lg:sticky lg:top-16 lg:py-7">
          <p className="hidden px-5 pb-4 text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45 lg:block">
            Your rewards
          </p>
          <ul className="flex gap-1 overflow-x-auto p-2 lg:flex-col lg:gap-0.5 lg:p-0">
            {sections.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={selected === id ? "location" : undefined}
                  onClick={() => setSelected(id)}
                  className={`relative flex min-h-11 items-center gap-3 whitespace-nowrap rounded-lg px-3 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-primary lg:rounded-none lg:px-5 ${selected === id ? "bg-violet-500/15 text-white before:absolute before:inset-y-2 before:left-0 before:hidden before:w-0.5 before:rounded-full before:bg-violet-400 lg:before:block" : "text-white/60 hover:bg-white/5 hover:text-white"}`}
                >
                  <Icon className="size-4 shrink-0" aria-hidden />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div className="min-w-0 pb-20 lg:pb-16">
        <header className="relative isolate mb-6 overflow-hidden border-b border-violet-400/20 bg-[radial-gradient(ellipse_at_75%_100%,rgb(89_31_159/0.45),transparent_55%),linear-gradient(105deg,#101023,#151026_75%,#090915)] px-5 py-5 sm:px-6 lg:px-8">
          <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
            Rewards{" "}
            <span className="ml-1 text-violet-400" aria-hidden>
              ///
            </span>
          </h1>
          <p className="mt-1 text-sm text-white/65">
            Track your level, claim rewards, and choose your frames and crowns.
          </p>
        </header>
        <div className="min-w-0 space-y-8 px-4 sm:px-6 lg:px-7 xl:px-9">{children}</div>
      </div>
    </div>
  );
}
