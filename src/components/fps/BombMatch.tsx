import { MatchScoreHud } from "./MatchScoreHud";
import { FullscreenButton } from "./FullscreenButton";
import { SpectatorCard } from "./SpectatorCard";
import {
  defaultStrikeBinds,
  readStrikeBinds,
  saveStrikeBinds,
  strikeKey,
} from "@/lib/fps/key-bindings";
import { keyLabel } from "@/lib/fps/br/br-settings";
import { StrikeKeyBindings } from "./StrikeKeyBindings";
import { preparedBombMap, takeBombEntry } from "@/lib/fps/entry-preparation";
import { openMatchSocket } from "@/lib/fps/match-socket";
import { useEffect, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { Crosshair, Skull, Volume2, VolumeX, Wrench } from "lucide-react";
import { useAuth } from "@/lib/auth";
import { createCombatAudio, type CombatAudio } from "@/lib/fps/audio";
import { GrenadeHud } from "./GrenadeHud";
import { BombScoreboard } from "./BombScoreboard";
import { FeedWeaponIcon, HeldWeapon } from "./WeaponIcon";
import { feedWeapon, heldWeapon, type FeedWeapon } from "@/lib/fps/kill-feed";
import { GRENADE_NAMES } from "@/lib/fps/grenades/rules";
import { BOMB_RULES } from "@/lib/fps/bomb/rules";
import { soundMuted, subscribeSound, toggleSoundMuted } from "@/lib/sound";
import { bombAdmission } from "@/lib/fps/bomb/bomb.functions";
import type { BombArenaControls } from "@/lib/fps/bomb/bomb-renderer";
import type { BombView } from "@/lib/fps/bomb/snapshot";
import {
  aliveByTeam,
  beepInterval,
  clockText,
  myGroup,
  myPlayer,
  myTeam,
  objective,
  otherGroup,
  roundBanner,
  teamLabel,
} from "@/lib/fps/bomb/hud";
import {
  BOMB_LOADING_IMAGE,
  BOMB_LOADING_IMAGES,
  warmBombLoadingImage,
  warmBombMapImage,
} from "@/lib/fps/bomb/loading";
import { bombMap, isBombMapId, type BombMapId } from "@/lib/fps/bomb/maps";
import type { ArenaLoadProgress } from "@/lib/fps/loading";
import { ArenaLoadingScreen } from "./ArenaLoadingScreen";
import { BombMinimap } from "./BombMinimap";
import { minimapArrow } from "@/lib/fps/bomb/hud";
import { bombStepGain } from "@/lib/fps/bomb/footstep-gain";
import { GameSettings, StrikeCrosshair } from "./GameSettings";
import { LeaveConfirm } from "./LeaveConfirm";
import {
  DEFAULT_STRIKE_SETTINGS,
  readStrikeSettings,
  saveStrikeSettings,
} from "@/lib/fps/settings";
import { wantedSkin } from "@/lib/fps/skin-request";
import { BuyMenu } from "./BuyMenu";
import { buyBlocked, type BuyItem } from "@/lib/fps/buy";
import { bombBuyWindow } from "@/lib/fps/bomb/match";
import { primaryOf, type Primary } from "@/lib/fps/primary";
import { drawnGun } from "@/lib/fps/simulation";
import { distanceGain, hearingRange } from "@/lib/fps/spatial-audio";
import { claimArenaPointer, releaseArenaPointer } from "@/lib/fps/entry-capture";
import { useMatchLeaveGuard } from "@/lib/fps/match-guard";
import { NetworkWarning } from "./NetworkWarning";
import "./duel.css";
import "./bomb.css";
import "./sniper-scope.css";

type Kill = {
  id: number;
  killer: string;
  victim: string;
  headshot: boolean;
  mine: boolean;
  weapon: FeedWeapon;
  killerTeam?: string;
  victimTeam?: string;
};

// Browser only: the server branch keeps the renderer out of the site Worker (see BrMatch.tsx).
let rendererModule: Promise<typeof import("@/lib/fps/bomb/bomb-renderer")> | undefined;
const loadBombRenderer = () =>
  (rendererModule ??= (
    import.meta.env.SSR
      ? Promise.reject<never>(new Error("browser only"))
      : import("@/lib/fps/bomb/bomb-renderer")
  ).catch((e) => {
    rendererModule = undefined;
    throw e;
  }));

/** Practice Bomb Defusal: one 5v5 room (bots fill the empty slots), joined through the lobby. */
export function BombMatch() {
  const { userId } = useAuth();
  const admission = useServerFn(bombAdmission);
  const host = useRef<HTMLDivElement>(null),
    arena = useRef<BombArenaControls | null>(null),
    socket = useRef<WebSocket | null>(null),
    sound = useRef<CombatAudio | null>(null),
    latest = useRef<BombView | null>(null),
    serverOffset = useRef(0),
    spectateWanted = useRef<number | null>(null),
    /** Your minimap arrow, moved every frame from where the game draws you (BombMinimap). */
    minimapYou = useRef<SVGPathElement>(null);
  /** The match's map: from the room's welcome, and every snapshot (a new match may draw another). */
  const [mapId, setMapId] = useState<BombMapId | null>(() => preparedBombMap(userId));
  const [view, setView] = useState<BombView | null>(null),
    [connection, setConnection] = useState("Connecting"),
    /** Game data arriving late in bursts (match-socket.ts `unstable`; NetworkWarning). */
    [unstable, setUnstable] = useState(false),
    [error, setError] = useState<string | null>(null),
    /** Set when the server refused every connection: the loading screen's "Try again". */
    [retry, setRetry] = useState<(() => void) | null>(null),
    [retryLabel, setRetryLabel] = useState<string | undefined>(undefined),
    [arenaReady, setArenaReady] = useState(false),
    [locked, setLocked] = useState(false),
    [muted, setMuted] = useState(false),
    [desktop, setDesktop] = useState<boolean | null>(null),
    [tab, setTab] = useState(false),
    [kills, setKills] = useState<Kill[]>([]),
    [now, setNow] = useState(Date.now()),
    [progress, setProgress] = useState<ArenaLoadProgress>({
      value: 0,
      label: "Loading arena engine",
    });
  const [settings, setSettings] = useState(DEFAULT_STRIKE_SETTINGS),
    [settingsOpen, setSettingsOpen] = useState(false),
    [confirmLeave, setConfirmLeave] = useState(false);
  const [kitPending, setKitPending] = useState(false);
  const [kitError, setKitError] = useState<string | null>(null);
  const [keyBindings, setKeyBindings] = useState(defaultStrikeBinds);
  const keyBindingsRef = useRef(keyBindings);
  keyBindingsRef.current = keyBindings;
  useEffect(() => {
    setKeyBindings(readStrikeBinds());
  }, []);
  useEffect(() => {
    arena.current?.setKeyBindings(keyBindings);
    saveStrikeBinds(keyBindings);
  }, [keyBindings]);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const hadCaptured = useRef(false);
  const entryCaptureAttempted = useRef(false);
  /** Spawn buy menu (B). While it is open, releasing the mouse does not open the settings. */
  const [buyOpen, setBuyOpen] = useState(false);
  const buyOpenRef = useRef(false);

  useEffect(() => {
    warmBombLoadingImage();
    setSettings(readStrikeSettings());
  }, []);
  useEffect(() => {
    arena.current?.setSensitivity(settings.sensitivity);
    sound.current?.setVolume(settings.volume);
    sound.current?.setMix(settings.mix);
    saveStrikeSettings(settings);
  }, [settings]);
  useEffect(() => {
    const sync = () => setMuted(soundMuted());
    sync();
    const unsubscribe = subscribeSound(sync);
    return () => {
      unsubscribe();
    };
  }, []);
  useEffect(() => {
    sound.current?.setMuted(muted);
  }, [muted]);
  useEffect(() => {
    const d = matchMedia("(pointer:fine) and (hover:hover)");
    const f = () => setDesktop(d.matches);
    f();
    d.addEventListener("change", f);
    return () => d.removeEventListener("change", f);
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 100);
    return () => clearInterval(t);
  }, []);
  const chooseKit = () => {
    const v = latest.current;
    if (
      !v ||
      v.phase !== "freeze" ||
      v.players[v.you]?.team !== "police" ||
      v.self.hp <= 0 ||
      v.self.defuseKit ||
      socket.current?.readyState !== WebSocket.OPEN
    )
      return;
    setKitPending(true);
    setKitError(null);
    socket.current.send(JSON.stringify({ v: 1, type: "equip-kit" }));
  };
  useEffect(() => {
    setKitPending(false);
    setKitError(null);
  }, [view?.round, view?.phase]);
  // TAB: hold for the scoreboard (works while the mouse is captured).
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        strikeKey(e.code, keyBindingsRef.current) !== "Tab" ||
        document.querySelector(".strike-settings, .fps-leave-card") ||
        buyOpenRef.current
      )
        return;
      e.preventDefault();
      setTab(true);
    };
    const up = (e: KeyboardEvent) => {
      if (strikeKey(e.code, keyBindingsRef.current) === "Tab") setTab(false);
    };
    const blur = () => setTab(false);
    document.addEventListener("keydown", down);
    document.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      document.removeEventListener("keydown", down);
      document.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, []);
  // Dead: left click watches the next living teammate, right click the previous one.
  useEffect(() => {
    const click = (e: MouseEvent) => {
      const v = latest.current;
      if (!v || v.self.hp > 0 || !v.spectateTargets.length || (e.button !== 0 && e.button !== 2))
        return;
      const list = v.spectateTargets,
        at = Math.max(0, list.indexOf(v.spectating ?? list[0]!)),
        next = list[(at + (e.button === 0 ? 1 : list.length - 1)) % list.length]!;
      spectateWanted.current = next;
      if (socket.current?.readyState === WebSocket.OPEN)
        socket.current.send(JSON.stringify({ v: 1, type: "spectate", slot: next }));
    };
    document.addEventListener("mousedown", click);
    return () => document.removeEventListener("mousedown", click);
  }, []);
  // Audio unlock on the first gesture (autoplay rules).
  useEffect(() => {
    if (!arenaReady) return;
    const unlock = () => {
      void sound.current?.unlock().catch(() => {});
    };
    document.addEventListener("pointerdown", unlock, true);
    document.addEventListener("keydown", unlock, true);
    return () => {
      document.removeEventListener("pointerdown", unlock, true);
      document.removeEventListener("keydown", unlock, true);
    };
  }, [arenaReady]);
  // The planted bomb's beeps (the room never sends a timer; the beep rate is the cue).
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined,
      stopped = false;
    const tick = () => {
      if (stopped) return;
      const v = latest.current,
        b = v?.bomb;
      let wait = 400;
      if (v && b?.state === "planted" && v.phase === "live") {
        const left = b.explodesAt - (Date.now() + serverOffset.current);
        if (left > 0) {
          wait = beepInterval(left);
          const listener = arena.current?.audioPresentation();
          if (b.x !== undefined && listener) {
            const dx = b.x - listener.x,
              dz = (b.z ?? 0) - listener.z,
              d = Math.hypot(dx, dz);
            sound.current?.cue("beep", {
              gain: Math.max(0.15, 1 - d / 45),
              bearing: Math.atan2(dx, -dz),
            });
          } else sound.current?.cue("beep", { gain: 0.35 });
        }
      }
      timer = setTimeout(tick, wait);
    };
    tick();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);

  // The renderer's code downloads while the room picks the map (it does not depend on it).
  useEffect(() => {
    if (desktop && userId) void loadBombRenderer().catch(() => {});
  }, [desktop, userId]);

  // ---------------------------------------------------------------- the scene
  useEffect(() => {
    if (!host.current || !desktop || !userId || !mapId) return;
    let disposed = false;
    setArenaReady(false);
    warmBombMapImage(BOMB_LOADING_IMAGES[mapId]);
    void loadBombRenderer()
      .then(async ({ mountBombArena }) => {
        await new Promise<void>((r) =>
          requestAnimationFrame(() => requestAnimationFrame(() => r())),
        );
        if (disposed || !host.current) return;
        try {
          arena.current = mountBombArena(
            host.current,
            (input) => {
              if (socket.current?.readyState === WebSocket.OPEN)
                socket.current.send(JSON.stringify(input));
            },
            (value) => {
              setLocked(value);
              if (value) {
                hadCaptured.current = true;
                setSettingsOpen(false);
              } else if (hadCaptured.current && !buyOpenRef.current) setSettingsOpen(true);
            },
            {
              onLoadProgress: (p) => {
                if (!disposed) setProgress(p);
              },
              onLocalShot: (m4, awp, gun) =>
                sound.current?.cue("shot", { own: true, m4, awp: !!awp, gun }),
              onKnifeCue: (cue) => sound.current?.knifeCue(cue),
              onHitConfirmed: () => sound.current?.cue("hit-marker"),
              onShotAt: () => sound.current?.cue("shot-at"),
              onPovReload: (reload) => {
                if (reload) sound.current?.cue("reload", { ...reload, own: true });
                else sound.current?.cancelReload();
              },
              onScope: (entering) => sound.current?.zoom(entering),
              onSelfPose: (x, z, yaw) =>
                minimapYou.current?.setAttribute("transform", minimapArrow(x, z, yaw)),
              onGrenadeSound: (cue, o) => sound.current?.grenade(cue, o),
              onC4Cue: (name) => {
                const kind = name.startsWith("press:")
                  ? "c4-key"
                  : name === "armed" || name === "safe"
                    ? "c4-confirm"
                    : name === "place"
                      ? "c4-place"
                      : name === "grab" || name === "release" || name === "cancel"
                        ? "c4-handle"
                        : null;
                if (kind) sound.current?.cue(kind);
              },
            },
            mapId,
          );
          arena.current.setSensitivity(settingsRef.current.sensitivity);
          arena.current.setKeyBindings(keyBindingsRef.current);
          void arena.current.ready
            .then(() => {
              if (disposed) return;
              try {
                sound.current ??= createCombatAudio(() => arena.current?.audioPresentation(), {
                  bomb: true,
                });
                sound.current.setMuted(soundMuted());
                sound.current.setVolume(settingsRef.current.volume);
                sound.current.setMix(settingsRef.current.mix);
                void sound.current.ready();
              } catch {
                /* Audio never blocks play. */
              }
              setArenaReady(true);
            })
            .catch(() => !disposed && setError("The arena could not finish preparing. Reload."));
          if (latest.current?.mapId === mapId) arena.current.snapshot(latest.current);
        } catch {
          setError("This browser could not start WebGL. Use a desktop browser with acceleration.");
        }
      })
      .catch(() => !disposed && setError("The arena download failed. Reload to retry."));
    return () => {
      disposed = true;
      arena.current?.dispose();
      arena.current = null;
      sound.current?.dispose();
      sound.current = null;
    };
  }, [desktop, userId, mapId]);

  // ---------------------------------------------------------------- the connection
  useEffect(() => {
    if (!userId || !desktop) return;
    let lastHud = 0,
      lastEvent = -1,
      welcomed = false;
    const exclude: string[] = [];
    let shownMap = false,
      pendingMap: BombMapId | null = null;
    const link = openMatchSocket({
      ref: socket,
      connecting: (attempt) => setConnection(attempt ? "Reconnecting" : "Finding a match"),
      unstable: setUnstable,
      admit: async () =>
        takeBombEntry(userId) ??
        admission({ data: { exclude: exclude.slice(-8), ...wantedSkin() } }),
      // The map comes with the ticket (the lobby knows each room's): scene and art start now,
      // not after the welcome (owner, 2026-11-14: a black screen before the 5v5 map showed).
      // A retry (the room refused the socket) may land in a room on another map: the loading
      // screen keeps the first map's art until a socket opens, instead of flicking between maps.
      address: (ticket) => {
        if (isBombMapId(ticket.map)) {
          pendingMap = ticket.map;
          if (!shownMap) {
            shownMap = true;
            setMapId(ticket.map);
          }
        }
        return ticket.url;
      },
      created: () => void (welcomed = false),
      opened: () => {
        if (pendingMap) setMapId(pendingMap);
        setConnection("Connected");
      },
      maxFrame: 200_000,
      frame(raw, link) {
        const data = raw as
          | BombView
          | { v: 1; type: "welcome"; slot: number; map?: unknown }
          | { v: 1; type: "equipment"; ok: boolean };
        if (data.type === "equipment") {
          setKitPending(false);
          setKitError(
            data.ok ? null : "Kits are available to living Anti-Terrorists during freeze time.",
          );
          return;
        }
        if (data.type === "welcome") {
          welcomed = true;
          if (isBombMapId(data.map)) setMapId(data.map);
          link.settled();
          if (spectateWanted.current !== null)
            link.ws.send(JSON.stringify({ v: 1, type: "spectate", slot: spectateWanted.current }));
          return;
        }
        if (data.type !== "bomb-snapshot" || data.v !== 1) return;
        serverOffset.current = data.serverNow - Date.now();
        // A new match in this room drew another map: the scene remounts for it.
        if (isBombMapId(data.mapId)) setMapId(data.mapId);
        const previous = latest.current;
        latest.current = data;
        arena.current?.snapshot(data);
        present(data);
        const important =
          !previous ||
          previous.phase !== data.phase ||
          previous.round !== data.round ||
          previous.self.hp !== data.self.hp ||
          previous.self.ammo !== data.self.ammo ||
          previous.self.weapon !== data.self.weapon ||
          previous.self.nade !== data.self.nade ||
          JSON.stringify(previous.self.grenades) !== JSON.stringify(data.self.grenades) ||
          previous.bomb.state !== data.bomb.state ||
          previous.spectating !== data.spectating;
        if (important || Date.now() - lastHud > 120) {
          lastHud = Date.now();
          setView(data);
        }
        // Keep capture through the scoreboard and the next room. Escape opens the menu.
      },
      closed(event, attempt, ticket) {
        setKitPending(false);
        arena.current?.suspend(true);
        setLocked(false);
        if (event.code === 1008) {
          setConnection("Disconnected");
          setError(
            event.reason === "Session revoked"
              ? "Your session ended. Sign in again to play."
              : "The server closed this connection. Reload to rejoin.",
          );
          return null;
        }
        // Refused before the welcome: most likely that match just filled. Ask for another.
        if (!welcomed) exclude.push(ticket.matchId);
        setConnection("Reconnecting");
        return Math.min(5000, 400 * 2 ** Math.min(attempt, 4));
      },
      admitFailed(_, attempt) {
        setError("The Bomb Defusal server is unavailable right now. Retrying…");
        return Math.min(8000, 1000 * attempt);
      },
      replaced(again) {
        // Open on this account somewhere else, which has the seat now: this page stops instead
        // of taking it back every few seconds (match-socket.ts REPLACED_CLOSE).
        setKitPending(false);
        arena.current?.suspend(true);
        setLocked(false);
        if (document.pointerLockElement) document.exitPointerLock();
        setConnection("Opened in another tab");
        setError(
          "Defuse the Bomb is open on this account in another tab or window. Close it there, or play here instead.",
        );
        setRetryLabel("Play here");
        setRetry(() => () => {
          setError(null);
          setRetry(null);
          setRetryLabel(undefined);
          again();
        });
      },
      unreachable(again) {
        setRetryLabel(undefined);
        setConnection("Server unreachable");
        setError("The Bomb Defusal server is temporarily unavailable. Try again in a moment.");
        setRetry(() => () => {
          setError(null);
          setRetry(null);
          exclude.length = 0;
          again();
        });
      },
    });
    /** Sounds and the kill feed for each new event (the renderer draws the visuals). */
    const present = (v: BombView) => {
      const listener = arena.current?.audioPresentation();
      const mine = myTeam(v);
      const fresh: Kill[] = [];
      for (const e of v.events) {
        if (e.id !== undefined) {
          if (e.id <= lastEvent) continue;
          lastEvent = e.id;
        }
        if (e.type === "sound") {
          const s = e as Extract<BombView["events"][number], { type: "sound" }>;
          // Room bearings are relative to the listener's view; the audio layer wants a world
          // bearing so the pan follows later turns.
          const bearing = s.worldBearing ?? (listener ? -(s.bearing + listener.yaw) : undefined);
          const spatial = { gain: s.gain, bearing, distance: s.distance, occluded: s.occluded };
          const enemyM4 = mine === "terrorist";
          if (s.kind === "shot")
            sound.current?.cue("shot", { ...spatial, m4: enemyM4, awp: !!s.awp, gun: s.gun });
          else if (s.kind === "step")
            sound.current?.cue("step", {
              ...spatial,
              gain: s.gain * (s.soft ? 0.15 : 1),
              ...(s.surface ? { surface: s.surface } : {}),
              at: s.at,
            });
          else if (s.kind === "reload") sound.current?.cue("reload", { ...spatial, m4: enemyM4 });
          else if (s.kind === "bomb") sound.current?.cue("explosion", { gain: s.gain, bearing });
          else if (s.kind === "knife") sound.current?.cue("knife", spatial);
          continue;
        }
        const ev = e as Exclude<typeof e, { type: "sound" }>;
        const own = ev.slot === v.you;
        const pos = ev.audio?.position;
        let gain = 1,
          distance: number | undefined,
          bearing: number | undefined;
        const actor = ev.slot !== undefined ? v.players[ev.slot] : undefined;
        if (pos && listener && !own) {
          const dx = pos.x - listener.x,
            dz = pos.z - listener.z,
            d = Math.hypot(dx, dz),
            range = hearingRange(
              ev.audio!.kind,
              ev.primary === "awp",
              actor?.team === "police" && !ev.primary && ev.weapon !== "sidearm",
            );
          distance = d;
          gain = distanceGain(d, range, !!ev.audio?.occluded);
          bearing = Math.atan2(dx, -dz);
        }
        const spatial = { gain, bearing, distance, occluded: ev.audio?.occluded };
        if (
          ev.type === "shot" &&
          ev.weapon === "knife" &&
          !own &&
          gain > 0 &&
          !(v.self.hp <= 0 && ev.slot === v.spectating && v.pov)
        )
          sound.current?.cue("knife", { ...spatial, attack: ev.attack ?? "slash" });
        if (
          ev.type === "shot" &&
          ev.weapon !== "knife" &&
          !own &&
          gain > 0 &&
          !(v.self.hp <= 0 && ev.slot === v.spectating && v.pov)
        )
          sound.current?.cue("shot", {
            ...spatial,
            m4: actor?.team === "police",
            awp: ev.primary === "awp",
            gun:
              ev.weapon === "sidearm"
                ? "deagle"
                : ev.primary === "mp5" || ev.primary === "hunting" || ev.primary === "spas12"
                  ? ev.primary
                  : undefined,
          });
        if (ev.type === "step" && gain > 0)
          sound.current?.cue("step", {
            gain: bombStepGain(gain, own, actor?.team, mine, ev.audio?.soft),
            bearing,
            distance,
            occluded: ev.audio?.occluded,
            at: ev.at,
            own,
            ...(ev.audio?.surface ? { surface: ev.audio.surface } : {}),
          });
        if ((ev.type === "hit" || ev.type === "headshot") && ev.victim === v.you)
          sound.current?.cue("hurt", {
            hitZone: !ev.nade && ev.weapon !== "knife" ? ev.zone : undefined,
            armored: (v.self.armor ?? 0) > 0,
          });
        if (ev.type === "bomb-exploded") sound.current?.cue("explosion", { gain: 1, bearing });
        // Arming and defusing: the bomb's keypad chirps (only events this player may know).
        if (ev.type === "plant-start" || ev.type === "defuse-start")
          sound.current?.cue("beep", { gain: own ? 0.9 : Math.max(0.3, gain), bearing, own });
        // "Planting the bomb." over the Terrorist radio: the planter and his team, never the
        // Police (an enemy who sees the planter still only hears the keypad).
        if (ev.type === "plant-start" && actor?.team === "terrorist" && mine === "terrorist")
          sound.current?.cue("voice-t-planting");
        // "Defuse the bomb." over the Police radio when a Police player starts the defuse, and
        // "The bomb has been defused." announced to everyone when the room confirms it.
        if (ev.type === "defuse-start" && actor?.team === "police" && mine === "police")
          sound.current?.cue("voice-p-defuse");
        if (ev.type === "round-end" && v.lastRound)
          sound.current?.cue(
            v.lastRound.winner === "terrorist" ? "voice-terrorist-win" : "voice-police-win",
            { afterDefused: v.lastRound.reason === "defuse" },
          );
        if (ev.type === "bomb-planted") sound.current?.cue("voice-bomb-planted");
        if (ev.type === "bomb-defused") sound.current?.cue("voice-bomb-defused");
        if (ev.type === "bomb-planted" || ev.type === "bomb-defused") sound.current?.cue("kill");
        if (ev.type === "kill" && ev.victim !== undefined) {
          const victim = v.players[ev.victim];
          const killer = ev.slot !== undefined ? v.players[ev.slot] : undefined;
          if (ev.slot === v.you) sound.current?.cue("kill");
          fresh.push({
            id: ev.id ?? Math.random(),
            killer:
              killer?.name ??
              (ev.nade === "he" ? "HE grenade" : ev.nade === "fire" ? "Fire" : "The bomb"),
            victim: victim?.name ?? "?",
            headshot: !!ev.headshot,
            weapon: feedWeapon(ev, killer?.team === "police"),
            ...(killer ? { killerTeam: killer.team } : {}),
            ...(victim ? { victimTeam: victim.team } : {}),
            mine: ev.slot === v.you || ev.victim === v.you,
          });
        }
      }
      // Own reloads: start the sample when the reload starts.
      const prev = lastReload;
      lastReload = v.self.reloadUntil;
      if (v.self.reloadUntil && v.self.reloadUntil !== prev) {
        const held = v.self.weapon === "rifle" ? primaryOf(v.self) : null;
        sound.current?.cue("reload", {
          own: true,
          m4: mine === "police",
          awp: held === "awp",
          gun:
            v.self.weapon === "sidearm"
              ? "deagle"
              : held === "mp5" || held === "hunting" || held === "spas12"
                ? held
                : undefined,
          empty: drawnGun(v.self).ammo === 0,
          // The SPAS-12: every stage of its shell-by-shell reload is a new `reloadUntil`.
          ...(held === "spas12" && v.self.shellStage !== undefined
            ? {
                shell: {
                  stage: v.self.shellStage,
                  until: v.self.reloadUntil,
                  serverNow: v.serverNow,
                },
              }
            : {}),
        });
      }
      if (fresh.length) setKills((k) => [...k, ...fresh].slice(-6));
      if (v.phase === "freeze" && v.round !== lastFeedRound) {
        lastFeedRound = v.round;
        setKills([]);
      }
    };
    let lastReload = 0,
      lastFeedRound = 0;
    return () => link.close("Leaving");
  }, [userId, desktop, admission]);

  const activate = () => {
    if (!arenaReady || !latest.current) return;
    void arena.current?.lock().catch(() => releaseArenaPointer("bomb"));
    void sound.current?.unlock().catch(() => {});
  };
  const activateRef = useRef(activate);
  activateRef.current = activate;
  useEffect(() => {
    claimArenaPointer("bomb");
    const escape = (e: KeyboardEvent) => {
      if (e.code === "Escape") {
        entryCaptureAttempted.current = true;
        releaseArenaPointer("bomb");
      }
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("keydown", escape);
      releaseArenaPointer("bomb");
    };
  }, []);
  useEffect(() => {
    if (
      !arenaReady ||
      !view ||
      entryCaptureAttempted.current ||
      document.hidden ||
      settingsOpen ||
      buyOpenRef.current
    )
      return;
    entryCaptureAttempted.current = true;
    activateRef.current();
  }, [arenaReady, view, settingsOpen]);

  const closeBuy = (relock: boolean) => {
    buyOpenRef.current = false;
    setBuyOpen(false);
    if (relock) activate();
  };
  const buy = (item: BuyItem) => {
    if (socket.current?.readyState === WebSocket.OPEN)
      socket.current.send(JSON.stringify({ v: 1, type: "buy", item }));
    if (item === "awp" && latest.current && primaryOf(latest.current.self) !== "awp")
      sound.current?.awpDraw();
    closeBuy(true);
  };
  useEffect(() => {
    const open = (e: KeyboardEvent) => {
      const v = latest.current;
      if (
        strikeKey(e.code, keyBindingsRef.current) !== "KeyB" ||
        e.repeat ||
        buyOpenRef.current ||
        !v ||
        v.self.hp <= 0
      )
        return;
      if (v.phase !== "freeze" && v.phase !== "live") return;
      if (document.querySelector(".strike-settings, .fps-leave-card")) return;
      e.preventDefault();
      buyOpenRef.current = true;
      setBuyOpen(true);
      setSettingsOpen(false);
      if (document.pointerLockElement) document.exitPointerLock();
    };
    document.addEventListener("keydown", open);
    return () => document.removeEventListener("keydown", open);
  }, []);
  // A match in progress asks before the tab closes; Ctrl shortcuts are held.
  useMatchLeaveGuard(!!view && view.phase !== "completed");
  const buyable = !!view && view.self.hp > 0 && (view.phase === "freeze" || view.phase === "live");
  useEffect(() => {
    if (!buyable && buyOpenRef.current) closeBuy(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buyable]);

  // ---------------------------------------------------------------- render
  if (desktop === false)
    return (
      <div className="duel-game bomb-game">
        <div className="duel-game-overlay">
          <section className="duel-match-card">
            <h1>Desktop only.</h1>
            <p>Bomb Defusal needs a mouse and keyboard.</p>
            <Link className="duel-primary" to="/">
              Back to PvPStrike
            </Link>
          </section>
        </div>
      </div>
    );
  if (!userId)
    return (
      <div className="duel-game bomb-game">
        <div className="duel-game-overlay">
          <section className="duel-match-card">
            <h1>Sign in to play.</h1>
            <p>Practice Bomb Defusal is free, but needs your account.</p>
            <Link className="duel-primary" to="/auth">
              Sign in
            </Link>
          </section>
        </div>
      </div>
    );
  const serverNow = now + serverOffset.current;
  const showLoading = !arenaReady || !view;
  const me = view ? myPlayer(view) : null;
  const self = view?.self;
  const teams = view ? aliveByTeam(view) : null;
  const goal = view ? objective(view, serverNow) : null;
  const banner = view ? roundBanner(view) : null;
  const showBoard = view && (tab || view.phase === "halftime" || view.phase === "completed");
  const mineGroup = view ? myGroup(view) : "alpha";
  const watched = view?.spectating !== null && view ? view.players[view.spectating] : null;
  const hudSelf = self && self.hp <= 0 && view?.pov ? view.pov : self;
  const hudPlayer = view && hudSelf ? view.players[hudSelf.slot] : me;
  const hudPrimary: Primary = hudSelf ? primaryOf(hudSelf) : "rifle";
  const buyStatus = view && self ? buyBlocked(bombBuyWindow(view, self, serverNow)) : null;
  const myPrimary: Primary = self ? primaryOf(self) : "rifle";
  return (
    <div className="duel-game bomb-game" data-arena-ready={arenaReady}>
      <div className="duel-render-host" ref={host} onClick={() => !locked && activate()} />
      {showLoading && (
        <ArenaLoadingScreen
          progress={Math.min(progress.value, view ? 100 : 92)}
          label={view ? progress.label : `${progress.label} · ${connection}`}
          error={error}
          onRetry={retry ?? undefined}
          retryLabel={retryLabel}
          mapName={mapId ? bombMap(mapId).name : "Choosing the map"}
          modeName="Defuse the bomb"
          image={mapId ? BOMB_LOADING_IMAGES[mapId] : BOMB_LOADING_IMAGE}
        />
      )}
      {!showLoading && !locked && !settingsOpen && view?.phase !== "completed" && (
        <div className="duel-capture-hint" role="status">
          Click to play
        </div>
      )}
      <header className="duel-hud-top">
        {view && me && teams && (
          <MatchScoreHud
            left={{ team: me.team, score: view.score[mineGroup], players: teams[me.team] }}
            right={{
              team: me.team === "police" ? "terrorist" : "police",
              score: view.score[otherGroup(mineGroup)],
              players: teams[me.team === "police" ? "terrorist" : "police"],
            }}
            bestOf={BOMB_RULES.maxRounds}
            round={view.round}
            half={view.half}
            clock={clockText(view, serverNow)}
            planted={view.bomb.state === "planted"}
          />
        )}
      </header>
      {view && unstable && view.phase !== "completed" && <NetworkWarning />}
      {view && hudSelf && hudSelf.hp > 0 && view.phase !== "completed" && (
        <StrikeCrosshair settings={settings} />
      )}
      <div className="awp-scope" aria-hidden>
        <i className="h" />
        <i className="v" />
      </div>
      {buyable && locked && !buyStatus && me && (
        <div className="buy-hint" role="status">
          <kbd>{keyLabel(keyBindings.buy)}</kbd> Buy weapons
        </div>
      )}
      {me && (
        <BuyMenu
          open={buyOpen && buyable}
          side={me.team}
          current={myPrimary}
          status={buyStatus}
          onBuy={buy}
          onClose={() => closeBuy(true)}
          sidearm={{ carried: !!self?.sidearm }}
          kit={
            me.team === "police"
              ? {
                  available: view?.phase === "freeze",
                  equipped: !!self?.defuseKit,
                  pending: kitPending,
                  error: kitError,
                  onEquip: chooseKit,
                }
              : null
          }
        />
      )}
      <div className="duel-hit-marker" aria-hidden>
        <i />
        <i />
        <i />
        <i />
      </div>
      {view && !showLoading && <BombMinimap view={view} arrow={minimapYou} />}
      <div className="bomb-killfeed" aria-live="polite">
        {kills.map((k) => (
          <p key={k.id} className={k.mine ? "mine" : ""}>
            <span className={k.killerTeam ? "team-" + k.killerTeam : undefined}>{k.killer}</span>
            <FeedWeaponIcon weapon={k.weapon} />
            {k.headshot ? (
              <Crosshair size={14} aria-label="Headshot" role="img" />
            ) : (
              <Skull size={14} aria-hidden />
            )}
            <span className={k.victimTeam ? "team-" + k.victimTeam : undefined}>{k.victim}</span>
          </p>
        ))}
      </div>
      {goal && (
        <div className={`bomb-objective tone-${goal.tone}`} role="status">
          <span>{goal.text}</span>
          {goal.progress !== undefined && (
            <div>
              <i style={{ width: `${Math.round(goal.progress * 100)}%` }} />
            </div>
          )}
        </div>
      )}
      {banner && (
        <div className={`bomb-banner ${banner.mine ? "won" : "lost"}`} role="status">
          <strong>{banner.title}</strong>
          <span>{banner.detail}</span>
        </div>
      )}
      {view && self && self.hp <= 0 && view.phase === "live" && (
        <div className={watched ? "bomb-spectator-layer" : "bomb-spectate"}>
          {watched ? (
            <SpectatorCard
              userId={watched.userId}
              name={watched.name}
              avatar={watched.avatar}
              bot={watched.bot}
              hp={hudSelf?.hp ?? watched.hp}
              kills={watched.kills}
              team={watched.team}
              weapon={
                hudSelf && (
                  <FeedWeaponIcon weapon={heldWeapon(hudSelf, watched.team === "police") ?? "he"} />
                )
              }
              ammo={
                hudSelf && hudSelf.weapon !== "knife" && hudSelf.weapon !== "grenade"
                  ? drawnGun(hudSelf).ammo
                  : undefined
              }
              hint="Left / right click to switch"
            />
          ) : (
            <>
              <small>YOUR TEAM IS DOWN</small>
              <strong>No living teammates to watch</strong>
              <span>Waiting for the round to end</span>
            </>
          )}
        </div>
      )}
      {view && hudPlayer && hudSelf && (
        <footer className="duel-hud-bottom">
          <div className="duel-health">
            <small>HEALTH</small>
            {hudSelf.armor !== undefined && <small>KEVLAR {Math.ceil(hudSelf.armor)}</small>}

            <strong>
              {Math.max(0, hudSelf.hp)}
              <span>/100</span>
            </strong>
            <div>
              <i style={{ width: `${Math.max(0, hudSelf.hp)}%` }} />
            </div>
          </div>
          <div className="duel-ammo">
            <GrenadeHud
              inventory={hudSelf.grenades}
              drawn={hudSelf.weapon === "grenade" ? (hudSelf.nade ?? null) : null}
            />
            <HeldWeapon
              weapon={heldWeapon(
                { weapon: hudSelf.weapon, primary: hudPrimary },
                hudPlayer.team === "police",
              )}
            />
            <small>
              {hudSelf.weapon === "grenade" && hudSelf.nade
                ? GRENADE_NAMES[hudSelf.nade].toUpperCase()
                : hudSelf.weapon === "knife"
                  ? "KARAMBIT"
                  : hudSelf.weapon === "sidearm"
                    ? "DESERT EAGLE"
                    : hudPrimary === "awp"
                      ? "AWP"
                      : hudPrimary === "mp5"
                        ? "MP5"
                        : hudPrimary === "hunting"
                          ? "HUNTING RIFLE"
                          : hudPrimary === "spas12"
                            ? "SPAS-12"
                            : hudPlayer.team === "police"
                              ? "M4A1-S"
                              : "AK-47"}{" "}
              · {teamLabel(hudPlayer.team).toUpperCase()}
              {hudPlayer.carrier ? " · BOMB" : ""}
            </small>
            <div className="bomb-ammo-row">
              {hudSelf.defuseKit && hudPlayer.team === "police" && (
                <span
                  className="bomb-kit-icon"
                  role="img"
                  aria-label="Defuse kit equipped: five-second defuse"
                  title="Defuse kit · 5 seconds"
                >
                  <Wrench size={18} aria-hidden />
                </span>
              )}
              <strong>
                {hudSelf.weapon === "knife" ? "∞" : drawnGun(hudSelf).ammo}
                {hudSelf.weapon !== "knife" && <span>/ {drawnGun(hudSelf).reserve}</span>}
              </strong>
            </div>
            {hudSelf.reloadUntil ? <em>RELOADING</em> : null}
          </div>
        </footer>
      )}
      {showBoard && view && <BombScoreboard view={view} />}
      <GameSettings
        mode="5v5 · Bomb Defusal"
        sound="bomb"
        extra={<StrikeKeyBindings value={keyBindings} onChange={setKeyBindings} bomb={true} />}
        open={settingsOpen && arenaReady}
        onOpenChange={setSettingsOpen}
        settings={settings}
        onChange={setSettings}
        onResume={activate}
        displayActions={
          <div className="bomb-settings-actions">
            <button type="button" className="duel-secondary" onClick={() => toggleSoundMuted()}>
              {muted ? <VolumeX size={17} /> : <Volume2 size={17} />}
              {muted ? "Enable game audio" : "Mute game audio"}
            </button>
            <FullscreenButton className="duel-secondary" />
          </div>
        }
        leaveAction={
          <button
            type="button"
            className="duel-secondary"
            onClick={() => {
              setSettingsOpen(false);
              setConfirmLeave(true);
            }}
          >
            Leave game
          </button>
        }
      />
      {confirmLeave && (
        <LeaveConfirm
          title="Leave this game?"
          detail="You go back to the PvPStrike lobby."
          stayLabel="Stay in game"
          leaveLabel="Leave game"
          onStay={() => setConfirmLeave(false)}
        />
      )}
      {error && !showLoading && (
        <p className="bomb-error" role="alert">
          {error}
          {retry && retryLabel && (
            <>
              {" "}
              <button type="button" className="duel-loading-retry" onClick={retry}>
                {retryLabel}
              </button>
            </>
          )}
        </p>
      )}
    </div>
  );
}
