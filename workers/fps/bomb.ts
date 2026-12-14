import { LiveCalibration, type CalibrationRow } from "./calibration";
import { GamesPlayed } from "./games-played";
import { bombMapFor, pickBombMap, type BombMapId } from "../../src/lib/fps/bomb/maps";
import { createBombBots } from "../../src/lib/fps/bomb/bots";
import { validateBuy } from "../../src/lib/fps/buy";
import type { BuyItem } from "../../src/lib/fps/buy";
import {
  assignSlot,
  buyBombPrimary,
  equipDefuseKit,
  createBombMatch,
  joinGroup,
  resumeBombMatch,
  startBombMatch,
  stepBombMatch,
  validateBombInput,
} from "../../src/lib/fps/bomb/match";
import { abandonMs, Liveness, logLifecycle, SILENT_CLOSE, silentMs } from "./lifecycle";
import {
  BOMB_RULES,
  SLOT_COUNT,
  type BombEvent,
  type BombInput,
  type BombMatchState,
} from "../../src/lib/fps/bomb/rules";
import { BombReveal, bombViewFor } from "../../src/lib/fps/bomb/snapshot";
import { ConnectionTiming, SNAPSHOT_INTERVAL_MS, REMOTE_DELAY_MS } from "../../src/lib/fps/network";
import { TICK_MS } from "../../src/lib/fps/simulation";
import { PlayerPoseHistory } from "./lag-compensation";
import { sessionReader, type SessionIdentity } from "./session-auth";
import { evidenceRow, submitEvidence, TamperCounts } from "./anticheat";
import type { Env } from "./index";

/** Footsteps carry about this far on the 5v5 maps (m): the aim analysis never counts a hidden
 * enemy within it as followed blind. */
const STEP_EARSHOT_M = 22;
import { RoomTelemetry } from "./room-telemetry";
import { AimWatch, logAimReport, type WatchPlayer } from "../../src/lib/fps/anticheat/aim-watch";
import { canSee } from "../../src/lib/fps/bomb/visibility";
import { gameMapOf } from "../../src/lib/fps/bomb/maps";
import { LOBBY_HEARTBEAT_MS, MatchLobby } from "./lobby";
import {
  RESTRICTED_CLOSE,
  SESSION_CHECK_MS,
  UUID,
  admit,
  json,
  pongId,
  sanitizeName,
  sweepSessions,
  withinRate,
} from "./room-kit";

/**
 * Practice Bomb Defusal (5v5) on Sandgate: no money, no ledger, no database rows. Each match is
 * one BombRoom (isolated state, bots in the room); the single BombLobby routes a joining player to
 * a room with a free bot slot, or to a new match id when every room is full. Rooms decide slots
 * themselves (a stale lobby view can only cost a retry, never a duplicate or a wrong team).
 */

const BOT_NAMES = [
  "Hawk",
  "Viper",
  "Nomad",
  "Atlas",
  "Rook",
  "Sable",
  "Dune",
  "Flint",
  "Mako",
  "Onyx",
];
const botSlot = (slot: number) => ({
  id: `bot-${slot}`,
  name: `BOT ${BOT_NAMES[slot]!}`,
  bot: true,
});
// ------------------------------------------------------------------------------ lobby
/**
 * The 5v5 lobby: the shared match lobby (lobby.ts) with ten seats a match. It remembers who plays
 * where (2026-12-09), so a player who drops out goes back to their own match: the last player of
 * a match finds it frozen and waiting for them (lifecycle.ts), with their own slot.
 */
export class BombLobby extends MatchLobby {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env.FPS_RUNTIME_SECRET, { capacity: SLOT_COUNT, members: true });
  }
}

// ------------------------------------------------------------------------------ room
type Attachment = SessionIdentity & {
  slot: number;
  connectionId: string;
  window: number;
  count: number;
  seq: number;
  spectate: number | null;
};

