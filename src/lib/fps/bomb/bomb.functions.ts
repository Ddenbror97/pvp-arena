import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { requireLiveSession } from "@/integrations/supabase/live-session";

async function runtime() {
  const { workerEnv } = await import("@/lib/worker-env");
  const origin = workerEnv("FPS_RUNTIME_ORIGIN"),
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
 * Practice Bomb Defusal admission: the lobby picks a match (an open one, or a new one when every
 * match is full), then a one-minute ticket admits this signed-in user to that match's room. The
 * room assigns the slot. `exclude` lists matches that just refused this player as full.
 */
export const bombAdmission = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth, requireLiveSession])
  .validator((raw: unknown) =>
    z
      .object({
        exclude: z.array(z.string().uuid()).max(8).default([]),
        // The character skin wanted (character-skins.ts requestedSkin); worn only if allowed.
        skin: z.string().max(40).optional(),
        // Weapon skins wanted (skin-request.ts requestedWeaponSkins); used only if allowed.
        wskins: z.array(z.string().max(40)).max(8).optional(),
      })
      .parse(raw ?? {}),
  )
  .handler(async ({ data, context }) => {
    const r = await runtime();
    const sessionId = context.claims.session_id;
    const authExpiresAt = Number(context.claims.exp) * 1000;
    if (
      typeof sessionId !== "string" ||
      !Number.isSafeInteger(authExpiresAt) ||
      authExpiresAt <= Date.now()
    )
      throw new Error("SESSION_REVOKED");
    const joined = await fetch(`${r.origin}/internal/bomb/join?exclude=${data.exclude.join(",")}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${r.secret}`, "content-type": "application/json" },
      // A returning player goes back to their own match (a frozen one waits 90 s for them).
      body: JSON.stringify({ sub: context.userId }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!joined.ok) throw new Error("FPS_RUNTIME_UNAVAILABLE");
    const { matchId, map } = (await joined.json()) as { matchId?: unknown; map?: unknown };
    if (typeof matchId !== "string") throw new Error("FPS_RUNTIME_UNAVAILABLE");
    const { bombMapFor, isBombMapId } = await import("./maps");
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
    const { resolveCharacterSkin, resolveWeaponSkins, skinClaim, weaponSkinClaim } =
      await import("../skin.server");
    const [skin, wskins] = await Promise.all([
      resolveCharacterSkin(context.supabase, data.skin, "bomb"),
      resolveWeaponSkins(context.supabase, data.wskins),
    ]);
    const { signAdmission } = await import("../ticket");
    const ticket = await signAdmission(
      {
        v: 2,
        aud: "fps-bomb",
        ...skinClaim(skin),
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
      // The map the room plays (or, a new room, the one its id gives: bombMapFor): the page loads
      // it before the socket opens. The room's welcome stays authoritative.
      map: isBombMapId(map) ? map : bombMapFor(matchId),
      url: `${r.origin.replace(/^http/, "ws")}/bomb/${matchId}/socket?ticket=${encodeURIComponent(ticket)}`,
      expiresAt: Date.now() + 60_000,
      /** The skin the room will show this player in (the server's decision). */
      skin,
    };
  });
