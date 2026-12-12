import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SlottMatch } from "../../../src/components/slott/SlottMatch";
import type { SlotGameView, SlotSpin } from "../../../src/lib/slott/api";

const client = new QueryClient({
  defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false } },
});
const fixture = { client, resolveRequest: undefined as ((value: unknown) => void) | undefined };
Object.assign(window, { slotFixture: fixture });
const now = new Date().toISOString();
const game: SlotGameView = {
  id: 1,
  status: "ACTIVE",
  asset: "USDC",
  account_type: "REAL",
  creator_id: "host",
  opponent_id: "guest",
  creator: { username: "Host", avatar_url: null },
  opponent: { username: "Guest", avatar_url: null },
  stake: 100,
  p2p_pot: 200,
  bonus_total: 0,
  bonus_cap: 100,
  fee_bps: 500,
  base_spins: 12,
  max_spins: 24,
  spin_ms: 2400,
  turn_seconds: 3.5,
  protocol_version: "v1",
  server_seed_hash: "fixture",
  server_seed: null,
  next_spin: 1,
  score_a: 0,
  score_b: 0,
  turn_opens_at: now,
  turn_deadline: new Date(Date.now() + 60000).toISOString(),
  ends_at: null,
  created_at: now,
  expires_at: now,
  joined_at: now,
  completed_at: null,
  cancelled_at: null,
  cancel_reason: null,
  outcome: null,
  winner_id: null,
  fee_amount: null,
  payout_amount: null,
};
client.setQueryData(["slot", 1], game);
client.setQueryData(["slot-spins", 1], []);
client.setQueryData(["slot-bonus", 1], []);
function receive(count: number, completed = false) {
  const rows: SlotSpin[] = Array.from({ length: count }, (_, i) => ({
    game_id: 1,
    spin_no: i + 1,
    seat: i % 2 ? "B" : "A",
    player_id: i % 2 ? "guest" : "host",
    auto: false,
    grid: Array(20).fill(17) as number[],
    wild_count: 0,
    base_score: 0,
    line_score: (i + 1) * 20,
    score: (i + 1) * 20,
    lines: [{ line: 1, symbol: 17, count: 5, score: (i + 1) * 20 }],
    bonus_cents: 0,
    created_at: now,
    reveal_at: now,
  }));
  client.setQueryData(["slot-spins", 1], rows);
  client.setQueryData(["slot", 1], {
    ...game,
    next_spin: count + 1,
    status: completed ? "COMPLETED" : "ACTIVE",
    score_a: rows.filter((s) => s.seat === "A").reduce((n, s) => n + s.score, 0),
    score_b: rows.filter((s) => s.seat === "B").reduce((n, s) => n + s.score, 0),
    outcome: completed ? "WIN" : null,
    winner_id: completed ? "guest" : null,
    payout_amount: completed ? 190 : null,
  });
  fixture.resolveRequest?.({ data: rows.at(-1), error: null });
  fixture.resolveRequest = undefined;
}
Object.assign(window, { receiveSlotSpins: receive });
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <SlottMatch id={1} />
  </QueryClientProvider>,
);