/** Longest per-player input backlog (8 ticks, as the 1v1 room: a client frame hitch of up to ~260 ms loses no movement). */
const MAX_INPUT_BACKLOG = 8;

/** Uniform [0, 1) from the platform's CSPRNG (the map draw, as in the 1v1 rotation). */
const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;

export class BombRoom {
  private state: BombMatchState | null = null;
  private matchId = "";
  /** The room's health numbers (room-telemetry.ts). */
  private stats = new RoomTelemetry("bomb");
  private bots = createBombBots();
  private reveal = new BombReveal();
  /**
   * Per-slot input queues. Clients send one input per 34 ms step; the room ticks at 33.3 ms, so a
   * tick can see zero or two arrivals. One input is applied per tick (bursts cannot add movement
   * time); a backlog beyond MAX_INPUT_BACKLOG drops the oldest so latency stays bounded.
   */
  /** Pending spawn purchases per slot (B menu), applied at the next tick. */
  /** Buys per slot this tick, in order (a primary and the Deagle can land together). */
  private buys = new Map<number, BuyItem[]>();
  private queues = new Map<
    number,
    Array<{ input: BombInput; receivedAt: number; connectionId: string }>
  >();
  private timing = new Map<string, ConnectionTiming>();
  private history = new PlayerPoseHistory<number>();
  private unsent: BombEvent[] = [];
  private eventId = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastSnapshot = 0;
  private lastSessionCheck = 0;
  private checkingSessions = false;
  /**
   * When the last player left (lifecycle.ts): the match is frozen (no timer: no bots, no steps,
   * no snapshots) and kept for them until `teardown` fires; their slot stays theirs (`reserved`)
   * instead of going to a bot. Null while the match runs.
   */
  private frozenAt: number | null = null;
  private reserved: { sub: string; slot: number } | null = null;
  private teardown: ReturnType<typeof setTimeout> | null = null;
  /** The match being destroyed (close): a join waits for it, then starts a new match. */
  private closing: Promise<void> | null = null;
  /** Dead sockets (lifecycle.ts): when each connection last spoke and was last pinged. */
  private liveness = new Liveness();
  private livenessAt = 0;
  private readSessions: ReturnType<typeof sessionReader>;
  private busy = false;

  constructor(
    private ctx: DurableObjectState,
    private env: Env,
  ) {
    this.readSessions = sessionReader(env);
  }

