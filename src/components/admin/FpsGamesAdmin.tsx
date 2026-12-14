import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { adminErrorCopy } from "@/lib/admin/ops";
import { cn } from "@/lib/utils";

/**
 * PvPStrike games played (migration 20261214230000): every 1v1, 5v5 and battle royale game a
 * human played, finished or not, as the match rooms report them. Your own account is left out
 * by default; more accounts (testers) can be left out by username. The admin role and PIN
 * step-up are checked by the database function, not here.
 */
type Mode = "duel" | "bomb" | "br";
type ModeRow = {
  mode: Mode;
  played: number;
  completed: number;
  abandoned: number;
  cancelled: number;
  in_progress: number;
  no_result: number;
  practice: number;
  cash: number;
  players: number;
};
type Status = "completed" | "abandoned" | "cancelled" | "in_progress" | "no_result";
type Report = {
  since: string;
  days: number;
  tz: string;
  excluded: string[];
  tracking_since: string | null;
  modes: ModeRow[];
  players: number;
  per_day: { day: string; mode: Mode; played: number; players: number }[];
  recent: {
    mode: Mode;
    game_id: string;
    practice: boolean;
    started_at: string;
    ended_at: string | null;
    status: Status;
    reason: string | null;
    players: string[];
  }[];
};

const MODE: Record<Mode, string> = { duel: "1v1", bomb: "5v5 Plant the Bomb", br: "Battle royale" };
const STATUS: Record<Status, { label: string; tone: string }> = {
  completed: { label: "Finished", tone: "bg-success/15 text-success" },
  abandoned: { label: "Left early", tone: "bg-gold/15 text-gold" },
  cancelled: { label: "Cancelled", tone: "bg-destructive/15 text-destructive" },
  in_progress: { label: "Playing", tone: "bg-primary/15 text-primary" },
  no_result: { label: "No result", tone: "bg-secondary text-muted-foreground" },
};
const PERIODS = [
  { days: 1, label: "Last 24 hours" },
  { days: 7, label: "Last 7 days" },
  { days: 30, label: "Last 30 days" },
  { days: 3650, label: "All time" },
] as const;
const control = "h-9 rounded-md border border-border bg-background px-2 text-sm text-foreground";
const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "short", timeStyle: "short" }) : "—";
function minutes(from: string, to: string | null) {
  if (!to) return "—";
  const m = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60000);
  return m < 1 ? "<1 min" : `${m} min`;
}
const browserZone = () => {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
};

function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2">
      <div className="text-[10px] uppercase tracking-widest text-muted-foreground">{label}</div>
      <div className="tabular mt-0.5 text-base font-semibold">{value}</div>
      {hint && <div className="mt-0.5 text-[11px] text-muted-foreground">{hint}</div>}
    </div>
  );
}

function Table({ head, children }: { head: string[]; children: ReactNode }) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-background">
      <table className="w-full text-left text-xs">
        <thead className="bg-secondary/40 text-[10px] uppercase tracking-wide text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} className="px-2 py-1.5 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular divide-y divide-border">{children}</tbody>
      </table>
    </div>
  );
}

