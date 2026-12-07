/**
 * Premium Skin Store (20261202040100_store_locker.sql), on the isolated pvp_test schema only.
 * TEST_DATABASE_URL refuses the production database; every balance here is a test balance
 * credited through the test ledger helpers. No real money moves.
 */
import postgres from "postgres";
import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applyTestSchema } from "./schema";
import { testDatabaseUrl } from "./test-url";
import { creditUserDeposit, migrateTestSchemaToReal } from "./money";
import { promoTestIp } from "./promo-client-ip";

const url = testDatabaseUrl();
const d = url ? describe : describe.skip;
const sql = url
  ? postgres(url, { max: 16, prepare: false, onnotice: () => {}, idle_timeout: 5 })
  : (null as never);

const PRICE = 999;
const sessions = new Map<string, string>();

type Result = {
  ok: boolean;
  code?: string;
  replay?: boolean;
  balance_cents?: number;
  skin?: string;
};

function claims(uid: string, session = sessions.get(uid)) {
  return JSON.stringify({
    role: "authenticated",
    sub: uid,
    session_id: session ?? randomUUID(),
    exp: Math.floor(Date.now() / 1000) + 3600,
  });
}

async function as<T>(
  uid: string | null,
  fn: (tx: postgres.TransactionSql) => Promise<T>,
  jwt = uid ? claims(uid) : "",
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`select set_config('test.uid', ${uid ?? ""}, true), set_config('request.jwt.claims', ${jwt}, true)`;
    return fn(tx);
  }) as Promise<T>;
}

const err = async (p: Promise<unknown>) => {
  try {
    await p;
    return "";
  } catch (e) {
    return String((e as Error).message);
  }
};

async function user(name = "buyer", cents = 0) {
  const id = randomUUID();
  const username = (name + id.replace(/-/g, "")).slice(0, 20);
  await sql`select pvp_test.ensure_profile(${username}, true) from (select set_config('test.uid', ${id}, true)) c`;
  const session = randomUUID();
  await sql`insert into pvp_test.test_auth_sessions (id, user_id) values (${session}::uuid, ${id}::uuid)`;
  sessions.set(id, session);
  if (cents > 0) await sql.begin((tx) => creditUserDeposit(tx, id, cents));
  return id;
}

async function admin() {
  const id = await user("adm");
  const deviceId = randomUUID();
  await sql`insert into pvp_test.user_roles (user_id, role) values (${id}::uuid, 'admin')`;
  await sql`insert into pvp_test.admin_devices (id, user_id, token_hash, verified_at)
    values (${deviceId}::uuid, ${id}::uuid, ${randomBytes(32).toString("hex")}, clock_timestamp())`;
  await sql`insert into pvp_test.admin_stepup (session_id, user_id, device_id)
    values (${sessions.get(id)!}::uuid, ${id}::uuid, ${deviceId}::uuid)`;
  return id;
}

const buy = (uid: string, product = "shadow_operator", key = randomUUID(), expected = PRICE) =>
  as(
    uid,
    (tx) => tx`select pvp_test.store_purchase(${product}, ${key}, ${expected}::bigint) r`,
  ).then((rows) => rows[0].r as Result);

const available = async (uid: string) =>
  Number(
    (
      await sql`select balance from pvp_test.wallet_accounts
        where owner_id = ${uid}::uuid and kind = 'user_available' and account_type = 'real'`
    )[0]?.balance ?? 0,
  );
const locked = async (uid: string) =>
  Number(
    (
      await sql`select balance from pvp_test.wallet_accounts
        where owner_id = ${uid}::uuid and kind = 'user_locked' and account_type = 'real'`
    )[0]?.balance ?? 0,
  );
const house = async () =>
  Number(
    (
      await sql`select coalesce(sum(balance), 0) b from pvp_test.wallet_accounts
        where owner_id is null and kind = 'house_revenue' and account_type = 'real'`
    )[0].b,
  );
const owns = async (uid: string, skin: string) =>
  Number(
    (
      await sql`select count(*)::int n from pvp_test.user_cosmetics o join pvp_test.cosmetics c on c.id = o.cosmetic_id
        where o.user_id = ${uid}::uuid and c.metadata->>'skin' = ${skin}`
    )[0].n,
  );
const purchases = async (uid: string) =>
  Number(
    (
      await sql`select count(*)::int n from pvp_test.store_purchases where user_id = ${uid}::uuid`
    )[0].n,
  );
const storeTx = async (uid: string) =>
  Number(
    (
      await sql`select count(*)::int n from pvp_test.ledger_transactions where user_id = ${uid}::uuid and kind = 'store_purchase'`
    )[0].n,
  );
const failures = async (uid: string, code: string) =>
  Number(
    (
      await sql`select count(*)::int n from pvp_test.store_purchase_failures where user_id = ${uid}::uuid and code = ${code}`
    )[0].n,
  );
const bucket = async (uid: string) =>
  (
    await sql`select eligible::bigint e, bonus::bigint b from pvp_test.withdraw_basis_bucket where user_id = ${uid}::uuid`
  )[0] as { e: string; b: string } | undefined;

/** Nothing moved: no charge, no ledger transaction, no ownership, no purchase row. */
async function untouched(uid: string, balance: number, skin = "shadow_operator") {
  expect(await available(uid)).toBe(balance);
  expect(await storeTx(uid)).toBe(0);
  expect(await purchases(uid)).toBe(0);
  expect(await owns(uid, skin)).toBe(0);
}