  /**
   * Anti-cheat aim analysis (anticheat/aim-watch.ts): each human against the other side, with
   * the room's own sight test (walls and smoke). Steps are heard across these maps, so no
   * enemy counts as "tracked blind" within STEP_EARSHOT_M.
   */
  private aim = new AimWatch();
  private calibration = new LiveCalibration();
  /**
   * Games played for the admin panel (games-played.ts). The room keeps its id from one match to
   * the next (the break), so each match gets its own key: a match is a game from its first
   * human; later joiners are added; it ends completed, or abandoned when the room closes first.
   */
  private games = new GamesPlayed("bomb");
  private gameKey = "";
  private logGame(humans: Iterable<string>) {
    if (!this.gameKey) return;
    this.games.begin(this.gameKey, this.matchId, true, humans);
    this.ctx.waitUntil(this.games.flush(this.env));
  }
  private endGame(outcome: "completed" | "abandoned", reason: string) {
    if (!this.games.game) return;
    this.games.end(outcome, reason);
    this.ctx.waitUntil(this.games.flush(this.env));
  }
  private checkpointAim(reason: CalibrationRow["reason"] = "periodic") {
    const state = this.state;
    if (!state || this.env.FPS_AC_EVIDENCE !== "1") return;
    const rows = [];
    for (const p of state.players) {
      if (!p || p.bot) continue;
      const row = evidenceRow(
        "bomb",
        this.matchId,
        p.id,
        this.aim.report(p.id, false),
        this.tamper.of(p.id),
      );
      if (row) rows.push(row);
    }
    this.calibration.capture(rows, reason, Date.now());
    this.ctx.waitUntil(this.calibration.flush(this.env));
  }
  private aimReported = false;
  /** Messages only a modified client sends, per user this match (anticheat.ts). */
  private tamper = new TamperCounts();
  private watchAim(state: BombMatchState, now: number) {
    if (state.phase === "completed" && this.aimReported) return;
    this.aimReported = false;
    if (!["live", "round-end", "completed"].includes(state.phase)) return;
    const map = gameMapOf(state);
    const smoke = { smokes: state.grenades?.smokes ?? [], now };
    const rows = new Map<string, (typeof state.players)[number]>();
    const row = (p: NonNullable<(typeof state.players)[number]>): WatchPlayer => {
      rows.set(p.id, p);
      return {
        id: p.id,
        yaw: p.yaw,
        pitch: p.pitch,
        x: p.x,
        y: p.y,
        z: p.z,
        alive: p.hp > 0,
        recoilPitch: p.recoilPitch ?? 0,
      };
    };
    const all = state.players.filter((p) => !!p).map((p) => row(p!));
    const watched = all.filter((w) => !rows.get(w.id)!.bot && w.alive);
    const enemy = (a: WatchPlayer, b: WatchPlayer) =>
      rows.get(a.id)!.group !== rows.get(b.id)!.group;
    if (watched.length)
      this.aim.observe(
        now,
        watched,
        all,
        // What the player was last sent (the snapshot's own answer, at most 100 ms old), else
        // the sight test: no second trace of every pair every tick (performance pass 2026-11-14).
        (a, b) =>
          enemy(a, b) &&
          (this.reveal.last(rows.get(a.id)!.slot, rows.get(b.id)!.slot, now) ??
            canSee(map, rows.get(a.id)!, rows.get(b.id)!, smoke)),
        (a, b) => !enemy(a, b) || (a.x - b.x) ** 2 + (a.z - b.z) ** 2 < STEP_EARSHOT_M ** 2,
      );
    for (const e of state.events) {
      if (e.type === "shot" && e.weapon !== "knife" && e.slot !== undefined)
        this.aim.shot(state.players[e.slot]!.id, now);
      else if (
        e.type === "hit" &&
        e.weapon !== "knife" &&
        e.slot !== undefined &&
        e.victim !== undefined
      )
        this.aim.hit(
          state.players[e.slot]!.id,
          state.players[e.victim]!.id,
          e.zone === "head",
          now,
        );
      if (e.type === "kill" && e.slot !== undefined && e.victim !== e.slot) {
        const killer = state.players[e.slot];
        if (killer && !killer.bot) this.calibration.kill(killer.id);
      }
    }
    if (this.calibration.due(Date.now())) this.checkpointAim(this.calibration.reason);
    if (state.phase === "completed") {
      if (!this.aimReported) {
        this.aimReported = true;
        const rows = [];
        for (const p of state.players)
          if (p && !p.bot) {
            const r = this.aim.report(p.id);
            if (r) logAimReport("bomb", this.matchId, p.id, r);
            const row = evidenceRow("bomb", this.matchId, p.id, r, this.tamper.of(p.id));
            if (row) rows.push(row);
          }
        this.checkpointAim("completed");
        this.calibration.finish();
        this.aim.forget();
        this.tamper.clear();
        this.ctx.waitUntil(submitEvidence(this.env, rows));
      }
      return;
    }
  }

  private sockets() {
    return this.ctx.getWebSockets().filter((s) => s.readyState === WebSocket.OPEN);
  }
  private humans() {
    return new Set(this.sockets().map((s) => (s.deserializeAttachment() as Attachment).slot));
  }
  /**
   * The map the next match here plays, decided in advance and told to the lobby, which hands it
   * out with the room's id: a joining page loads that map's scene and art before the socket
   * opens (as the 1v1 does from its ticket) instead of a black screen until the welcome. A new
   * room's first map follows from its id (bombMapFor), which the page can work out itself.
   */
  private nextMap: BombMapId | null = null;
  private upcomingMap() {
    return (this.nextMap ??= bombMapFor(this.matchId));
  }
  /** The map for the match being created now; the one after it is drawn at once. */
  private drawMap() {
    const map = this.upcomingMap();
    this.nextMap = pickBombMap(cryptoRandom);
    return map;
  }
  /** The finished match's break was reported (the lobby then hands out the next map). */
  private reportedEnd = false;

