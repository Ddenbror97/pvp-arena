import { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowRight,
  CalendarDays,
  Crosshair,
  Crown,
  ShieldCheck,
  Trophy,
  Users,
} from "lucide-react";
import { PlayerAvatar } from "@/components/jackpot/Avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { useAuth } from "@/lib/auth";
import { fetchDuelAvatars, fetchDuelLobby, duelError } from "@/lib/fps/api";
import { duelAction, duelAdmission } from "@/lib/fps/duel.functions";
import { duelMoney, duelQuote, type DuelLobbyData } from "@/lib/fps/quote";
import { STRIKE_SHOWCASE } from "@/lib/fps/showcase";
import { warmArenaAssets, warmArenaRenderer } from "@/lib/fps/renderer-loader";
import { useFpsQueue } from "@/lib/fps/queue";
import { reserveArenaPointer, releaseArenaPointer } from "@/lib/fps/entry-capture";
import { walletQuery } from "@/lib/jackpot/api";
import { useLobbyFeed } from "@/lib/fps/lobby-feed";
import { openGames, sameRoomTerms, lobbyPollMs, LOBBY_FRESH_MS } from "@/lib/fps/open-games";
import { warmBombLoadingImage } from "@/lib/fps/bomb/loading";
import { bombAdmission } from "@/lib/fps/bomb/bomb.functions";
import { prepareDuelEntry, prepareBombEntry } from "@/lib/fps/entry-preparation";
import { warmBrLoadingImage } from "@/lib/fps/br/loading";
import { OpenGames } from "./OpenGames";
import { GpuGuideLink } from "./GpuGuideLink";
import { StrikeModePicker, type StrikeMode } from "./StrikeModePicker";
import { LaunchRewardBanner } from "./LaunchRewardBanner";
import { useBrAccess } from "@/lib/fps/br/use-access";
import "./strike-lobby.css";
import "./strike-mode-lobby.css";
import { wantedSkin } from "@/lib/fps/skin-request";

type OpenRoom = DuelLobbyData["open"][number];
const FACTS = [
  { icon: Users, title: "1v1 duels" },
  { icon: Crosshair, title: "Tactical combat" },
  { icon: Trophy, title: "95% winner payout" },
  { icon: ShieldCheck, title: "Server-validated hits" },
];

function Quote({ stake }: { stake: number }) {
  const quote = duelQuote(stake);
  return (
    <dl className="strike-quote">
      <div>
        <dt>Entry per player</dt>
        <dd>{stake === 0 ? "Free practice" : duelMoney(stake)}</dd>
      </div>
      <div>
        <dt>Prize pool</dt>
        <dd>{duelMoney(quote.pot)}</dd>
      </div>
      <div>
        <dt>Platform fee · 5%</dt>
        <dd>{duelMoney(quote.fee)}</dd>
      </div>
      <div>
        <dt>Winner receives</dt>
        <dd>{duelMoney(quote.payout)}</dd>
      </div>
    </dl>
  );
}

/** One-glance terms for the create form (the join dialog keeps the full table). */
function QuoteLine({ stake }: { stake: number }) {
  const quote = duelQuote(stake);
  return (
    <dl className="strike-quote-line">
      <div>
        <dt>Prize pool</dt>
        <dd>{duelMoney(quote.pot)}</dd>
      </div>
      <div>
        <dt>Winner receives</dt>
        <dd>{duelMoney(quote.payout)}</dd>
      </div>
    </dl>
  );
}

function parseStakeCents(value: string): number | null {
  const match = /^(\d+)(?:\.(\d{0,2}))?$/.exec(value.trim());
  if (!match) return null;
  const cents = Number(match[1]) * 100 + Number((match[2] ?? "").padEnd(2, "0"));
  return Number.isSafeInteger(cents) && cents >= 100 && cents <= 5000 ? cents : null;
}