d("premium skin store (isolated schema)", () => {
  beforeAll(async () => {
    await applyTestSchema(sql);
    await migrateTestSchemaToReal(sql, { realPlay: true, live: true });
  }, 240000);
  afterAll(async () => {
    await sql.end();
  });

  describe("store purchase (USD ledger)", () => {
    it("buys a skin: one balanced ledger transaction, ownership, purchase record and audit", async () => {
      const u = await user("ok", 2000);
      const houseBefore = await house();
      const r = await buy(u);
      expect(r).toMatchObject({
        ok: true,
        replay: false,
        skin: "shadow_operator",
        balance_cents: 1001,
      });
      expect(await available(u)).toBe(1001);
      expect((await house()) - houseBefore).toBe(PRICE);
      expect(await owns(u, "shadow_operator")).toBe(1);
      const [tx] = await sql`select t.id, t.memo, t.kind::text kind, t.account_type,
        (select coalesce(sum(p.amount), 0)::bigint from pvp_test.ledger_postings p where p.tx_id = t.id) net,
        (select count(*)::int from pvp_test.ledger_postings p where p.tx_id = t.id) legs
      from pvp_test.ledger_transactions t where t.user_id = ${u}::uuid and t.kind = 'store_purchase'`;
      expect(tx).toMatchObject({
        memo: "Store Purchase — Shadow Operator",
        kind: "store_purchase",
        account_type: "real",
        legs: 2,
      });
      expect(Number(tx.net)).toBe(0);
      const [p] =
        await sql`select product_id, price_cents::int price, ledger_tx_id from pvp_test.store_purchases where user_id = ${u}::uuid`;
      expect(p).toMatchObject({ product_id: "shadow_operator", price: PRICE, ledger_tx_id: tx.id });
      const [a] =
        await sql`select count(*)::int n from pvp_test.audit_logs where actor_id = ${u}::uuid and action = 'store_purchase'`;
      expect(a.n).toBe(1);
      // The deposit-backed basis follows the wallet.
      expect(Number((await bucket(u))!.e)).toBe(1001);
    });

    it("charges each product its own catalog price ($15.99 premium skins)", async () => {
      const u = await user("premium", 2000);
      expect(await buy(u, "azrael_death_stalker", randomUUID(), 999)).toEqual({
        ok: false,
        code: "PRICE_CHANGED",
      });
      expect(await buy(u, "the_enforcer", randomUUID(), 1599)).toMatchObject({
        ok: true,
        skin: "the_enforcer",
        balance_cents: 401,
      });
      expect(await buy(u, "azrael_death_stalker", randomUUID(), 1599)).toEqual({
        ok: false,
        code: "INSUFFICIENT_BALANCE",
      });
      expect(await available(u)).toBe(401);
      const [p] =
        await sql`select price_cents::int price, product_name from pvp_test.store_purchases
        where user_id = ${u}::uuid`;
      expect(p).toEqual({ price: 1599, product_name: "The Enforcer" });
    });

    it("buys with exactly $9.99 and leaves a zero balance", async () => {
      const u = await user("exact", PRICE);
      expect((await buy(u, "desert_raider")).ok).toBe(true);
      expect(await available(u)).toBe(0);
      expect(await owns(u, "desert_raider")).toBe(1);
    });

    it("refuses an insufficient balance without moving anything, and records the failure", async () => {
      const u = await user("poor", 998);
      expect(await buy(u)).toEqual({ ok: false, code: "INSUFFICIENT_BALANCE" });
      await untouched(u, 998);
      expect(await failures(u, "INSUFFICIENT_BALANCE")).toBe(1);
    });

    it("replays a duplicate request with the same key without a second charge", async () => {
      const u = await user("dup", 5000);
      const key = randomUUID();
      const first = await buy(u, "shadow_operator", key);
      const again = await buy(u, "shadow_operator", key);
      expect(first.ok && again.ok).toBe(true);
      expect(again.replay).toBe(true);
      expect(await available(u)).toBe(5000 - PRICE);
      expect(await storeTx(u)).toBe(1);
      // The same key for another product is a conflict, not a purchase.
      expect(await buy(u, "desert_raider", key)).toEqual({
        ok: false,
        code: "IDEMPOTENCY_CONFLICT",
      });
      expect(await available(u)).toBe(5000 - PRICE);
    });

    it("charges a double click once (two keys, same product, at the same time)", async () => {
      const u = await user("dbl", 5000);
      const results = await Promise.all([buy(u), buy(u), buy(u), buy(u)]);
      expect(results.filter((r) => r.ok)).toHaveLength(1);
      expect(results.filter((r) => r.code === "ALREADY_OWNED")).toHaveLength(3);
      expect(await available(u)).toBe(5000 - PRICE);
      expect(await storeTx(u)).toBe(1);
      expect(await owns(u, "shadow_operator")).toBe(1);
    });

    it("buys two different skins at the same time only when both are covered", async () => {
      const rich = await user("two", 2 * PRICE);
      const both = await Promise.all([buy(rich, "shadow_operator"), buy(rich, "desert_raider")]);
      expect(both.every((r) => r.ok)).toBe(true);
      expect(await available(rich)).toBe(0);

      const short = await user("one", 1500);
      const one = await Promise.all([buy(short, "shadow_operator"), buy(short, "desert_raider")]);
      expect(one.filter((r) => r.ok)).toHaveLength(1);
      expect(one.filter((r) => r.code === "INSUFFICIENT_BALANCE")).toHaveLength(1);
      expect(await available(short)).toBe(1500 - PRICE);
      expect(await storeTx(short)).toBe(1);
    });

    it("never overspends against another money path running at the same time", async () => {
      // The other path really spends on its own (so the race below is a real race).
      const solo = await user("solo", 1500);
      await as(
        solo,
        (tx) =>
          tx`select pvp_test.coinflip_create(1000, 'HEADS'::pvp_test.coin_side, ${randomUUID()}) r`,
      );
      expect(await available(solo)).toBe(500);
      expect(await buy(solo)).toEqual({ ok: false, code: "INSUFFICIENT_BALANCE" });
      for (let i = 0; i < 5; i++) {
        const u = await user("race", 1500);
        const [store, flip] = await Promise.all([
          buy(u).catch((e) => ({ ok: false, code: String(e.message) })),
          as(
            u,
            (tx) =>
              tx`select pvp_test.coinflip_create(1000, 'HEADS'::pvp_test.coin_side, ${randomUUID()}) r`,
          )
            .then(() => ({ ok: true }))
            .catch(() => ({ ok: false })),
        ]);
        const spent = (store.ok ? PRICE : 0) + (flip.ok ? 1000 : 0);
        expect(spent).toBeLessThanOrEqual(1500);
        expect(store.ok || flip.ok).toBe(true);
        expect(await available(u)).toBe(1500 - spent);
        expect(await available(u)).toBeGreaterThanOrEqual(0);
      }
    });

    it("refuses unknown, hidden, unavailable and release-blocked products", async () => {
      const u = await user("bad", 5000);
      expect(await buy(u, "no_such_skin")).toEqual({ ok: false, code: "PRODUCT_UNAVAILABLE" });
      expect(await buy(u, "../../etc")).toEqual({ ok: false, code: "PRODUCT_UNAVAILABLE" });
      await sql`update pvp_test.store_products set available = false where id = 'desert_raider'`;
      try {
        expect(await buy(u, "desert_raider")).toEqual({ ok: false, code: "PRODUCT_UNAVAILABLE" });
      } finally {
        await sql`update pvp_test.store_products set available = true where id = 'desert_raider'`;
      }
      // A release blocker (set by a migration) stops sales even on a shown, for-sale row.
      await sql`update pvp_test.store_products set available = false, release_blocker = 'TEST: blocked'
        where id = 'the_enforcer'`;
      try {
        expect(await buy(u, "the_enforcer")).toEqual({ ok: false, code: "PRODUCT_UNAVAILABLE" });
      } finally {
        await sql`update pvp_test.store_products set release_blocker = null, available = true
          where id = 'the_enforcer'`;
      }
      await sql`update pvp_test.store_products set visible = false, available = false where id = 'shadow_operator'`;
      try {
        expect(await buy(u, "shadow_operator")).toEqual({ ok: false, code: "PRODUCT_UNAVAILABLE" });
      } finally {
        await sql`update pvp_test.store_products set visible = true, available = true where id = 'shadow_operator'`;
      }
      await untouched(u, 5000, "desert_raider");
      expect(await owns(u, "the_enforcer")).toBe(0);
      expect(await owns(u, "shadow_operator")).toBe(0);
    });

    it("charges only the catalog price: a client price is refused, never used", async () => {
      const u = await user("cheat", 5000);
      for (const fake of [1, 0, -999, 998, 1000, 99900]) {
        expect(await buy(u, "shadow_operator", randomUUID(), fake)).toEqual({
          ok: false,
          code: "PRICE_CHANGED",
        });
      }
      await untouched(u, 5000);
      expect((await buy(u)).ok).toBe(true);
      expect(await available(u)).toBe(5000 - PRICE);
    });

    it("does not let a player grant ownership, change prices or edit records directly", async () => {
      const u = await user("hack", 5000);
      const [so] =
        await sql`select cosmetic_id from pvp_test.store_products where id = 'shadow_operator'`;
      for (const stmt of [
        `insert into pvp_test.user_cosmetics (user_id, cosmetic_id) values ('${u}', '${so.cosmetic_id}')`,
        `update pvp_test.store_products set price_cents = 1`,
        `select * from pvp_test.store_products`,
        `select * from pvp_test.store_purchases`,
        `insert into pvp_test.store_purchases (user_id, product_id, cosmetic_id, product_name, price_cents, asset, account_type, ledger_tx_id, idempotency_key)
        values ('${u}', 'shadow_operator', '${so.cosmetic_id}', 'x', 1, 'USD', 'real', gen_random_uuid(), 'abcdefgh')`,
        `update pvp_test.wallet_accounts set balance = balance + 100000 where owner_id = '${u}'`,
      ]) {
        const message = await err(
          sql.begin(async (tx) => {
            await tx`select set_config('test.uid', ${u}, true), set_config('request.jwt.claims', ${claims(u)}, true)`;
            await tx.unsafe("set local role authenticated");
            await tx.unsafe(stmt);
          }),
        );
        expect(message).toMatch(/permission denied/);
      }
      await untouched(u, 5000);
      // The Locker only equips what the player owns.
      expect(await err(as(u, (tx) => tx`select pvp_test.locker_equip('shadow_operator')`))).toMatch(
        /NOT_OWNED/,
      );
      expect(await err(as(u, (tx) => tx`select pvp_test.locker_equip('golden_god')`))).toMatch(
        /NOT_FOUND/,
      );
      // Purchase records cannot be rewritten even by the owner role.
      const ok = await user("rec", 2000);
      expect((await buy(ok)).ok).toBe(true);
      expect(
        await err(
          sql`update pvp_test.store_purchases set price_cents = 1 where user_id = ${ok}::uuid`,
        ),
      ).toMatch(/STORE_PURCHASE_IMMUTABLE/);
      expect(
        await err(sql`delete from pvp_test.store_purchases where user_id = ${ok}::uuid`),
      ).toMatch(/STORE_PURCHASE_IMMUTABLE/);
    });

    it("refuses unauthenticated callers and expired or revoked sessions", async () => {
      const u = await user("sess", 5000);
      expect(
        await err(
          as(
            null,
            (tx) => tx`select pvp_test.store_purchase('shadow_operator', ${randomUUID()}, 999)`,
          ),
        ),
      ).toMatch(/AUTH_REQUIRED/);
      const [priv] = await sql`select
      has_function_privilege('anon', 'pvp_test.store_purchase(text,text,bigint)', 'execute') anon,
      has_function_privilege('authenticated', 'pvp_test.store_purchase(text,text,bigint)', 'execute') authed,
      has_function_privilege('anon', 'pvp_test.locker_equip(text)', 'execute') anon_equip,
      has_function_privilege('authenticated', 'pvp_test.store_admin_update(text,jsonb)', 'execute') admin_rpc,
      has_function_privilege('authenticated', 'pvp_test._store_spendable(uuid,text,text)', 'execute') helper,
      has_function_privilege('authenticated', 'pvp_test._store_fail(uuid,text,text,text,bigint,text)', 'execute') fail_helper`;
      expect(priv).toEqual({
        anon: false,
        authed: true,
        anon_equip: false,
        admin_rpc: true,
        helper: false,
        fail_helper: false,
      });
      // A token without a live session (service tooling, forged claims).
      expect(
        await err(
          as(
            u,
            (tx) => tx`select pvp_test.store_purchase('shadow_operator', ${randomUUID()}, 999)`,
            "",
          ),
        ),
      ).toMatch(/LIVE_SESSION_REQUIRED/);
      expect(
        await err(
          as(
            u,
            (tx) => tx`select pvp_test.store_purchase('shadow_operator', ${randomUUID()}, 999)`,
            claims(u, randomUUID()),
          ),
        ),
      ).toMatch(/SESSION/);
      // Expired session.
      await sql`update pvp_test.test_auth_sessions set not_after = now() - interval '1 second' where id = ${sessions.get(u)!}::uuid`;
      expect(await err(buy(u))).toMatch(/SESSION/);
      await untouched(u, 5000);
      await sql`update pvp_test.test_auth_sessions set not_after = null where id = ${sessions.get(u)!}::uuid`;
      expect((await buy(u)).ok).toBe(true);
    });

    it("retries a refused purchase with the same key once the balance allows it", async () => {
      const u = await user("retry", 500);
      const key = randomUUID();
      expect(await buy(u, "shadow_operator", key)).toEqual({
        ok: false,
        code: "INSUFFICIENT_BALANCE",
      });
      await sql.begin((tx) => creditUserDeposit(tx, u, 1000));
      expect(await buy(u, "shadow_operator", key)).toMatchObject({ ok: true, replay: false });
      expect(await buy(u, "shadow_operator", key)).toMatchObject({ ok: true, replay: true });
      expect(await available(u)).toBe(1500 - PRICE);
    });

    it("rolls everything back when the ledger fails mid-purchase", async () => {
      const u = await user("ledgerfail", 5000);
      const houseBefore = await house();
      await sql.unsafe(`
      create or replace function pvp_test._test_fail_store_posting() returns trigger language plpgsql as $$
      begin
        if exists (select 1 from pvp_test.ledger_transactions t where t.id = new.tx_id and t.kind = 'store_purchase'
                   and t.user_id = '${u}'::uuid) and new.amount > 0 then
          raise exception 'TEST_LEDGER_DOWN';
        end if;
        return new;
      end $$;
      create trigger test_fail_store_posting before insert on pvp_test.ledger_postings
        for each row execute function pvp_test._test_fail_store_posting();`);
      try {
        expect(await buy(u)).toEqual({ ok: false, code: "PURCHASE_FAILED" });
      } finally {
        await sql.unsafe(`drop trigger test_fail_store_posting on pvp_test.ledger_postings;
        drop function pvp_test._test_fail_store_posting();`);
      }
      await untouched(u, 5000);
      expect(await house()).toBe(houseBefore);
      expect(await failures(u, "PURCHASE_FAILED")).toBe(1);
      expect(Number((await bucket(u))!.e)).toBe(5000);
      expect((await buy(u)).ok).toBe(true);
    });

    it("rolls everything back when granting ownership fails", async () => {
      const u = await user("ownfail", 5000);
      const houseBefore = await house();
      await sql.unsafe(`
      create or replace function pvp_test._test_fail_grant() returns trigger language plpgsql as $$
      begin
        if new.user_id = '${u}'::uuid then raise exception 'TEST_GRANT_DOWN'; end if;
        return new;
      end $$;
      create trigger test_fail_grant before insert on pvp_test.user_cosmetics
        for each row execute function pvp_test._test_fail_grant();`);
      try {
        expect(await buy(u)).toEqual({ ok: false, code: "PURCHASE_FAILED" });
      } finally {
        await sql.unsafe(
          `drop trigger test_fail_grant on pvp_test.user_cosmetics; drop function pvp_test._test_fail_grant();`,
        );
      }
      await untouched(u, 5000);
      expect(await house()).toBe(houseBefore);
      expect(Number((await bucket(u))!.e)).toBe(5000);
    });

    it("never spends locked funds (pending withdrawals, stakes in play)", async () => {
      const u = await user("locked", 1500);
      // A withdrawal hold moves $10.00 from available to locked.
      const [l] =
        await sql`select pvp_test._user_account(${u}::uuid, 'user_locked'::pvp_test.account_kind, 'USD', 'real') id`;
      const [a] =
        await sql`select pvp_test._user_account(${u}::uuid, 'user_available'::pvp_test.account_kind, 'USD', 'real') id`;
      await sql.begin(async (tx) => {
        const [t] =
          await tx`insert into pvp_test.ledger_transactions (kind, idempotency_key, account_type, user_id, memo)
        values ('withdrawal', ${"withdrawal:" + randomUUID() + ":hold"}, 'real', ${u}::uuid, 'Withdrawal hold') returning id`;
        await tx`select pvp_test._post(${t.id}::uuid, ${a.id}::uuid, -1000)`;
        await tx`select pvp_test._post(${t.id}::uuid, ${l.id}::uuid, 1000)`;
      });
      expect(await available(u)).toBe(500);
      expect(await locked(u)).toBe(1000);
      expect(await buy(u)).toEqual({ ok: false, code: "INSUFFICIENT_BALANCE" });
      expect(await locked(u)).toBe(1000);
      await untouched(u, 500);
    });

    it("lets promo credit buy items, spending deposit-backed cash first like a game stake", async () => {
      const u = await user("bonus", 500);
      const [ext] =
        await sql`select pvp_test._system_account('external_custody', 'USD', 'real') id`;
      const [a] =
        await sql`select pvp_test._user_account(${u}::uuid, 'user_available'::pvp_test.account_kind, 'USD', 'real') id`;
      await sql.begin(async (tx) => {
        const [t] =
          await tx`insert into pvp_test.ledger_transactions (kind, idempotency_key, account_type, user_id, memo)
        values ('promo_reward', ${randomUUID()}, 'real', ${u}::uuid, 'Test bonus') returning id`;
        await tx`select pvp_test._post(${t.id}::uuid, ${ext.id}::uuid, -2000)`;
        await tx`select pvp_test._post(${t.id}::uuid, ${a.id}::uuid, 2000)`;
      });
      expect(await available(u)).toBe(2500);
      // 20261202100000: 500 deposit-backed + 2000 promo. The 500 goes first, the rest is promo.
      expect(await buy(u)).toMatchObject({ ok: true, balance_cents: 2500 - PRICE });
      expect(await bucket(u)).toEqual({ e: "0", b: String(2500 - PRICE) });
      expect(await locked(u)).toBe(0);
    });

    it("lets a player with only promo credit buy, and never spends more than the balance", async () => {
      const u = await user("promoonly", 0);
      const [ext] =
        await sql`select pvp_test._system_account('external_custody', 'USD', 'real') id`;
      const [a] =
        await sql`select pvp_test._user_account(${u}::uuid, 'user_available'::pvp_test.account_kind, 'USD', 'real') id`;
      await sql.begin(async (tx) => {
        const [t] =
          await tx`insert into pvp_test.ledger_transactions (kind, idempotency_key, account_type, user_id, memo)
        values ('referral_reward', ${randomUUID()}, 'real', ${u}::uuid, 'Test referral credit') returning id`;
        await tx`select pvp_test._post(${t.id}::uuid, ${ext.id}::uuid, -1500)`;
        await tx`select pvp_test._post(${t.id}::uuid, ${a.id}::uuid, 1500)`;
      });
      expect(await buy(u)).toMatchObject({ ok: true, balance_cents: 1500 - PRICE });
      expect(await bucket(u)).toEqual({ e: "0", b: String(1500 - PRICE) });
      // 501 left: a $9.99 item is refused and nothing moves.
      expect(await buy(u, "desert_raider")).toEqual({ ok: false, code: "INSUFFICIENT_BALANCE" });
      expect(await available(u)).toBe(1500 - PRICE);
      expect(await storeTx(u)).toBe(1);
      expect(await owns(u, "desert_raider")).toBe(0);
    });

    it("spends a balance under promo playthrough, which keeps holding withdrawals", async () => {
      const adm = await admin();
      await as(
        adm,
        (tx) =>
          tx`select pvp_test.promo_admin_create('STORE200', 200::bigint, 5, null::timestamptz) r`,
      );
      const u = await user("promo", 900);
      const [c] = await sql`select pvp_test.promo_claim('STORE200') r
      from (select set_config('test.uid', ${u}, true), set_config('test.client_ip', ${promoTestIp(u)}, true),
                   set_config('request.headers', '', true)) c`;
      expect(c.r.ok).toBe(true);
      expect(await available(u)).toBe(1100);
      const before = (await sql`select pvp_test.promo_restricted_cents(${u}::uuid) r`)[0].r;
      expect(Number(before)).toBeGreaterThan(0);
      expect(await buy(u)).toMatchObject({ ok: true, balance_cents: 1100 - PRICE });
      // A purchase is not a wager: the playthrough still owed is unchanged.
      expect((await sql`select pvp_test.promo_restricted_cents(${u}::uuid) r`)[0].r).toBe(before);
      expect(await bucket(u)).toEqual({ e: "0", b: String(1100 - PRICE) });
    });

    it("keeps the partner-credit clawback lowering bonus next to the store branch", async () => {
      // 20261202060000: a partner_credit with a negative user_available posting (a clawback)
      // must reduce the bonus bucket, as production's live definition does.
      const u = await user("clawback", 1000);
      const bank = (
        await sql`select pvp_test._system_account('external_custody', 'USD', 'real') id`
      )[0].id as string;
      const avail = (
        await sql`select pvp_test._user_account(${u}::uuid, 'user_available'::pvp_test.account_kind, 'USD', 'real') id`
      )[0].id as string;
      const partnerTx = (cents: number) =>
        sql.begin(async (tx) => {
          const id = (
            await tx`insert into pvp_test.ledger_transactions (kind, idempotency_key, account_type, user_id)
              values ('partner_credit'::pvp_test.tx_kind, ${randomUUID()}, 'real', ${u}::uuid) returning id`
          )[0].id as string;
          await tx`select pvp_test._post(${id}::uuid, ${bank}::uuid, ${-cents}::bigint)`;
          await tx`select pvp_test._post(${id}::uuid, ${avail}::uuid, ${cents}::bigint)`;
        });
      await partnerTx(500);
      expect(await bucket(u)).toEqual({ e: "1000", b: "500" });
      await partnerTx(-300);
      expect(await bucket(u)).toEqual({ e: "1000", b: "200" });
      expect((await buy(u)).ok).toBe(true);
      expect(await bucket(u)).toEqual({ e: "1", b: "200" });
    });

    it("keeps the incremental withdraw basis equal to a full ledger replay", async () => {
      const snapshot = async () =>
        sql`select user_id::text, eligible::bigint e, bonus::bigint b, deposits::bigint dep
        from pvp_test.withdraw_basis_bucket order by user_id`;
      const before = await snapshot();
      await sql`select pvp_test._withdraw_basis_rebuild_full()`;
      expect(await snapshot()).toEqual(before);
    });

    it("pauses purchases when real-money play is switched off", async () => {
      const u = await user("paused", 5000);
      await sql`update pvp_test.crypto_settings set real_play_enabled = false`;
      try {
        expect(await buy(u)).toEqual({ ok: false, code: "STORE_PAUSED" });
      } finally {
        await sql`update pvp_test.crypto_settings set real_play_enabled = true`;
      }
      await untouched(u, 5000);
    });
  });

  describe("store catalog, locker and match skins", () => {
    it("shows only visible products to everyone, with ownership for the signed-in player", async () => {
      const anon = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`, ""))[0].r;
      expect(anon.signed_in).toBe(false);
      expect(anon.products.map((p: { id: string }) => p.id)).toEqual([
        "azrael_death_stalker",
        "the_enforcer",
        "shadow_operator",
        "desert_raider",
        "woodland_ghillie",
        "neon_maverick",
        // The outfits released 2026-12-03 to 2026-12-05 (20261203213500 to 20261205181000).
        "whiskey_rose",
        "mad_joker",
        "mad_queen",
        "the_champion",
        "the_undertaker",
        "battle_bunny",
        "officer_vice",
        "blackwater_raider",
        "purple_dominion",
        // Weapon skins (20261202090000), released at the owner's prices; the backpack skins
        // (20261205020000) sorted among them.
        "ak47_rainbow_overdrive",
        "molten_core_backpack",
        "cosmic_infinity_backpack",
        "m4_galaxy_rift",
        "awp_crimson_cosmos",
        "rgb_hyperdrive_backpack",
        "deagle_scarlet_nebula",
        "mp5_crystal_chrome",
        "spas12_cosmic_marble",
        // The Hunting Rifle's (20261202140000).
        "hunting_astral_gilt",
        // The Karambit's (20261202150000).
        "karambit_purple_haze",
        "karambit_galaxy_emerald",
        "karambit_emerald_dream",
      ]);
      expect(anon.products[4]).toMatchObject({ price_cents: 2499, available: true });
      // Released 2026-12-02 (20261202080000).
      expect(anon.products[5]).toMatchObject({
        kind: "character_skin",
        skin: "neon_maverick",
        price_cents: 1499,
        available: true,
        featured: false,
      });
      expect(anon.products[14]).toMatchObject({
        kind: "parachute_skin",
        skin: "purple_dominion",
        name: "Violet Descent",
        price_cents: 499,
        available: true,
        modes: ["br"],
      });
      expect(anon.products[0]).toMatchObject({
        price_cents: 1599,
        currency: "USD",
        available: true,
        featured: true,
        owned: false,
      });
      expect(anon.products[2]).toMatchObject({ id: "shadow_operator", price_cents: 999 });
      expect(anon.available_cents).toBeNull();
      const u = await user("cat", 3000);
      expect((await buy(u, "desert_raider")).ok).toBe(true);
      const mine = (await as(u, (tx) => tx`select pvp_test.store_catalog() r`))[0].r;
      expect(mine.owned_skins).toEqual(["desert_raider"]);
      expect(mine.products.find((p: { id: string }) => p.id === "desert_raider").owned).toBe(true);
      expect(mine).toMatchObject({
        available_cents: 3000 - PRICE,
        spendable_cents: 3000 - PRICE,
        equipped_skin: null,
      });
    });

    it("sells weapon skins at the owner's prices, equips one per gun and signs only owned ones", async () => {
      const anon = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`, ""))[0].r;
      const price = (id: string) =>
        anon.products.find((p: { id: string }) => p.id === id)?.price_cents;
      expect(
        [
          "ak47_rainbow_overdrive",
          "m4_galaxy_rift",
          "awp_crimson_cosmos",
          "deagle_scarlet_nebula",
          "mp5_crystal_chrome",
          "spas12_cosmic_marble",
          "hunting_astral_gilt",
          "karambit_purple_haze",
          "karambit_galaxy_emerald",
          "karambit_emerald_dream",
        ].map(price),
      ).toEqual([1299, 1299, 1499, 999, 999, 999, 999, 2999, 2999, 2999]);
      const signed = async (uid: string, requested: string[] | null = null) =>
        (await as(uid, (tx) => tx`select pvp_test.fps_weapon_skins(${requested}::text[]) r`))[0].r;
      const u = await user("guns", 5000);
      // Not owned: nothing to sign, nothing to equip.
      expect(await signed(u, ["awp_crimson_cosmos"])).toEqual({});
      expect(
        await err(as(u, (tx) => tx`select pvp_test.locker_equip_weapon('awp_crimson_cosmos')`)),
      ).toMatch(/NOT_OWNED/);
      expect(await buy(u, "awp_crimson_cosmos", randomUUID(), 1499)).toMatchObject({
        ok: true,
        price_cents: 1499,
      });
      expect(await buy(u, "ak47_rainbow_overdrive", randomUUID(), 1299)).toMatchObject({
        ok: true,
      });
      expect(await available(u)).toBe(5000 - 1499 - 1299);
      // Bought, not yet equipped: a request is honoured (owned), the equipped set is empty.
      expect(await signed(u)).toEqual({});
      expect(await signed(u, ["awp_crimson_cosmos"])).toEqual({ awp: "awp_crimson_cosmos" });
      expect(
        (await as(u, (tx) => tx`select pvp_test.locker_equip_weapon('awp_crimson_cosmos') r`))[0].r,
      ).toMatchObject({ equipped_weapon_skins: { awp: "awp_crimson_cosmos" } });
      await as(u, (tx) => tx`select pvp_test.locker_equip_weapon('ak47_rainbow_overdrive')`);
      expect(await signed(u)).toEqual({
        awp: "awp_crimson_cosmos",
        ak47: "ak47_rainbow_overdrive",
      });
      const mine = (await as(u, (tx) => tx`select pvp_test.store_catalog() r`))[0].r;
      expect(mine.owned_weapon_skins).toEqual(["awp_crimson_cosmos", "ak47_rainbow_overdrive"]);
      expect(mine.equipped_weapon_skins).toEqual({
        awp: "awp_crimson_cosmos",
        ak47: "ak47_rainbow_overdrive",
      });
      // Clearing one gun leaves the other.
      await as(u, (tx) => tx`select pvp_test.locker_equip_weapon('default:awp')`);
      expect(await signed(u)).toEqual({ ak47: "ak47_rainbow_overdrive" });
      expect(
        await err(as(u, (tx) => tx`select pvp_test.locker_equip_weapon('default:knife')`)),
      ).toMatch(/BAD_REQUEST/);
      // Someone else's request for a skin they do not own is ignored; an admin may test any.
      const v = await user("guns2", 0);
      expect(await signed(v, ["m4_galaxy_rift"])).toEqual({});
      expect(await signed(await admin(), ["m4_galaxy_rift"])).toEqual({ m4: "m4_galaxy_rift" });
      // The Hunting Rifle's skin (20261202140000): bought at $9.99, equipped on its own gun.
      const h = await user("hunt", 2000);
      expect(await buy(h, "hunting_astral_gilt", randomUUID(), 999)).toMatchObject({ ok: true });
      await as(h, (tx) => tx`select pvp_test.locker_equip_weapon('hunting_astral_gilt')`);
      expect(await signed(h)).toEqual({ hunting: "hunting_astral_gilt" });
      await as(h, (tx) => tx`select pvp_test.locker_equip_weapon('default:hunting')`);
      expect(await signed(h)).toEqual({});
      // A Karambit skin (20261202150000): $29.99, on the knife beside a gun's.
      const k = await user("knife", 4000);
      expect(await buy(k, "karambit_emerald_dream", randomUUID(), 2999)).toMatchObject({
        ok: true,
      });
      expect(await buy(k, "hunting_astral_gilt", randomUUID(), 999)).toMatchObject({ ok: true });
      await as(k, (tx) => tx`select pvp_test.locker_equip_weapon('karambit_emerald_dream')`);
      await as(k, (tx) => tx`select pvp_test.locker_equip_weapon('hunting_astral_gilt')`);
      expect(await signed(k)).toEqual({
        karambit: "karambit_emerald_dream",
        hunting: "hunting_astral_gilt",
      });
    });

    it("equips owned skins server-side, signs them into tickets, and honours the default", async () => {
      const u = await user("lock", 3000);
      expect((await buy(u)).ok).toBe(true);
      const skin = async (mode: string | null) =>
        (await as(u, (tx) => tx`select pvp_test.fps_character_skin(null, ${mode}) r`))[0].r as
          string | null;
      expect(await skin("duel")).toBeNull();
      expect(
        (await as(u, (tx) => tx`select pvp_test.locker_equip('shadow_operator') r`))[0].r,
      ).toMatchObject({
        equipped_skin: "shadow_operator",
      });
      expect(await skin("duel")).toBe("shadow_operator");
      expect(await skin("br")).toBe("shadow_operator");
      // A requested skin the player does not own falls back to the equipped one.
      expect(
        (await as(u, (tx) => tx`select pvp_test.fps_character_skin('desert_raider', 'bomb') r`))[0]
          .r,
      ).toBe("shadow_operator");
      await as(u, (tx) => tx`select pvp_test.locker_equip('default')`);
      expect(await skin("duel")).toBeNull();
      const [a] =
        await sql`select count(*)::int n from pvp_test.audit_logs where actor_id = ${u}::uuid and action = 'locker_skin_equipped'`;
      expect(a.n).toBe(2);
    });

    it("hides an unpublished canopy, and sells, equips and signs Violet Descent once released", async () => {
      const chute = async (uid: string, requested: string | null = null) =>
        (await as(uid, (tx) => tx`select pvp_test.fps_parachute_skin(${requested}) r`))[0].r as
          string | null;
      const u = await user("chute", 3000);
      // Unpublished (as 20261202070000 installed it): hidden, not for sale, not equippable;
      // admins may still test it.
      await sql`update pvp_test.store_products set visible = false, available = false where id = 'purple_dominion'`;
      await sql`update pvp_test.cosmetics set active = false where asset_key = 'chute:purple_dominion'`;
      try {
        const anon = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`, ""))[0].r;
        expect(anon.products.map((p: { id: string }) => p.id)).not.toContain("purple_dominion");
        expect(await buy(u, "purple_dominion", randomUUID(), 499)).toEqual({
          ok: false,
          code: "PRODUCT_UNAVAILABLE",
        });
        expect(await chute(u, "purple_dominion")).toBeNull();
        expect(
          await err(as(u, (tx) => tx`select pvp_test.locker_equip_parachute('purple_dominion')`)),
        ).toMatch(/NOT_FOUND/);
        expect(await chute(await admin(), "purple_dominion")).toBe("purple_dominion");
      } finally {
        await sql`update pvp_test.cosmetics set active = true where asset_key = 'chute:purple_dominion'`;
        await sql`update pvp_test.store_products set visible = true, available = true where id = 'purple_dominion'`;
      }
      // Released as Violet Descent (20261202080000): the old $9.99 is refused, bought at $4.99.
      {
        expect(await buy(u, "purple_dominion", randomUUID(), 999)).toEqual({
          ok: false,
          code: "PRICE_CHANGED",
        });
        expect(await buy(u, "purple_dominion", randomUUID(), 499)).toMatchObject({
          ok: true,
          price_cents: 499,
        });
        expect(await chute(u)).toBeNull();
        expect(
          (await as(u, (tx) => tx`select pvp_test.locker_equip_parachute('purple_dominion') r`))[0]
            .r,
        ).toMatchObject({ equipped_parachute: "purple_dominion" });
        expect(await chute(u)).toBe("purple_dominion");
        const mine = (await as(u, (tx) => tx`select pvp_test.store_catalog() r`))[0].r;
        expect(mine).toMatchObject({
          owned_parachutes: ["purple_dominion"],
          equipped_parachute: "purple_dominion",
          owned_skins: [],
          equipped_skin: null,
        });
        // The character skin slot is its own: a canopy is not an outfit.
        expect(
          await err(as(u, (tx) => tx`select pvp_test.locker_equip('purple_dominion')`)),
        ).toMatch(/NOT_FOUND/);
        await as(u, (tx) => tx`select pvp_test.locker_equip_parachute('default')`);
        expect(await chute(u)).toBeNull();
      }
    });

    it("sells the backpack skins at $9.99, one purchase for every pack level, hidden while unpublished", async () => {
      const pack = async (uid: string, requested: string | null = null) =>
        (await as(uid, (tx) => tx`select pvp_test.fps_backpack_skin(${requested}) r`))[0].r as
          string | null;
      const SKINS = ["molten_core", "cosmic_infinity", "rgb_hyperdrive"];
      // Released (20261205020000): all three for sale at $9.99, Backpack skins of the BR.
      const anon = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`, ""))[0].r;
      for (const id of SKINS)
        expect(anon.products.find((p: { id: string }) => p.id === `${id}_backpack`)).toMatchObject({
          kind: "backpack_skin",
          skin: id,
          price_cents: 999,
          available: true,
        });
      const u = await user("pack", 3000);
      // Unpublished (as 20261205010000 installed them): hidden, not for sale, not equippable;
      // admins may still test them.
      await sql`update pvp_test.store_products set visible = false, available = false where kind = 'backpack_skin'`;
      await sql`update pvp_test.cosmetics set active = false where type = 'backpack_skin'`;
      try {
        const hidden = (await as(null, (tx) => tx`select pvp_test.store_catalog() r`, ""))[0].r;
        for (const id of SKINS) {
          expect(hidden.products.map((p: { id: string }) => p.id)).not.toContain(`${id}_backpack`);
          expect(await buy(u, `${id}_backpack`, randomUUID(), 999)).toEqual({
            ok: false,
            code: "PRODUCT_UNAVAILABLE",
          });
          expect(await pack(u, id)).toBeNull();
          expect(
            await err(as(u, (tx) => tx`select pvp_test.locker_equip_backpack(${id})`)),
          ).toMatch(/NOT_FOUND/);
          expect(await pack(await admin(), id)).toBe(id);
        }
      } finally {
        await sql`update pvp_test.cosmetics set active = true where type = 'backpack_skin'`;
        await sql`update pvp_test.store_products set visible = true, available = true where kind = 'backpack_skin'`;
      }
      expect(await buy(u, "molten_core_backpack", randomUUID(), 999)).toMatchObject({
        ok: true,
        price_cents: 999,
      });
      // Bought once: no second product for another level, and buying again is refused.
      expect(await buy(u, "molten_core_backpack", randomUUID(), 999)).toMatchObject({
        ok: false,
        code: "ALREADY_OWNED",
      });
      expect(await pack(u)).toBeNull();
      expect(
        (await as(u, (tx) => tx`select pvp_test.locker_equip_backpack('molten_core') r`))[0].r,
      ).toMatchObject({ equipped_backpack: "molten_core" });
      expect(await pack(u)).toBe("molten_core");
      // A skin not owned is not signed even when asked for; the equipped one is.
      expect(await pack(u, "rgb_hyperdrive")).toBe("molten_core");
      const mine = (await as(u, (tx) => tx`select pvp_test.store_catalog() r`))[0].r;
      expect(mine).toMatchObject({
        owned_backpacks: ["molten_core"],
        equipped_backpack: "molten_core",
        owned_parachutes: [],
        owned_skins: [],
      });
      // Its own slot: a backpack is not an outfit or a canopy.
      expect(await err(as(u, (tx) => tx`select pvp_test.locker_equip('molten_core')`))).toMatch(
        /NOT_FOUND/,
      );
      await as(u, (tx) => tx`select pvp_test.locker_equip_backpack('default')`);
      expect(await pack(u)).toBeNull();
    });

    it("sells Neon Maverick at $14.99 and signs it into every mode", async () => {
      const u = await user("neon", 2000);
      expect(await buy(u, "neon_maverick", randomUUID(), 999)).toEqual({
        ok: false,
        code: "PRICE_CHANGED",
      });
      expect(await buy(u, "neon_maverick", randomUUID(), 1499)).toMatchObject({
        ok: true,
        skin: "neon_maverick",
        price_cents: 1499,
        balance_cents: 501,
      });
      await as(u, (tx) => tx`select pvp_test.locker_equip('neon_maverick')`);
      for (const mode of ["duel", "bomb", "br"])
        expect(
          (await as(u, (tx) => tx`select pvp_test.fps_character_skin(null, ${mode}) r`))[0].r,
        ).toBe("neon_maverick");
    });
  });

  describe("store admin", () => {
    const adminCall = <T>(uid: string, q: (tx: postgres.TransactionSql) => Promise<T>) =>
      as(uid, q);

    it("requires the admin role and step-up", async () => {
      const u = await user("nope");
      expect(await err(as(u, (tx) => tx`select pvp_test.store_admin_products()`))).toMatch(
        /FORBIDDEN/,
      );
      const half = await user("half");
      await sql`insert into pvp_test.user_roles (user_id, role) values (${half}::uuid, 'admin')`;
      expect(await err(as(half, (tx) => tx`select pvp_test.store_admin_products()`))).toMatch(
        /ADMIN_STEP_UP/,
      );
    });

    it("edits the catalog with validation and an audit trail, and cannot release a blocked product", async () => {
      const adm = await admin();
      const list = (await adminCall(adm, (tx) => tx`select pvp_test.store_admin_products() r`))[0]
        .r;
      expect(list.map((p: { id: string }) => p.id)).toEqual([
        "azrael_death_stalker",
        "the_enforcer",
        "shadow_operator",
        "desert_raider",
        "woodland_ghillie",
        "neon_maverick",
        "whiskey_rose",
        "mad_joker",
        "mad_queen",
        "the_champion",
        "the_undertaker",
        "battle_bunny",
        "officer_vice",
        "blackwater_raider",
        "purple_dominion",
        "ak47_rainbow_overdrive",
        "molten_core_backpack",
        "cosmic_infinity_backpack",
        "m4_galaxy_rift",
        "awp_crimson_cosmos",
        "rgb_hyperdrive_backpack",
        "deagle_scarlet_nebula",
        "mp5_crystal_chrome",
        "spas12_cosmic_marble",
        // The Hunting Rifle's (20261202140000).
        "hunting_astral_gilt",
        // The Karambit's (20261202150000).
        "karambit_purple_haze",
        "karambit_galaxy_emerald",
        "karambit_emerald_dream",
      ]);
      expect(list[4]).toMatchObject({ price_cents: 2499, available: true, release_blocker: null });
      // Both released 2026-12-02 (20261202080000).
      expect(list[5]).toMatchObject({
        kind: "character_skin",
        price_cents: 1499,
        visible: true,
        available: true,
        cosmetic_active: true,
      });
      expect(list[14]).toMatchObject({
        kind: "parachute_skin",
        name: "Violet Descent",
        price_cents: 499,
        visible: true,
        available: true,
        cosmetic_active: true,
      });
      const update = (id: string, patch: unknown) =>
        adminCall(
          adm,
          (tx) =>
            tx`select pvp_test.store_admin_update(${id}, ${sql.json(patch as never)}::jsonb) r`,
        ).then((r) => r[0].r);
      await sql`update pvp_test.store_products set available = false, release_blocker = 'TEST: blocked'
        where id = 'the_enforcer'`;
      try {
        expect(await err(update("the_enforcer", { available: true }))).toMatch(/RELEASE_BLOCKED/);
      } finally {
        await sql`update pvp_test.store_products set release_blocker = null, available = true
          where id = 'the_enforcer'`;
      }
      expect(await err(update("shadow_operator", { price_cents: 9.99 }))).toMatch(/BAD_PRICE/);
      expect(await err(update("shadow_operator", { price_cents: "999" }))).toMatch(/BAD_PRICE/);
      expect(await err(update("shadow_operator", { price_cents: 0 }))).toMatch(/BAD_PRICE/);
      expect(
        await err(update("shadow_operator", { preview: { card: "https://evil.example/x.webp" } })),
      ).toMatch(/BAD_PREVIEW/);
      expect(await err(update("shadow_operator", { owner: "x" }))).toMatch(/BAD_FIELD/);
      expect(await err(update("shadow_operator", { modes: ["duel", "duel"] }))).toMatch(
        /BAD_MODES/,
      );

      // A price change applies to the next purchase; a buyer who confirmed the old price is not charged.
      const u = await user("pc", 5000);
      expect((await update("shadow_operator", { price_cents: 1099 })).price_cents).toBe(1099);
      try {
        expect(await buy(u)).toEqual({ ok: false, code: "PRICE_CHANGED" });
        await untouched(u, 5000);
      } finally {
        await update("shadow_operator", { price_cents: 999 });
      }
      const [audit] = await sql`select count(*)::int n from pvp_test.audit_logs
      where actor_id = ${adm}::uuid and action = 'store_product_updated'`;
      expect(audit.n).toBe(2);

      // Modes are enforced on the match ticket.
      expect((await buy(u)).ok).toBe(true);
      await as(u, (tx) => tx`select pvp_test.locker_equip('shadow_operator')`);
      await update("shadow_operator", { modes: ["br"] });
      try {
        const modeSkin = async (mode: string) =>
          (await as(u, (tx) => tx`select pvp_test.fps_character_skin(null, ${mode}) r`))[0].r;
        expect(await modeSkin("duel")).toBeNull();
        expect(await modeSkin("br")).toBe("shadow_operator");
      } finally {
        await update("shadow_operator", { modes: ["duel", "bomb", "br"] });
      }
    });

    it("reports sales and reconciles them against the ledger", async () => {
      const adm = await admin();
      const r = (
        await adminCall(adm, (tx) => tx`select pvp_test.store_admin_report(null, null) r`)
      )[0].r;
      const [totals] = await sql`select count(*)::int n, coalesce(sum(price_cents), 0)::int rev,
        count(distinct user_id)::int buyers from pvp_test.store_purchases`;
      expect(r).toMatchObject({
        purchases: totals.n,
        revenue_cents: totals.rev,
        unique_purchasers: totals.buyers,
      });
      expect(r.reconciliation.ok).toBe(true);
      expect(r.failed).toBeGreaterThan(0);
      expect(r.failures_by_code.INSUFFICIENT_BALANCE).toBeGreaterThan(0);
      const so = r.by_product.find((p: { product: string }) => p.product === "shadow_operator");
      const [soRow] =
        await sql`select count(*)::int n from pvp_test.store_purchases where product_id = 'shadow_operator'`;
      expect(so.purchases).toBe(soRow.n);
      expect(r.recent[0]).toHaveProperty("ledger_tx_id");
    });
  });
});
