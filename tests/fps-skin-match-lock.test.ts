import { expect, it } from "vitest";
import { build } from "esbuild";
import { Miniflare, convertV4MiniflareOptions } from "miniflare";
import { signAdmission } from "../src/lib/fps/ticket";
import type { CharacterSkinId } from "../src/lib/fps/character-skins";

const secret = "isolated-skin-lock-".repeat(3);
const origin = "https://casino.test";

type Frame = { type: string; players?: { name: string; bot: boolean; skin?: string }[] };

/**
 * A Locker change made during a match waits for the next match: the 5v5 room takes the skin
 * from the ticket when the player joins, and a reconnect with a new ticket (signed after the
 * player equipped another skin) keeps the one the match started with.
 */
it("keeps the skin a player joined the 5v5 match with across a reconnect", async () => {
  const bundled = await build({
    entryPoints: ["workers/fps/index.ts"],
    bundle: true,
    write: false,
    format: "esm",
    platform: "node",
    target: "es2022",
  });
  const mf = new Miniflare(
    convertV4MiniflareOptions({
      modules: true,
      script: bundled.outputFiles[0]!.text,
      compatibilityDate: "2026-10-26",
      compatibilityFlags: ["nodejs_compat"],
      durableObjects: {
        DUELS: { className: "DuelRoom", useSQLite: true },
        BOMB_ROOMS: { className: "BombRoom", useSQLite: true },
        BOMB_LOBBY: { className: "BombLobby", useSQLite: true },
      },
      bindings: {
        FPS_RUNTIME_SECRET: secret,
        SUPABASE_URL: "https://db.test",
        SUPABASE_SERVICE_ROLE_KEY: "test-only",
        ALLOWED_ORIGIN: origin,
      },
      outboundService: async (request) => {
        const body = (await request.json()) as {
          p_sessions?: { session_id: string; user_id: string }[];
        };
        return Response.json(
          (body.p_sessions ?? []).map((s) => ({
            sessionId: s.session_id,
            userId: s.user_id,
            active: true,
          })),
        );
      },
    }),
  );
  const sockets: WebSocket[] = [];
  try {
    await mf.ready;
    const lobby = await mf.dispatchFetch("https://runtime.test/internal/bomb/join", {
      method: "POST",
      headers: { Authorization: `Bearer ${secret}` },
    });
    expect(lobby.status).toBe(200);
    const { matchId } = (await lobby.json()) as { matchId: string };
    const user = crypto.randomUUID();
    const connect = async (skin: CharacterSkinId) => {
      const ticket = await signAdmission(
        {
          v: 2,
          aud: "fps-bomb",
          matchId,
          sub: user,
          sessionId: user,
          authExpiresAt: Date.now() + 3_600_000,
          role: "player",
          nonce: crypto.randomUUID(),
          exp: Date.now() + 60_000,
          name: "Skin tester",
          skin,
        },
        secret,
      );
      const response = await mf.dispatchFetch(
        `https://runtime.test/bomb/${matchId}/socket?ticket=${ticket}`,
        { headers: { Upgrade: "websocket", Origin: origin } },
      );
      expect(response.status).toBe(101);
      const socket = response.webSocket! as unknown as WebSocket;
      sockets.push(socket);
      const frames: Frame[] = [];
      socket.addEventListener("message", (e) => frames.push(JSON.parse(String(e.data))));
      (socket as WebSocket & { accept(): void }).accept();
      const deadline = Date.now() + 5000;
      while (Date.now() < deadline && !frames.some((f) => f.type === "bomb-snapshot"))
        await new Promise((r) => setTimeout(r, 20));
      const snapshot = frames.find((f) => f.type === "bomb-snapshot");
      expect(snapshot).toBeDefined();
      return snapshot!.players!.find((p) => !p.bot && p.name === "Skin tester")?.skin;
    };
    expect(await connect("shadow_operator")).toBe("shadow_operator");
    // Re-equipped mid-match, then reconnected: still the skin the match started with.
    expect(await connect("desert_raider")).toBe("shadow_operator");
  } finally {
    for (const s of sockets) s.close();
    await mf.dispose();
  }
}, 30_000);