export function DuelLobby() {
  // `ready`: the session is known. Until then the signed-in controls show (disabled), not a
  // "Sign in" link that swaps for them a moment later.
  const { userId, profile, ready } = useAuth(),
    navigate = useNavigate(),
    qc = useQueryClient();
  const action = useServerFn(duelAction);
  const admitDuel = useServerFn(duelAdmission);
  const admitBomb = useServerFn(bombAdmission);
  const brAccess = useBrAccess();
  const pollOffset = useRef(Math.floor(Math.random() * 1000));
  const pushed = useLobbyFeed(qc);
  const lobby = useQuery({
    queryKey: ["fps-lobby", userId],
    queryFn: fetchDuelLobby,
    staleTime: 5000,
    refetchInterval: (query) =>
      lobbyPollMs(!!query.state.data?.open.length, query.state.status === "error", pushed) +
      pollOffset.current,
    refetchIntervalInBackground: false,
    retry: 1,
  });
  const wallet = useQuery({ ...walletQuery(userId), enabled: !!userId, retry: 1 });
  const [panel, setPanel] = useState<"games" | "create">("games");
  const [mode, setMode] = useState<StrikeMode>("duel");
  const [createMode, setCreateMode] = useState<"duel" | "bomb" | "battle">("duel");
  const [stakeInput, setStakeInput] = useState("1.00");
  const stake = parseStakeCents(stakeInput) ?? 0;
  const validStake = stake > 0;
  const format = 13;
  const [accepted, setAccepted] = useState(false);
  const [selected, setSelected] = useState<OpenRoom | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState<string | null>(null);
  const [operation, setOperation] = useState<
    "join" | "create" | "practice" | "bomb" | "cancel" | null
  >(null);
  const [desktop, setDesktop] = useState<boolean | null>(null),
    [now, setNow] = useState(Date.now);
  const keys = useRef(new Map<string, string>());
  const actionInFlight = useRef(false);
  const data = lobby.data;
  const queue = useFpsQueue();
  const waiting = queue.data?.cash?.status === "WAITING" ? queue.data.cash : null;
  const [alertPermission, setAlertPermission] = useState<
    NotificationPermission | "unsupported" | null
  >(null);
  useEffect(() => {
    setAlertPermission("Notification" in window ? Notification.permission : "unsupported");
    // Any fine pointer: a touch-screen laptop with a mouse reports a coarse *primary* pointer.
    const media = matchMedia("(any-pointer:fine) and (any-hover:hover)");
    const update = () => setDesktop(media.matches);
    update();
    media.addEventListener("change", update);
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") setNow(Date.now());
    }, 1000);
    return () => {
      media.removeEventListener("change", update);
      window.clearInterval(timer);
    };
  }, []);
  const allowed = (amount: number) =>
    !!data?.enabled &&
    (amount === 0
      ? data.practice_allowed
      : data.cash_enabled && Number.isSafeInteger(amount) && amount >= 100 && amount <= 5000);
  const rooms = openGames(data, now);
  const fresh = !!data && !lobby.isError && now - lobby.dataUpdatedAt < LOBBY_FRESH_MS;
  const currentSelection = selected ? rooms.find((room) => room.id === selected.id) : undefined;
  const retryingJoin = !!selected && keys.current.has(`join:${selected.id}`);
  const selectionProblem = retryingJoin
    ? null
    : !fresh
      ? lobby.isFetching
        ? "Refreshing the room list…"
        : "Reconnect to refresh this room before joining."
      : !currentSelection
        ? "This room is no longer listed. Refresh games and choose another room."
        : selected && !sameRoomTerms(selected, currentSelection)
          ? "This room’s terms changed. Close this view and review it again."
          : null;
  const insufficient =
    !retryingJoin &&
    !!selected &&
    wallet.data !== undefined &&
    wallet.data.available < selected.stake;
  const mine = data?.mine ?? null;
  // Joining ends a bot practice or cancels (and refunds) the player's own open room first; only
  // a cash match already under way blocks it.
  const leaving: "practice" | "room" | null = mine?.practice
    ? "practice"
    : mine && mine.status === "WAITING" && mine.creator_id === userId
      ? "room"
      : null;
  const blockedReason =
    mine && !leaving ? "Finish your current match before joining another." : null;
  const featured = rooms.find((room) => room.creator_id !== userId);
  const creatorIds = [...new Set(rooms.map((room) => room.creator_id))].sort();
  const avatars = useQuery({
    queryKey: ["fps-lobby-avatars", creatorIds],
    queryFn: () => fetchDuelAvatars(creatorIds),
    enabled: creatorIds.length > 0,
    staleTime: 5 * 60_000,
    retry: false,
  }).data;
  /** Open the join view for a room, refreshing the list if it is stale. */
  const review = (room: OpenRoom) => {
    setSelected(room);
    setError(null);
    setOperation("join");
    if (!fresh) void lobby.refetch();
  };
  const selectedStake = panel === "games" ? (featured?.stake ?? stake) : stake;
  const change = () => {
    setAccepted(false);
    setError(null);
  };

  async function run(room?: OpenRoom) {
    if (!userId) {
      await navigate({ to: "/auth" });
      return;
    }
    const retry = !!room && keys.current.has(`join:${room.id}`);
    setOperation(room ? "join" : "create");
    if (
      actionInFlight.current ||
      !desktop ||
      (!room && !validStake) ||
      (!retry && (!allowed(room?.stake ?? stake) || (room ? !!blockedReason : !!data?.mine))) ||
      (!room && !accepted)
    )
      return;
    if (!retry && !fresh) {
      setError("Reconnect to the lobby before entering a game.");
      return;
    }
    if (room && !retry) {
      const current = rooms.find((r) => r.id === room.id && Date.parse(r.expires_at) > Date.now());
      if (!current || !sameRoomTerms(room, current)) {
        setError(duelError(new Error(current ? "TERMS_CHANGED" : "MATCH_NOT_OPEN")));
        return;
      }
    }
    actionInFlight.current = true;
    const token = room ? `join:${room.id}` : `create:${stake}:${format}:false`;
    warmArenaAssets();
    if (room) reserveArenaPointer(room.id);
    setBusy(true);
    setError(null);
    try {
      // Only new entries preflight the balance. An interrupted request retains
      // its key because its entry may already have been reserved by the ledger.
      if (!keys.current.has(token)) {
        const funds = await qc.fetchQuery({ ...walletQuery(userId), staleTime: 0 }).catch(() => {
          throw new Error("BALANCE_CHECK_FAILED");
        });
        if (funds.available < (room?.stake ?? stake)) throw new Error("INSUFFICIENT_BALANCE");
      }
      // End a running bot practice, or cancel (refund) the player's own open room, so the
      // join is not refused as "already in a match".
      if (room && !retry && mine && leaving)
        await action({ data: { action: "cancel", matchId: mine.id } });
      const key = keys.current.get(token) ?? crypto.randomUUID();
      keys.current.set(token, key);
      const result = (await action({
        data: room
          ? { action: "join", combatVersion: 2, matchId: room.id, key }
          : { action: "create", combatVersion: 2, stake, bestOf: format, private: false, key },
      })) as DuelLobbyData["mine"] & { match_id?: string };
      if (!result) throw Error("DUEL_REQUEST_FAILED");
      const id = result.match_id ?? result.id;
      if (!id) throw Error("DUEL_REQUEST_FAILED");
      if (result.id && result.status && result.creator_id)
        qc.setQueryData(["fps-view", id, userId], result);
      if (room) setSelected(null);
      if (room || result.status !== "WAITING") {
        await prepareDuelEntry(
          userId!,
          id,
          await admitDuel({ data: { matchId: id, spectate: false, ...wantedSkin() } }),
        );
        await navigate({ to: "/fps/$matchId", params: { matchId: id } });
      } else setPanel("games");
      keys.current.delete(token);
    } catch (e) {
      releaseArenaPointer();
      if (
        e instanceof Error &&
        [
          "MATCH_NOT_OPEN",
          "CREATOR_AWAY",
          "TERMS_CHANGED",
          "INSUFFICIENT_BALANCE",
          "MATCH_EXPIRED",
          "ALREADY_IN_MATCH",
        ].includes(e.message)
      )
        keys.current.delete(token);
      setError(duelError(e));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["wallet"] });
      void qc.invalidateQueries({ queryKey: ["fps-lobby"] });
      void qc.invalidateQueries({ queryKey: ["fps-queue"] });
    }
  }

  async function bombPractice() {
    if (!userId) {
      await navigate({ to: "/auth" });
      return;
    }
    if (actionInFlight.current || !desktop) return;
    actionInFlight.current = true;
    setOperation("bomb");
    setBusy(true);
    setError(null);
    warmBombLoadingImage();
    reserveArenaPointer("bomb");
    try {
      await prepareBombEntry(userId, await admitBomb({ data: { exclude: [], ...wantedSkin() } }));
      await navigate({ to: "/fps-bomb" });
    } catch (e) {
      releaseArenaPointer();
      setError(duelError(e));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
    }
  }

  async function practice() {
    if (!userId) {
      await navigate({ to: "/auth" });
      return;
    }
    if (
      actionInFlight.current ||
      !desktop ||
      !data?.enabled ||
      !data.practice_allowed ||
      (data.mine && !data.mine.practice && data.mine.status !== "WAITING")
    )
      return;
    actionInFlight.current = true;
    const key = keys.current.get("practice") ?? crypto.randomUUID();
    setOperation("practice");
    keys.current.set("practice", key);
    setBusy(true);
    setError(null);
    warmArenaAssets();
    reserveArenaPointer();
    try {
      const result = (await action({
        data: { action: "practice", combatVersion: 2, key },
      })) as NonNullable<DuelLobbyData["mine"]>;
      qc.setQueryData(["fps-view", result.id, userId], result);
      await prepareDuelEntry(
        userId,
        result.id,
        await admitDuel({ data: { matchId: result.id, spectate: false, ...wantedSkin() } }),
      );
      await navigate({ to: "/fps/$matchId", params: { matchId: result.id } });
      keys.current.delete("practice");
    } catch (e) {
      releaseArenaPointer();
      setError(duelError(e));
    } finally {
      actionInFlight.current = false;
      setBusy(false);
      void qc.invalidateQueries({ queryKey: ["fps-lobby"] });
      void qc.invalidateQueries({ queryKey: ["fps-queue"] });
    }
  }
  return (
    <div className="strike-lobby strike-mode-lobby">
      <section className="strike-stage" aria-labelledby="strike-title">
        <div className="strike-stage-room" aria-hidden>
          <img
            src={STRIKE_SHOWCASE}
            alt=""
            width={1672}
            height={941}
            fetchPriority="high"
            decoding="async"
          />
        </div>
        <div className="strike-stage-shade" aria-hidden />
        <div className="strike-stage-body">
          <div className="strike-intro">
            <h1 id="strike-title">
              <Crosshair aria-hidden />
              <span>
                PvP<span>Strike</span>
              </span>
            </h1>
            <p className="strike-tagline">One arena. One winner.</p>
            <ul className="strike-facts">
              {FACTS.map(({ icon: Icon, title }) => (
                <li key={title}>
                  <Icon aria-hidden />
                  <div>
                    <strong>{title}</strong>
                  </div>
                </li>
              ))}
            </ul>
            <LaunchRewardBanner />
          </div>

          <div className="strike-showcase">
            <div className="strike-matchup" aria-label="Preview matchup">
              <div>
                <PlayerAvatar
                  name={featured?.username ?? profile?.username ?? "Your seat"}
                  src={featured ? avatars?.[featured.creator_id] : profile?.avatar_url}
                  color="#c084fc"
                  className="strike-seat-avatar rounded-full"
                  priority
                />
                <span>
                  <strong>{featured?.username ?? profile?.username ?? "Your seat"}</strong>
                  <small>
                    {selectedStake === 0 ? "Practice" : duelMoney(selectedStake) + " entry"}
                  </small>
                </span>
              </div>
              <b>VS</b>
              <div className="strike-open-seat">
                <span>
                  <strong>Open seat</strong>
                  {featured && (
                    <button
                      type="button"
                      className="strike-seat-join"
                      disabled={busy || !!blockedReason}
                      onClick={() => review(featured)}
                    >
                      Join for {duelMoney(featured.stake)}
                    </button>
                  )}
                </span>
                <span className="strike-seat-avatar">
                  <Users aria-hidden />
                </span>
              </div>
            </div>
            <StrikeModePicker
              mode={mode}
              battleAllowed={brAccess.data === true}
              onSelect={setMode}
            />
          </div>

          <aside
            id="strike-play-panel"
            className={`strike-games${waiting ? " strike-queue-active" : ""}`}
            aria-label="PvPStrike lobby"
            onMouseEnter={() => {
              if (userId && desktop) warmArenaRenderer();
            }}
            onFocus={() => {
              if (userId && desktop) warmArenaRenderer();
            }}
          >
            <div className="strike-tabs" role="tablist" aria-label="PvPStrike games">
              {(["games", "create"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  disabled={busy}
                  id={`strike-tab-${value}`}
                  aria-controls={`strike-panel-${value}`}
                  aria-selected={panel === value}
                  onClick={() => {
                    setPanel(value);
                    setError(null);
                  }}
                >
                  {value === "games" ? (
                    <>
                      Join a game
                      {rooms.length > 0 && <span className="strike-tab-count">{rooms.length}</span>}
                    </>
                  ) : (
                    "Create game"
                  )}
                </button>
              ))}
            </div>
            {waiting && (
              <div className="strike-notice" role="status">
                <strong>Your human-only cash room is open.</strong>
                <p>
                  Browse the site or play free bot Practice. We’ll show “Join now” when an opponent
                  joins. Keep this site open: after two minutes offline, the room closes and your
                  entry is refunded. Ready up within 60 seconds of a join.
                </p>
                <Link to="/fps/$matchId" params={{ matchId: waiting.id }}>
                  Room details
                </Link>
                <button
                  className="strike-join"
                  disabled={busy}
                  onClick={() => {
                    if (actionInFlight.current) return;
                    actionInFlight.current = true;
                    setOperation("cancel");
                    setBusy(true);
                    setError(null);
                    void action({ data: { action: "cancel", matchId: waiting.id } })
                      .then(() => {
                        void qc.invalidateQueries({ queryKey: ["fps-queue"] });
                        void qc.invalidateQueries({ queryKey: ["fps-lobby"] });
                        void qc.invalidateQueries({ queryKey: ["wallet"] });
                      })
                      .catch((e) => setError(duelError(e)))
                      .finally(() => {
                        actionInFlight.current = false;
                        setBusy(false);
                      });
                  }}
                >
                  Cancel & refund
                </button>
                {error && operation === "cancel" && (
                  <p className="strike-error" role="alert">
                    {error}
                  </p>
                )}
                {alertPermission === "default" && (
                  <button
                    className="strike-join"
                    onClick={() => {
                      if ("Notification" in window)
                        void Notification.requestPermission()
                          .then(setAlertPermission)
                          .catch(() => setAlertPermission("denied"));
                    }}
                  >
                    Enable desktop alerts
                  </button>
                )}
              </div>
            )}
            {data?.mine && !waiting && (
              <Link className="strike-resume" to="/fps/$matchId" params={{ matchId: data.mine.id }}>
                Return to your {data.mine.status === "WAITING" ? "room" : "match"}
                <ArrowRight size={16} />
              </Link>
            )}
            {desktop === false && (
              <p className="strike-notice" role="status">
                Play on desktop with a mouse and keyboard. You can browse rooms here.
              </p>
            )}
            {panel === "create" && lobby.isError && (
              <p className="strike-error" role="status">
                The lobby is unavailable. Refresh to reconnect.
              </p>
            )}
            {!lobby.isPending && data && !data.enabled && (
              <p className="strike-notice" role="status">
                Matchmaking is temporarily paused.
              </p>
            )}
            <div
              className="strike-panel"
              id={`strike-panel-${panel}`}
              role="tabpanel"
              aria-labelledby={`strike-tab-${panel}`}
            >
              {panel === "games" ? (
                <OpenGames
                  rooms={rooms}
                  avatars={avatars}
                  stakes={data?.stakes ?? []}
                  userId={userId}
                  available={wallet.data?.available}
                  loading={lobby.isPending}
                  refreshing={lobby.isFetching}
                  failed={lobby.isError}
                  fresh={fresh}
                  enabled={!!data?.enabled && !!data.cash_enabled}
                  busy={busy}
                  blockedReason={blockedReason}
                  onRefresh={() => void lobby.refetch()}
                  onCreate={() => {
                    setPanel("create");
                    change();
                  }}
                  onOpen={(room) =>
                    void navigate({ to: "/fps/$matchId", params: { matchId: room.id } })
                  }
                  onReview={review}
                />
              ) : (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void run();
                  }}
                >
                  <section
                    className="strike-create-section"
                    aria-labelledby="strike-create-mode-title"
                  >
                    <h3 className="strike-create-section-title" id="strike-create-mode-title">
                      <span>1</span> Choose a game mode
                    </h3>
                    <div className="strike-create-modes" role="group" aria-label="Cash game mode">
                      <button
                        type="button"
                        className={`strike-create-mode${createMode === "duel" ? " is-selected" : ""}`}
                        aria-pressed={createMode === "duel"}
                        onClick={() => {
                          setCreateMode("duel");
                          change();
                        }}
                      >
                        <Crosshair aria-hidden />
                        <span className="strike-create-mode-copy">
                          <strong>1v1 Duel</strong>
                          <small>Human opponent · best of 13</small>
                        </span>
                        <span
                          className={`strike-create-mode-status${data?.enabled && data.cash_enabled ? " is-available" : ""}`}
                        >
                          {lobby.isPending
                            ? "Checking"
                            : data?.enabled && data.cash_enabled
                              ? "Available"
                              : "Paused"}
                        </span>
                      </button>
                      <button type="button" className="strike-create-mode" disabled>
                        <Users aria-hidden />
                        <span className="strike-create-mode-copy">
                          <strong>5v5 Bomb Defusal</strong>
                          <small>Team matches</small>
                        </span>
                        <span className="strike-create-mode-status">Coming soon</span>
                      </button>
                      <button type="button" className="strike-create-mode" disabled>
                        <Crown aria-hidden />
                        <span className="strike-create-mode-copy">
                          <strong>Browser Royale</strong>
                          <small>Project Island</small>
                        </span>
                        <span className="strike-create-mode-status">Coming soon</span>
                      </button>
                    </div>
                  </section>
                  <fieldset className="strike-fieldset">
                    <legend>
                      2 · Entry per player <span>USD</span>
                    </legend>
                    <div className="strike-stake-input-wrap">
                      <span aria-hidden="true">$</span>
                      <input
                        id="fps-entry-amount"
                        className="strike-stake-input"
                        type="text"
                        inputMode="decimal"
                        autoComplete="off"
                        value={stakeInput}
                        onChange={(event) => {
                          setStakeInput(event.target.value);
                          change();
                        }}
                        aria-label="Entry amount per player in US dollars"
                        aria-invalid={!validStake}
                        aria-describedby="fps-entry-hint"
                        placeholder="1.00"
                      />
                    </div>
                    <p id="fps-entry-hint" className="strike-entry-hint">
                      Enter $1–$50. Both players pay the same amount.
                    </p>
                  </fieldset>
                  {(lobby.isPending || !data?.cash_enabled) && (
                    <p className="strike-fineprint strike-entry-status">
                      {lobby.isPending
                        ? "Loading available entries…"
                        : "Cash entries are currently closed. Practice is free and does not affect your balance or rating."}
                    </p>
                  )}
                  {validStake ? (
                    <QuoteLine stake={stake} />
                  ) : (
                    <p className="strike-entry-error" role="status">
                      Enter an amount from $1.00 to $50.00.
                    </p>
                  )}
                  <p className="strike-create-terms">Best of 13 · First to 7 · 5% platform fee</p>
                  <label className="strike-check strike-consent">
                    <input
                      type="checkbox"
                      checked={accepted}
                      onChange={(e) => setAccepted(e.target.checked)}
                    />
                    I accept this entry, format and the match rules.
                  </label>
                  {mine && (
                    <p className="strike-room-warning" role="status">
                      {mine.practice
                        ? "Finish or leave your practice match before creating a cash game."
                        : mine.status === "WAITING"
                          ? "You already have an open room."
                          : "Finish your current match before creating another."}
                    </p>
                  )}
                  {error && operation === "create" && (
                    <p className="strike-error" role="alert">
                      {error}
                    </p>
                  )}
                  {userId || !ready ? (
                    <button
                      type="submit"
                      onPointerEnter={() => {
                        if (userId && desktop) warmArenaAssets();
                      }}
                      onFocus={() => {
                        if (userId && desktop) warmArenaAssets();
                      }}
                      className="strike-primary"
                      aria-label="Create game"
                      disabled={
                        !userId ||
                        busy ||
                        !accepted ||
                        desktop !== true ||
                        !validStake ||
                        !allowed(stake) ||
                        !!data?.mine
                      }
                    >
                      {busy
                        ? "Creating…"
                        : validStake
                          ? `Create 1v1 · ${duelMoney(stake)} per player`
                          : "Enter a valid entry amount"}
                      <ArrowRight size={16} />
                    </button>
                  ) : (
                    <Link to="/auth" className="strike-primary">
                      Sign in to play <ArrowRight size={16} />
                    </Link>
                  )}
                  <details className="strike-create-rules">
                    <summary>How rooms work</summary>
                    <p>
                      Human opponents only. Browse or play free Practice while waiting. Keep the
                      site open: two minutes offline closes the room for a full refund. Rooms expire
                      after 24 hours. Both players have 60 seconds to ready up after a join.
                    </p>
                  </details>
                </form>
              )}
            </div>
            <div className="strike-practice-strip" aria-label="Free game modes">
              <h2>Free modes · no entry fee</h2>
              <div className="strike-practice-row">
                <div className="strike-practice">
                  <Crosshair className="strike-practice-icon" aria-hidden />
                  <div className="strike-practice-copy">
                    <h3>1v1</h3>
                    <p>Practice vs bot</p>
                  </div>
                  {!ready ? (
                    <button type="button" className="strike-secondary" disabled>
                      Checking account…
                    </button>
                  ) : !userId && desktop !== false ? (
                    <Link to="/auth" className="strike-secondary">
                      Sign in to play <ArrowRight size={16} />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="strike-secondary"
                      aria-label="Play Now: 1v1 practice against a bot"
                      disabled={
                        busy ||
                        desktop !== true ||
                        !data?.enabled ||
                        !data.practice_allowed ||
                        (!!data.mine && !data.mine.practice && data.mine.status !== "WAITING")
                      }
                      onClick={() => void practice()}
                    >
                      {data?.practice
                        ? "Resume Practice"
                        : desktop === false
                          ? "Desktop only"
                          : "Play Now"}{" "}
                      <ArrowRight size={16} />
                    </button>
                  )}
                  {error && operation === "practice" && (
                    <p className="strike-error" role="alert">
                      {error}
                    </p>
                  )}
                </div>
                <div className="strike-practice">
                  <CalendarDays className="strike-practice-icon" aria-hidden />
                  <div className="strike-practice-copy">
                    <h3>Plant the Bomb</h3>
                    <p>Bomb Defusal</p>
                  </div>
                  {!ready ? (
                    <button type="button" className="strike-secondary" disabled>
                      Checking account…
                    </button>
                  ) : !userId && desktop !== false ? (
                    <Link to="/auth" className="strike-secondary">
                      Sign in to play <ArrowRight size={16} />
                    </Link>
                  ) : desktop === true ? (
                    <button
                      type="button"
                      className="strike-secondary"
                      aria-label="Play Now: Plant the Bomb practice"
                      disabled={busy}
                      onPointerEnter={warmBombLoadingImage}
                      onFocus={warmBombLoadingImage}
                      onClick={() => void bombPractice()}
                    >
                      {operation === "bomb" && busy ? "Preparing map…" : "Play Now"}{" "}
                      <ArrowRight size={16} />
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="strike-secondary"
                      aria-label="Play Now: Plant the Bomb practice"
                      disabled
                    >
                      {desktop === false ? "Desktop only" : "Play Now"} <ArrowRight size={16} />
                    </button>
                  )}
                </div>
                {error && operation === "bomb" && (
                  <p className="strike-error" role="alert">
                    {error}
                  </p>
                )}
                <div className="strike-practice">
                  <Crown className="strike-practice-icon" aria-hidden />
                  <div className="strike-practice-copy">
                    <h3>Browser Royale</h3>
                    <p>Drop in and survive</p>
                  </div>
                  {!ready ? (
                    <button type="button" className="strike-secondary" disabled>
                      Checking account…
                    </button>
                  ) : !userId && desktop !== false ? (
                    <Link to="/auth" className="strike-secondary">
                      Sign in to play <ArrowRight size={16} />
                    </Link>
                  ) : desktop === true && brAccess.data === true ? (
                    <Link
                      className="strike-secondary"
                      to="/fps-br"
                      onPointerEnter={warmBrLoadingImage}
                      onFocus={warmBrLoadingImage}
                      onClick={warmBrLoadingImage}
                    >
                      Play Now <ArrowRight size={16} />
                    </Link>
                  ) : (
                    <button type="button" className="strike-secondary" disabled>
                      {desktop === false ? "Desktop only" : "Checking access…"}
                    </button>
                  )}
                </div>
              </div>
              <GpuGuideLink />
            </div>
          </aside>
        </div>
      </section>

      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open && !busy) {
            setSelected(null);
            setError(null);
          }
        }}
      >
        <DialogContent
          className="strike-join-dialog"
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogTitle className="strike-join-title">
            {selected && (
              <PlayerAvatar
                name={selected.username}
                src={avatars?.[selected.creator_id]}
                color="#c084fc"
                className="strike-row-avatar rounded-full"
              />
            )}
            Join {selected?.username}?
          </DialogTitle>
          <DialogDescription>
            Review this room’s terms. Joining reserves the entry shown below.
          </DialogDescription>
          {selected && (
            <>
              <p className="strike-join-format">
                Best of {selected.best_of} · First to {(selected.best_of + 1) / 2} round wins
              </p>
              <Quote stake={selected.stake} />
              <p className="strike-fineprint">
                By choosing Join below, you accept this entry, format and 5% fee.
              </p>
              {selectionProblem && (
                <p className="strike-room-warning" role="status">
                  {selectionProblem}
                </p>
              )}
              {blockedReason && !retryingJoin && (
                <p className="strike-room-warning" role="status">
                  {blockedReason}{" "}
                  {mine && (
                    <Link to="/fps/$matchId" params={{ matchId: mine.id }}>
                      Return to your match
                    </Link>
                  )}
                </p>
              )}
              {leaving && !retryingJoin && (
                <p className="strike-fineprint strike-join-note" role="status">
                  {leaving === "practice"
                    ? "Joining ends your practice match against the bot."
                    : `Joining cancels your open ${duelMoney(mine!.stake)} room; its entry is refunded.`}
                </p>
              )}
              {!retryingJoin && !allowed(selected.stake) && data && (
                <p className="strike-room-warning" role="status">
                  This entry is not offered right now. Refresh the lobby and try again.
                </p>
              )}
              {wallet.isError && (
                <p className="strike-room-warning" role="status">
                  We could not check your balance.{" "}
                  <button type="button" onClick={() => void wallet.refetch()}>
                    Try again
                  </button>
                </p>
              )}
              {userId && (
                <p className="strike-fineprint">
                  {wallet.isFetching
                    ? "Checking balance…"
                    : wallet.data
                      ? "Available " +
                        duelMoney(wallet.data.available) +
                        " · Eligible credits included"
                      : "Your balance will be checked before entry."}
                </p>
              )}
              {insufficient && (
                <p className="strike-error" role="status">
                  You need {duelMoney(selected.stake - wallet.data!.available)} more for this entry.{" "}
                  <Link to="/wallet">Open wallet</Link>
                </p>
              )}
              {desktop === false && (
                <p className="strike-fineprint">Join from a desktop with a mouse and keyboard.</p>
              )}
              {error && operation === "join" && (
                <p className="strike-error" role="alert">
                  {error}
                </p>
              )}
              {userId ? (
                <button
                  type="button"
                  className="strike-primary"
                  disabled={
                    busy ||
                    !!selectionProblem ||
                    (!retryingJoin &&
                      (!!blockedReason ||
                        insufficient ||
                        wallet.isPending ||
                        !allowed(selected.stake))) ||
                    desktop !== true
                  }
                  onClick={() => void run(selected)}
                >
                  {busy
                    ? "Joining…"
                    : leaving === "practice" && !retryingJoin
                      ? `Leave practice & join for ${duelMoney(selected.stake)}`
                      : leaving === "room" && !retryingJoin
                        ? `Cancel my room & join for ${duelMoney(selected.stake)}`
                        : `Join for ${duelMoney(selected.stake)}`}
                  <ArrowRight size={16} />
                </button>
              ) : (
                <Link to="/auth" className="strike-primary">
                  Sign in to join
                </Link>
              )}
            </>
          )}
        </DialogContent>
      </Dialog>

      <div className="strike-details">
        {!!data?.live?.length && (
          <section className="strike-live">
            <h2>Live in the arena</h2>
            <p>Public matches · Spectators are delayed by 5 seconds.</p>
            <div>
              {data.live.map((room) => (
                <Link
                  key={room.id}
                  to="/fps/$matchId"
                  params={{ matchId: room.id }}
                  search={{ spectate: true }}
                >
                  Watch {room.username}
                  <ArrowRight size={14} />
                </Link>
              ))}
            </div>
          </section>
        )}
        <section className="strike-rules" id="strike-rules" aria-labelledby="strike-rules-title">
          <div className="strike-rules-heading">
            <div>
              <h2 id="strike-rules-title">Play browser FPS games with no download</h2>
            </div>
            <a href="/how-it-works" className="strike-rules-link">
              How it works <ArrowRight size={14} aria-hidden="true" />
            </a>
          </div>
          <p className="strike-rules-intro">
            Play PvPStrike in your browser with 1v1 duels and 5v5 Bomb Defusal, or explore Project
            Island in Browser Royale, our 3D battle royale. Practise against bots, join team
            matches, or enter a human cash duel. Browser Royale and 5v5 are currently free to play,
            with cash formats coming soon. You’ll need a desktop computer, mouse and keyboard.
          </p>
          <div className="strike-rule-grid">
            <article>
              <Trophy aria-hidden="true" />
              <div>
                <h3>1v1 Duel</h3>
                <p>
                  Practise against a bot or face another player in a cash duel. First to seven round
                  wins takes the match.
                </p>
                <a className="strike-rules-link" href="/fps-1v1">
                  1v1 rules &amp; fees
                </a>
              </div>
            </article>
            <article>
              <ShieldCheck aria-hidden="true" />
              <div>
                <h3>5v5 Bomb Defusal</h3>
                <p>
                  Plant, defend or defuse the bomb in five-player teams. Bots fill empty places.
                  Free practice is available now.
                </p>
                <a className="strike-rules-link" href="/how-it-works#bomb-defusal">
                  How 5v5 works
                </a>
              </div>
            </article>
            <article>
              <Users aria-hidden="true" />
              <div>
                <h3>Browser Royale</h3>
                <p>
                  Explore a 3D island, find equipment and survive the closing zone. Rooms hold up to
                  100 players and bots.
                </p>
                <a className="strike-rules-link" href="/guides/browser-battle-royale">
                  Browser Royale guide
                </a>
                <a className="strike-rules-link" href="/guides/battle-royale-for-beginners">
                  First-match walkthrough
                </a>
              </div>
            </article>
          </div>
          <div className="strike-rules-bottom">
            <nav aria-label="Game information" className="strike-rules-resources">
              <a href="/guides/topics/fps-and-aim">FPS &amp; aim guides</a>
              <a href="/fps/models/ATTRIBUTION.md" target="_blank" rel="noreferrer">
                Asset credits
              </a>
            </nav>
          </div>
          <p className="strike-rules-eligibility">
            Adults only · Desktop mouse and keyboard required
          </p>
        </section>
      </div>
    </div>
  );
}
