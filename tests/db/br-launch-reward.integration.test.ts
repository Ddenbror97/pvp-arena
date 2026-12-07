/**
 * Founder's Legacy launch reward (20261202160000_br_launch_reward_sakura_rogue.sql), on the
 * isolated pvp_test schema only: one battle royale win inside the window grants Sakura Rogue for
 * good; never twice, never outside the window, never sold.
 */
import postgres from "postgres";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyTestSchema } from "./schema";
import { testDatabaseUrl } from "./test-url";
import { migrateTestSchemaToReal } from "./money";

const url = testDatabaseUrl();
const d = url ? describe : describe.skip;
const sql = url
  ? postgres(url, { max: 8, prepare: false, onnotice: () => {}, idle_timeout: 5 })
  : (null as never);

const sessions = new Map<string, string>();
function claims(uid: string) {
  return JSON.stringify({
    role: "authenticated",
    sub: uid,
    session_id: sessions.get(uid) ?? randomUUID(),
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
}
async function as<T>(uid: string | null, fn: (tx: postgres.TransactionSql) => Promise<T>) {
  return sql.begin(async (tx) => {
    await tx`select set_config('test.uid', ${uid ?? ""}, true), set_config('request.jwt.claims', ${uid ? claims(uid) : ""}, true)`;
    return fn(tx);
  }) as Promise<T>;
}
async function user(name: string) {
  const id = randomUUID();
  const username = (name + id.replace(/-/g, "")).slice(0, 20);
  await sql`insert into pvp_test.test_auth_users (id) values (${id}::uuid) on conflict do nothing`;
  await sql`select pvp_test.ensure_profile(${username}, true) from (select set_config('test.uid', ${id}, true)) c`;
  const session = randomUUID();
  await sql`insert into pvp_test.test_auth_sessions (id, user_id) values (${session}::uuid, ${id}::uuid)`;
  sessions.set(id, session);
  return id;
}
/** The room's write for a finished match (as workers/fps/br.ts sends it). */
async function record(match: string, winner: string | null, humans: string[]) {
  const players = [
    ...humans.map((id, i) => ({
      seat: i,
      id,
      name: `P${i}`,
      bot: false,
      place: id === winner ? 1 : i + 2,
      kills: 1,
      damage: 100,
      survived_ms: 60_000,
    })),
    { seat: 90, id: "bot", name: "BOT", bot: true, place: 50, kills: 0, damage: 0, survived_ms: 1 },
  ];
  const result = { winnerUser: winner ?? "", winnerName: winner ? "Winner" : "BOT", players };
  return (await sql`select pvp_test.br_record_result(${match}::uuid, ${sql.json(result)}) r`)[0]
    .r as boolean;
}
const owns = async (uid: string) =>
  (
    await sql`select exists (select 1 from pvp_test.user_cosmetics u join pvp_test.cosmetics c
      on c.id = u.cosmetic_id where u.user_id = ${uid}::uuid and c.asset_key = 'skin:sakura_rogue') r`
  )[0].r as boolean;
const grants = async (uid: string) =>
  Number(
    (await sql`select count(*) n from pvp_test.reward_grants where user_id = ${uid}::uuid`)[0].n,
  );

d("battle royale launch reward: Sakura Rogue", () => {
  beforeAll(async () => {
    await applyTestSchema(sql);
    await migrateTestSchemaToReal(sql);
  }, 300_000);
  afterAll(async () => {
    await sql.end();
  });

  it("is set for Sunday 6 December 2026 (São Paulo) and runs 90 days", async () => {
    const [k] = await sql`select starts_at, ends_at, min_humans, active
      from pvp_test.reward_campaigns where id = 'br_launch_sakura_rogue'`;
    expect(new Date(k!.starts_at).toISOString()).toBe("2026-12-06T03:00:00.000Z");
    expect(new Date(k!.ends_at).toISOString()).toBe("2027-03-06T03:00:00.000Z");
    expect((+new Date(k!.ends_at) - +new Date(k!.starts_at)) / 86_400_000).toBe(90);
    expect(k!.min_humans).toBe(1);
    expect(k!.active).toBe(true);
  });

  it("grants nothing before the window opens", async () => {
    const u = await user("early");
    // A win recorded a day before the window opens is outside it. (The test set the clock by
    // the calendar, "today is before 6 December", and failed from the day the window opened.)
    await sql`update pvp_test.reward_campaigns set starts_at = now() + interval '1 day'
      where id = 'br_launch_sakura_rogue'`;
    expect(await record(randomUUID(), u, [u])).toBe(true);
    expect(await owns(u)).toBe(false);
  });

  it("grants the skin once for a win inside the window, idempotently", async () => {
    await sql`update pvp_test.reward_campaigns set starts_at = now() - interval '1 day',
      ends_at = now() + interval '89 days' where id = 'br_launch_sakura_rogue'`;
    const u = await user("winner"),
      other = await user("loser");
    const match = randomUUID();
    expect(await record(match, u, [u, other])).toBe(true);
    expect(await owns(u)).toBe(true);
    expect(await owns(other)).toBe(false);
    // The room retries the same write: nothing changes.
    expect(await record(match, u, [u, other])).toBe(false);
    // A second win: still one grant.
    expect(await record(randomUUID(), u, [u])).toBe(true);
    expect(await grants(u)).toBe(1);
    const view = (await as(u, (tx) => tx`select pvp_test.br_launch_reward() r`))[0]!.r;
    expect(view).toMatchObject({ skin: "sakura_rogue", earned: true, active: true });
    const other2 = await user("viewer");
    const theirs = (await as(other2, (tx) => tx`select pvp_test.br_launch_reward() r`))[0]!.r;
    expect(theirs.earned).toBe(false);
    // Owned for good: it can be worn, and the match ticket signs it.
    await as(u, (tx) => tx`select pvp_test.locker_equip('sakura_rogue')`);
    const worn = (await as(u, (tx) => tx`select pvp_test.fps_character_skin(null, 'br') r`))[0]!.r;
    expect(worn).toBe("sakura_rogue");
  });

  it("grants nothing for a match a bot won", async () => {
    const u = await user("botwin");
    expect(await record(randomUUID(), null, [u])).toBe(true);
    expect(await owns(u)).toBe(false);
  });

  it("is never sold: no store product, not buyable", async () => {
    const [n] = await sql`select count(*) n from pvp_test.store_products p
      join pvp_test.cosmetics c on c.id = p.cosmetic_id where c.asset_key = 'skin:sakura_rogue'`;
    expect(Number(n!.n)).toBe(0);
    const catalog = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`))[0]!.r;
    expect(catalog.products.some((p: { skin?: string }) => p.skin === "sakura_rogue")).toBe(false);
  });

  it("grants nothing once the window has closed, and keeps what was won", async () => {
    const early = await user("kept");
    await record(randomUUID(), early, [early]);
    expect(await owns(early)).toBe(true);
    await sql`update pvp_test.reward_campaigns set ends_at = now() - interval '1 second'
      where id = 'br_launch_sakura_rogue'`;
    const late = await user("late");
    expect(await record(randomUUID(), late, [late])).toBe(true);
    expect(await owns(late)).toBe(false);
    expect(await owns(early)).toBe(true);
  });
});
