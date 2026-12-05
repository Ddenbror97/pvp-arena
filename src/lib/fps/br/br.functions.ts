import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireLiveSession } from "@/integrations/supabase/live-session";
import { battleRoyaleAccess } from "./access";

async function runtime() {
  const { workerEnv } = await import("@/lib/worker-env");
  // The battle royale's own Worker when one is deployed; otherwise the combined one.
  const origin = workerEnv("FPS_BR_RUNTIME_ORIGIN") || workerEnv("FPS_RUNTIME_ORIGIN"),
    secret = workerEnv("FPS_RUNTIME_SECRET");
  if (!origin || !secret || secret.length < 32) throw new Error("FPS_RUNTIME_UNAVAILABLE");
  const url = new URL(origin);
  if (
    url.protocol !== "https:" &&
    !(process.env["NODE_ENV"] !== "production" && ["localhost", "127.0.0.1"].includes(url.hostname))
  )
    throw new Error("INVALID_FPS_RUNTIME");
  if (url.username || url.password || url.search || url.hash || url.pathname !== "/")
    throw new Error("INVALID_FPS_RUNTIME");
  return { origin: url.origin, secret };
}

/**
 * Battle royale practice admission (as Bomb Defusal's): the lobby picks the fullest match still
 * boarding (or a new one), then a one-minute ticket admits this signed-in user to that room. The
 * room assigns the seat.
 */
export const brAdmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireLiveSession])
  // The character skin wanted (character-skins.ts requestedSkin); worn only if allowed.
  .validator((raw: unknown) =>
    z
      .object({
        skin: z.string().max(40).optional(),
        chute: z.string().max(40).optional(),
        pack: z.string().max(40).optional(),
        // Weapon skins wanted (skin-request.ts requestedWeaponSkins); used only if allowed.
        wskins: z.array(z.string().max(40)).max(8).optional(),
      })
      .parse(raw ?? {}),
  )
  .handler(async ({ data, context }) => {
    if (battleRoyaleAccess(context.userId) === "denied") throw new Error("BR_SIGN_IN_REQUIRED");
    const r = await runtime();
    const sessionId = context.claims.session_id;
    const authExpiresAt = Number(context.claims.exp) * 1000;
    if (
      typeof sessionId !== "string" ||
      !Number.isSafeInteger(authExpiresAt) ||
      authExpiresAt <= Date.now()
    )
      throw new Error("SESSION_REVOKED");
    const joined = await fetch(`${r.origin}/internal/br/join`, {
      method: "POST",
      headers: { Authorization: `Bearer ${r.secret}`, "content-type": "application/json" },
      // Returning players are sent back to their own running match (reconnect).
      body: JSON.stringify({ sub: context.userId }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!joined.ok) throw new Error("FPS_RUNTIME_UNAVAILABLE");
    const { matchId } = (await joined.json()) as { matchId?: unknown };
    if (typeof matchId !== "string") throw new Error("FPS_RUNTIME_UNAVAILABLE");
    // Display name: the profile username (never the e-mail address).
    const db = context.supabase as unknown as {
      from: (t: string) => {
        select: (c: string) => {
          eq: (
            k: string,
            v: string,
          ) => {
            maybeSingle: () => Promise<{
              data: { username?: string; avatar_url?: string | null } | null;
            }>;
          };
        };
      };
    };
    const profile = await db
      .from("profiles")
      .select("username,avatar_url")
      .eq("id", context.userId)
      .maybeSingle();
    const name =
      typeof profile.data?.username === "string" ? profile.data.username.slice(0, 20) : "Player";
    const {
      resolveCharacterSkin,
      skinClaim,
      resolveParachuteSkin,
      chuteClaim,
      resolveBackpackSkin,
      packClaim,
      resolveWeaponSkins,
      weaponSkinClaim,
    } = await import("../skin.server");
    const [skin, chute, wskins, pack] = await Promise.all([
      resolveCharacterSkin(context.supabase, (data as { skin?: string } | undefined)?.skin, "br"),
      resolveParachuteSkin(context.supabase, (data as { chute?: string } | undefined)?.chute),
      resolveWeaponSkins(context.supabase, (data as { wskins?: string[] } | undefined)?.wskins),
      resolveBackpackSkin(context.supabase, (data as { pack?: string } | undefined)?.pack),
    ]);
    const { signAdmission } = await import("../ticket");
    const ticket = await signAdmission(
      {
        v: 2,
        aud: "fps-br",
        ...skinClaim(skin),
        ...chuteClaim(chute),
        ...packClaim(pack),
        ...weaponSkinClaim(wskins),
        matchId,
        sub: context.userId,
        sessionId,
        authExpiresAt,
        role: "player",
        nonce: crypto.randomUUID(),
        exp: Math.min(Date.now() + 60_000, authExpiresAt),
        name,
        ...(typeof profile.data?.avatar_url === "string" && profile.data.avatar_url.length <= 2048
          ? { avatar: profile.data.avatar_url }
          : {}),
      },
      r.secret,
    );
    return {
      matchId,
      url: `${r.origin.replace(/^http/, "ws")}/br/${matchId}/socket?ticket=${encodeURIComponent(ticket)}`,
      expiresAt: Date.now() + 60_000,
      /** The skin the room will show this player in (the server's decision). */
      skin,
      /** The canopy they will fly (the server's decision). */
      chute,
      /** Their backpack skin, on whichever level they wear (the server's decision). */
      pack,
      /** Their Karambit's skin (null: the standard knife; others see it from their row). */
      knife: wskins.karambit ?? null,
    };
  });