  /** When the lobby last heard from this room (it forgets rooms silent for five minutes). */
  private lastReport = 0;
  private async report() {
    this.lastReport = Date.now();
    const humans = this.state ? this.humans().size : -1;
    const map =
      this.state && this.state.phase !== "completed" ? this.state.mapId : this.upcomingMap();
    await this.env.BOMB_LOBBY.get(this.env.BOMB_LOBBY.idFromName("lobby"))
      .fetch("https://lobby/report", {
        method: "POST",
        headers: {
          authorization: `Bearer ${this.env.FPS_RUNTIME_SECRET}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ matchId: this.matchId, humans, ...(map ? { map } : {}) }),
      })
      .catch(() => {});
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const m = /^\/bomb\/([0-9a-f-]{36})\/socket$/.exec(url.pathname);
    if (!m || !UUID.test(m[1]!)) return json({ error: "NOT_FOUND" }, 404);
    const claims = await admit(
      url,
      m[1]!,
      "fps-bomb",
      this.env.FPS_RUNTIME_SECRET,
      this.readSessions,
      this.ctx.storage,
    );
    if (claims instanceof Response) return claims;
    // A match being destroyed (lifecycle.ts) is gone first: this join then starts a new one.
    if (this.closing) await this.closing;
    if (this.teardown) {
      clearTimeout(this.teardown);
      this.teardown = null;
    }
    this.matchId = m[1]!;
    const now = Date.now();
    if (this.state && this.frozenAt !== null) {
      // Someone joined the frozen match within the window: it goes on. The slot kept for its last
      // player is theirs again only if it is them; anyone else's arrival gives it to a bot.
      const kept = this.reserved;
      if (kept && kept.sub !== claims.sub) this.toBot(kept.slot, kept.sub);
      this.reserved = null;
      resumeBombMatch(this.state, now);
      this.bots = createBombBots();
      this.reveal = new BombReveal();
      logLifecycle("fps_match_resumed", {
        mode: "bomb",
        matchId: this.matchId,
        idleMs: now - this.frozenAt,
      });
      this.frozenAt = null;
    }
    if (!this.state || this.state.phase === "completed") {
      this.state = createBombMatch(
        Array.from({ length: SLOT_COUNT }, (_, slot) => botSlot(slot)),
        now,
        undefined,
        this.drawMap(),
      );
      this.reportedEnd = false;
      startBombMatch(this.state, now);
      this.bots = createBombBots();
      this.reveal = new BombReveal();
      this.gameKey = `${this.matchId}#${crypto.randomUUID()}`;
    }
    const state = this.state;
    // The same user reconnecting keeps their slot; the old socket is replaced.
    let slot = state.players.findIndex((p) => !p.bot && p.id === claims.sub);
    for (const old of this.ctx.getWebSockets()) {
      const a = old.deserializeAttachment() as Attachment;
      if (a.sub === claims.sub) old.close(4001, "Replaced by a new connection");
    }
    const joining = slot < 0;
    if (slot < 0) {
      // Take a bot's slot on the team with fewer humans (ties, such as the first player: random).
      const group = joinGroup(state);
      slot = state.players.findIndex((p) => p.bot && p.group === group);
      if (slot < 0) slot = state.players.findIndex((p) => p.bot);
      if (slot < 0) {
        this.armTeardown();
        return json({ error: "ROOM_FULL" }, 409);
      }
      assignSlot(state, slot, { id: claims.sub, name: sanitizeName(claims.name), bot: false });
      this.bots.release(slot);
    }
    // The first human makes this match a game played; anyone after joins it.
    this.logGame([claims.sub]);
    const avatar = claims.avatar;
    if (typeof avatar === "string" && avatar.length <= 2048) state.players[slot]!.avatar = avatar;
    else delete state.players[slot]!.avatar;
    // The character skin from the signed ticket (verifyAdmission keeps only known ids), taken
    // when the player joins this match. A reconnect keeps it: a Locker change made during the
    // match waits for the next one.
    if (joining) {
      if (claims.skin) state.players[slot]!.skin = claims.skin;
      else delete state.players[slot]!.skin;
    }
    // Weapon skins (verifyAdmission keeps only known skins on their gun): the Locker as it is
    // now, on every connect, so a skin equipped since the first join shows on coming back
    // (owner, 2026-12-02: "no skin on any weapon even that i bought all and equiped them").
    // Cosmetic and on your own guns only.
    if (claims.wskins) state.players[slot]!.wskins = claims.wskins;
    else delete state.players[slot]!.wskins;
    const pair = new WebSocketPair();
    const [client, server] = [pair[0], pair[1]];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      sub: claims.sub,
      sessionId: claims.sessionId,
      authExpiresAt: claims.authExpiresAt,
      slot,
      connectionId: claims.nonce,
      window: now,
      count: 0,
      seq: -1,
      spectate: null,
    } satisfies Attachment);
    this.queues.delete(slot);
    this.timing.set(claims.nonce, new ConnectionTiming());
    this.liveness.heard(claims.nonce, now);
    this.send(server, {
      v: 1,
      type: "welcome",
      mode: "bomb",
      matchId: this.matchId,
      slot,
      map: state.mapId,
    });
    // The joining view carries no events: they belong to ticks this player never saw.
    this.send(server, { ...bombViewFor(state, slot, null, this.reveal, now), events: [] });
    void this.report();
    if (!this.timer) this.timer = setInterval(() => void this.tick(), Math.ceil(TICK_MS));
    return new Response(null, { status: 101, webSocket: client });
  }