export function FpsGamesAdmin() {
  const [days, setDays] = useState(7);
  const [excludeMe, setExcludeMe] = useState(true);
  const [namesText, setNamesText] = useState("");
  const [names, setNames] = useState<string[]>([]);
  const tz = browserZone();
  const q = useQuery({
    queryKey: ["admin-fps-games", days, excludeMe, names, tz],
    queryFn: async () => {
      const { data, error } = await supabase.rpc(
        "fps_admin_games" as never,
        {
          p_days: days,
          p_exclude_me: excludeMe,
          p_exclude_names: names,
          p_tz: tz,
        } as never,
      );
      if (error) throw new Error(error.message);
      return data as unknown as Report;
    },
    refetchInterval: 30_000,
    retry: false,
  });
  const r = q.data;
  const total = r?.modes.reduce((s, m) => s + Number(m.played), 0) ?? 0;
  const apply = () =>
    setNames(
      namesText
        .split(/[,\s]+/)
        .map((n) => n.trim())
        .filter(Boolean)
        .slice(0, 20),
    );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Period
          <select
            className={control}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {PERIODS.map((p) => (
              <option key={p.days} value={p.days}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex h-9 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={excludeMe}
            onChange={(e) => setExcludeMe(e.target.checked)}
          />
          Leave out my account
        </label>
        <label className="flex min-w-[14rem] flex-1 flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
          Also leave out (usernames, comma separated)
          <input
            className={control}
            value={namesText}
            placeholder="tester1, tester2"
            onChange={(e) => setNamesText(e.target.value)}
            onBlur={apply}
            onKeyDown={(e) => e.key === "Enter" && apply()}
          />
        </label>
      </div>

      {q.error ? (
        <p className="rounded-lg border border-border bg-card px-3 py-2 text-sm text-muted-foreground">
          {adminErrorCopy("PvPStrike games", q.error)}
        </p>
      ) : !r ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">
            A game counts once a human starts playing it: the first round's countdown in 1v1, the
            first player joining in 5v5, take-off in the battle royale. Finished or not.
            {r.excluded.length > 0 && <> Left out: {r.excluded.join(", ")}.</>}{" "}
            {r.tracking_since
              ? `Tracked since ${when(r.tracking_since)}.`
              : "Nothing recorded yet: games are tracked from this release on."}{" "}
            Days in {r.tz}.
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Games played" value={total} />
            {r.modes.map((m) => (
              <Stat
                key={m.mode}
                label={MODE[m.mode]}
                value={m.played}
                hint={`${m.completed} finished · ${m.players} player${Number(m.players) === 1 ? "" : "s"}`}
              />
            ))}
          </div>

          <Table
            head={[
              "Mode",
              "Played",
              "Finished",
              "Left early",
              "Cancelled",
              "Playing now",
              "No result",
              "Practice",
              "Cash",
              "Players",
            ]}
          >
            {r.modes.map((m) => (
              <tr key={m.mode}>
                <td className="px-2 py-1 font-medium">{MODE[m.mode]}</td>
                <td className="px-2 py-1">{m.played}</td>
                <td className="px-2 py-1">{m.completed}</td>
                <td className="px-2 py-1">{m.abandoned}</td>
                <td className="px-2 py-1">{m.cancelled}</td>
                <td className="px-2 py-1">{m.in_progress}</td>
                <td className="px-2 py-1">{m.no_result}</td>
                <td className="px-2 py-1">{m.practice}</td>
                <td className="px-2 py-1">{m.cash}</td>
                <td className="px-2 py-1">{m.players}</td>
              </tr>
            ))}
            <tr className="font-medium">
              <td className="px-2 py-1">All modes</td>
              <td className="px-2 py-1">{total}</td>
              <td className="px-2 py-1" colSpan={7} />
              <td className="px-2 py-1">{r.players}</td>
            </tr>
          </Table>
          <p className="text-[11px] text-muted-foreground">
            Left early: every player left, or a 1v1 ended by a forfeit. No result: the server
            restarted before the game ended. Players: different accounts.
          </p>

          <h3 className="pt-2 text-sm font-semibold">Per day</h3>
          {r.per_day.length === 0 ? (
            <p className="text-sm text-muted-foreground">No games in this period.</p>
          ) : (
            <Table head={["Day", "1v1", "5v5", "Battle royale", "Total"]}>
              {[...new Set(r.per_day.map((d) => d.day))].map((day) => {
                const of = (mode: Mode) =>
                  Number(r.per_day.find((d) => d.day === day && d.mode === mode)?.played ?? 0);
                return (
                  <tr key={day}>
                    <td className="px-2 py-1">{day}</td>
                    <td className="px-2 py-1">{of("duel")}</td>
                    <td className="px-2 py-1">{of("bomb")}</td>
                    <td className="px-2 py-1">{of("br")}</td>
                    <td className="px-2 py-1 font-medium">{of("duel") + of("bomb") + of("br")}</td>
                  </tr>
                );
              })}
            </Table>
          )}

          <h3 className="pt-2 text-sm font-semibold">Latest games</h3>
          {r.recent.length === 0 ? (
            <p className="text-sm text-muted-foreground">No games in this period.</p>
          ) : (
            <Table head={["Started", "Mode", "Players", "Result", "Length", "Type"]}>
              {r.recent.map((g) => (
                <tr key={`${g.mode}:${g.game_id}`}>
                  <td className="whitespace-nowrap px-2 py-1">{when(g.started_at)}</td>
                  <td className="px-2 py-1">{MODE[g.mode]}</td>
                  <td className="px-2 py-1">{g.players.join(", ")}</td>
                  <td className="px-2 py-1">
                    <span
                      className={cn(
                        "rounded px-1.5 py-0.5 text-[10px] font-semibold",
                        STATUS[g.status].tone,
                      )}
                      title={g.reason ?? undefined}
                    >
                      {STATUS[g.status].label}
                    </span>
                  </td>
                  <td className="px-2 py-1">{minutes(g.started_at, g.ended_at)}</td>
                  <td className="px-2 py-1">{g.practice ? "Practice" : "Cash"}</td>
                </tr>
              ))}
            </Table>
          )}
        </>
      )}
    </div>
  );
}
