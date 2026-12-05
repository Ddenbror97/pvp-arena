import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { brResult, createBrMatch, seatHuman } from "@/lib/fps/br/match";
import type { WorldMeta } from "@/lib/fps/br/world";
import { TICK_MS } from "@/lib/fps/simulation";

const meta = JSON.parse(readFileSync("public/fps/br/world.v7.json", "utf8")) as WorldMeta;

describe("BR result rows", () => {
  // Production logs, 2026-11-30: br_result_not_recorded with HTTP 400 for every match. The
  // room's clock steps by TICK_MS (33.333…), so the survival times had fractions, and the
  // database's br_record_result reads survived_ms as a bigint and refused the whole result.
  it("sends whole numbers the database can store", () => {
    const state = createBrMatch(meta, 4, () => 0);
    const human = seatHuman(state, "00000000-0000-4000-8000-000000000001", "Driver")!;
    state.planeAt = 1000 * TICK_MS;
    state.phaseAt = 9001 * TICK_MS;
    state.seats[human]!.diedAt = 4321 * TICK_MS;
    state.seats[human]!.damage = 123.456;
    const r = brResult(state);
    for (const p of r.players)
      for (const v of [p.seat, p.place, p.kills, p.damage, p.survivedMs])
        expect(Number.isInteger(v), `${p.name}: ${v}`).toBe(true);
    expect(r.players[human]!.survivedMs).toBe(Math.round(3321 * TICK_MS));
  });
});