  webSocketMessage(socket: WebSocket, message: string | ArrayBuffer) {
    if (!this.state || typeof message !== "string" || message.length > 512) {
      if (this.state)
        this.tamper.note((socket.deserializeAttachment() as Attachment).sub, "oversize");
      socket.close(1009, "Invalid message");
      return;
    }
    const a = socket.deserializeAttachment() as Attachment;
    const now = Date.now();
    if (a.authExpiresAt <= now) {
      socket.close(1008, "Session expired");
      return;
    }
    if (!withinRate(a, now)) {
      socket.close(1008, "Input rate exceeded");
      return;
    }
    this.liveness.heard(a.connectionId, now);
    let raw: unknown;
    try {
      raw = JSON.parse(message);
    } catch {
      this.tamper.note(a.sub, "json");
      socket.close(1008, "Invalid JSON");
      return;
    }
    const data = raw as { v?: unknown; type?: unknown; slot?: unknown; id?: unknown };
    const pong = pongId(raw);
    if (pong !== null) {
      this.timing.get(a.connectionId)?.pong(pong, now);
      return;
    }
    if (data?.v === 1 && data.type === "spectate" && Object.keys(data).length === 3) {
      a.spectate = typeof data.slot === "number" && Number.isInteger(data.slot) ? data.slot : null;
      socket.serializeAttachment(a);
      return;
    }
    if (data?.v === 1 && data.type === "equip-kit" && Object.keys(data).length === 2) {
      const ok = equipDefuseKit(this.state, a.slot, now);
      this.send(socket, { v: 1, type: "equipment", ok });
      return;
    }
    const buy = validateBuy(raw);
    if (buy) {
      const queued = this.buys.get(a.slot) ?? [];
      if (queued.length < 4) queued.push(buy.item);
      this.buys.set(a.slot, queued);
      return;
    }
    const input = validateBombInput(raw);
    if (!input) {
      this.tamper.note(a.sub, "input");
      socket.close(1008, "Invalid input");
      return;
    }
    if (input.seq <= a.seq) return;
    a.seq = input.seq;
    socket.serializeAttachment(a);
    const queue = this.queues.get(a.slot) ?? [];
    queue.push({ input, receivedAt: now, connectionId: a.connectionId });
    while (queue.length > MAX_INPUT_BACKLOG) queue.shift();
    this.queues.set(a.slot, queue);
  }

  webSocketClose(socket: WebSocket, code?: number) {
    if (code !== undefined && socket.readyState !== WebSocket.CLOSED)
      socket.close(1000, "Connection closed");
    const a = socket.deserializeAttachment() as Attachment;
    this.timing.delete(a.connectionId);
    this.liveness.forget(a.connectionId);
    if (!this.state || this.frozenAt !== null || this.closing) return;
    // The slot goes back to a bot unless the same user is still connected elsewhere. The slot keeps
    // its life, team, bomb and score for the round (assignSlot never touches round state).
    const still = this.sockets().some(
      (s) => s !== socket && (s.deserializeAttachment() as Attachment).sub === a.sub,
    );
    const others = this.sockets().some((s) => s !== socket);
    if (!still && !this.state.players[a.slot]!.bot) {
      this.checkpointAim("leave");
      // The last player's slot is kept for them while the match waits (lifecycle.ts).
      if (others || this.state.phase === "completed") this.toBot(a.slot, a.sub);
      else this.reserved = { sub: a.sub, slot: a.slot };
    }
    // The last player gone: the match stops now (lifecycle.ts), not after a minute of bots.
    if (!others) this.abandon(Date.now());
    else void this.report();
  }

  /** A human's slot goes to a bot (they left, or someone else came back to their frozen match). */
  private toBot(slot: number, sub: string) {
    if (!this.state || this.state.players[slot]?.bot) return;
    this.aim.forget(sub);
    this.tamper.forget(sub);
    this.calibration.forget(sub);
    assignSlot(this.state, slot, botSlot(slot));
    this.queues.delete(slot);
    this.reveal.forget(slot);
  }

  /**
   * The last player left (lifecycle.ts): the match is frozen (the timer is cleared, so nothing
   * steps: no bots, no physics, no snapshots) and kept ABANDON_MS for them. A finished match (the
   * break before the next) is destroyed at once.
   */
  private abandon(now: number) {
    const state = this.state;
    if (!state || this.closing || this.frozenAt !== null) return;
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    if (state.phase === "completed") {
      void this.close("completed");
      return;
    }
    this.frozenAt = now;
    this.queues.clear();
    this.buys.clear();
    this.unsent = [];
    this.armTeardown(now);
    void this.report();
  }

  /** The frozen match's teardown, at its deadline (ABANDON_MS after the last player left). */
  private armTeardown(now = Date.now()) {
    if (this.frozenAt === null || this.closing) return;
    if (this.teardown) clearTimeout(this.teardown);
    this.teardown = setTimeout(
      () => {
        this.teardown = null;
        if (this.frozenAt !== null && !this.sockets().length) void this.close("abandoned");
      },
      Math.max(0, this.frozenAt + abandonMs(this.env) - now),
    );
  }

  /**
   * Destroy the match and everything the room holds for it: timers, state, bots, per-player maps,
   * the stored replay guards, and its place in the lobby (reported gone). A second call returns
   * the first one's promise.
   */
  private close(reason: string): Promise<void> {
    if (this.closing) return this.closing;
    const matchId = this.matchId;
    const idleMs = this.frozenAt === null ? undefined : Date.now() - this.frozenAt;
    const had = this.state !== null;
    // A match still being played when its room closes was left (finished ones ended above).
    this.endGame(this.state?.phase === "completed" ? "completed" : "abandoned", reason);
    this.gameKey = "";
    this.closing = (async () => {
      if (this.timer) clearInterval(this.timer);
      if (this.teardown) clearTimeout(this.teardown);
      this.timer = this.teardown = null;
      this.frozenAt = null;
      this.reserved = null;
      this.state = null;
      this.queues.clear();
      this.buys.clear();
      this.timing.clear();
      this.unsent = [];
      this.bots = createBombBots();
      this.reveal = new BombReveal();
      this.history = new PlayerPoseHistory<number>();
      this.aim.forget();
      this.tamper.clear();
      // The replay guards of every ticket this room admitted: they piled up for good before.
      await this.ctx.storage.deleteAll();
      if (had) logLifecycle("fps_match_closed", { mode: "bomb", matchId, reason, idleMs });
      await this.report();
    })().finally(() => {
      this.closing = null;
    });
    return this.closing;
  }
  webSocketError(socket: WebSocket) {
    socket.close(1011, "Connection failed");
    this.webSocketClose(socket);
  }

  private send(socket: WebSocket, value: unknown) {
    try {
      if (socket.readyState === WebSocket.OPEN) {
        const text = typeof value === "string" ? value : JSON.stringify(value);
        socket.send(text);
        this.stats.sent(text.length);
      }
    } catch {
      socket.close(1011, "Connection lost");
    }
  }

  private async tick() {
    if (this.busy) this.stats.skip();
    if (this.busy || !this.state) return;
    this.busy = true;
    const started = Date.now();
    try {
      const now = started;
      const state = this.state;
      const sockets = this.sockets();
      // Database/network waits must never hold the room's simulation lock.
      // Admission and per-message expiry remain strict; periodic revocation uses
      // the same cadence and closes revoked sockets when the read completes.
      if (
        !this.checkingSessions &&
        now - this.lastSessionCheck > SESSION_CHECK_MS &&
        sockets.length
      ) {
        this.lastSessionCheck = now;
        this.checkingSessions = true;
        this.ctx.waitUntil(
          sweepSessions<Attachment>(sockets, this.readSessions, (s, restricted) => {
            if (restricted) s.close(RESTRICTED_CLOSE, "Account restricted");
            else s.close(1008, "Session revoked");
            this.webSocketClose(s);
          })
            .catch(() => {})
            .finally(() => {
              this.checkingSessions = false;
            }),
        );
      }
      // Never a step without a player (lifecycle.ts): normally the last close froze the match.
      if (!sockets.length) {
        this.abandon(now);
        return;
      }
      // Dead sockets (lifecycle.ts), checked once a second: closed and handled as a disconnect.
      if (now - this.livenessAt >= 1000) {
        this.livenessAt = now;
        const silence = silentMs(this.env);
        for (const s of sockets) {
          const a = s.deserializeAttachment() as Attachment;
          if (!this.liveness.silent(a.connectionId, now, silence)) continue;
          s.close(SILENT_CLOSE, "Connection timed out");
          this.webSocketClose(s);
        }
        if (!this.state || this.frozenAt !== null || this.closing) return;
      }
      if (now - this.lastReport > LOBBY_HEARTBEAT_MS) void this.report();
      // Spawn purchases (B menu); the window and spawn radius are the simulation's rules.
      for (const [slot, items] of this.buys)
        if (!state.players[slot]!.bot)
          for (const item of items) buyBombPrimary(state, slot, item, now);
      this.buys.clear();
      const inputs: Record<number, BombInput> = { ...this.bots.inputs(state, now) };
      const accepted = new Map<
        number,
        { input: BombInput; receivedAt: number; connectionId: string }
      >();
      for (const [slot, queue] of this.queues) {
        let command = queue.shift();
        // A backlog left by a network burst drains only 2 % a tick by the clocks' difference
        // (up to 13 s at eight deep), and every shot waits behind it: while more than one
        // input waits, a tick skips one that only repeats held movement (netcode audit
        // 2026-11-11, as the battle royale's queue). Never a trigger, jump, reload or use.
        if (command && queue.length > 1 && repeatsMovement(command.input, queue[0]!.input))
          command = queue.shift();
        if (command && !state.players[slot]!.bot) {
          inputs[slot] = command.input;
          accepted.set(slot, command);
        }
      }
      const tick = state.tick;
      stepBombMatch(state, inputs, now, (shooter, target) => {
        const command = accepted.get(shooter);
        if (!command) return;
        const timing = this.timing.get(command.connectionId);
        if (!timing) return;
        return this.history.target(
          target,
          now,
          timing.lookbackFor(command.input.playbackMs),
          now - command.receivedAt,
        );
      });
      this.history.record(
        state.round,
        state.phase === "live",
        state.players.map((p) => [p.slot, p] as const),
        now,
      );
      // Events accumulate between snapshots (ticks are 33.3 ms, snapshots 34 ms: a snapshot can
      // span two ticks), each with an increasing id so clients present it once.
      if (state.tick !== tick) {
        this.watchAim(state, now);
        for (const e of state.events) this.unsent.push({ ...e, id: ++this.eventId });
      }
      // Snapshots: each human gets their own filtered view.
      if (now - this.lastSnapshot >= SNAPSHOT_INTERVAL_MS) {
        this.lastSnapshot = now;
        const tickEvents = state.events;
        state.events = this.unsent.slice(-64);
        for (const s of this.sockets()) {
          const a = s.deserializeAttachment() as Attachment;
          const timing = this.timing.get(a.connectionId);
          const ahead = Math.max(REMOTE_DELAY_MS, timing?.lookbackFor(REMOTE_DELAY_MS) ?? 0);
          this.send(s, bombViewFor(state, a.slot, a.spectate, this.reveal, now, ahead));
          const challenge = this.timing.get(a.connectionId)?.challenge(now);
          if (challenge) {
            this.send(s, { v: 1, type: "ping", id: challenge.id });
            this.liveness.pinged(a.connectionId, now);
          }
        }
        state.events = tickEvents;
        this.unsent = [];
      }
      // A finished match restarts after a short break for whoever is still here.
      if (state.phase === "completed" && now > state.server!.lastStepAt + BOMB_RULES.halftimeMs) {
        const humans = state.players
          .filter((p) => !p.bot)
          .map((p) => ({ id: p.id, name: p.name, bot: false, slot: p.slot }));
        const next = createBombMatch(
          Array.from(
            { length: SLOT_COUNT },
            (_, slot) => humans.find((h) => h.slot === slot) ?? botSlot(slot),
          ),
          now,
          undefined,
          // Like the 1v1 rotation: every new match draws its map (clients remount on `mapId`).
          this.drawMap(),
        );
        startBombMatch(next, now);
        this.state = next;
        this.bots = createBombBots();
        this.reportedEnd = false;
        this.gameKey = `${this.matchId}#${crypto.randomUUID()}`;
        if (humans.length) this.logGame(humans.map((h) => h.id));
        void this.report();
      } else if (state.phase === "completed" && !this.reportedEnd) {
        // The break: new joiners go to the next match, on its map.
        this.reportedEnd = true;
        this.endGame("completed", "completed");
        void this.report();
      }
    } finally {
      this.busy = false;
      this.stats.tick(Date.now() - started, 1);
      this.stats.flush(Date.now(), this.matchId, {
        sockets: this.ctx.getWebSockets().length,
        humans: this.state ? this.state.players.filter((p) => !p.bot).length : 0,
      });
    }
  }
}

/** `input` only continues what `next` also holds: skipping it loses one step of a burst. */
function repeatsMovement(input: BombInput, next: BombInput) {
  return (
    !input.fire &&
    !input.alt &&
    !input.reload &&
    !input.jump &&
    !input.use &&
    !input.combatOnly &&
    input.weapon === next.weapon &&
    input.nade === next.nade &&
    input.round === next.round
  );
}
