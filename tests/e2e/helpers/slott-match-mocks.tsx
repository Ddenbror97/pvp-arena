/* eslint-disable react-refresh/only-export-components -- standalone test boundaries, not a hot-reload module */
// External boundaries only. The match, timing, reels and effects are production components.
import type { ReactNode } from "react";
import type { QueryClient } from "@tanstack/react-query";

const fixture = () =>
  (
    window as unknown as {
      slotFixture: {
        client: QueryClient;
        resolveRequest?: (value: unknown) => void;
      };
    }
  ).slotFixture;
export const useAuth = () => ({ userId: "host", profile: { username: "Host" } });
export const useBotConfig = () => ({ data: { slott: false }, isSuccess: true });
export const usePrestigeIdentities = () => new Map();
export const PlayerPrestigeIdentity = () => null;
export const Link = ({ children }: { children: ReactNode }) => <a>{children}</a>;
export const useNavigate = () => () => {};
export const serverOffset = () => 0;
export const useServerClock = () => Date.now;
export const useWalletRealtime = () => {};
export const useSlotRealtime = () => {};
export const fetchSlotGame = () => fixture().client.getQueryData(["slot", 1]);
export const fetchSlotSpins = () => fixture().client.getQueryData(["slot-spins", 1]);
export const fetchSlotBonuses = () => [];
export const slotSpin = () =>
  new Promise((resolve) => {
    fixture().resolveRequest = resolve;
  });
export const fetchOpenSlots = () => [];
export const slotCreate = () => {};
export const slotCallBot = () => {};
export const slotJoin = () => {};
export const seatOf = (g: { creator_id: string; opponent_id: string }, id: string) =>
  id === g.creator_id ? "A" : id === g.opponent_id ? "B" : null;
export const turnSeat = (n: number) => (n % 2 ? "A" : "B");
export const winAmount = () => 190;
export const emitSound = () => {};
export const bindSlotAudio = () => () => {};
export const playBombSfx = () => {};
export const playHitSfx = () => {};
export const playMatchSfx = () => {};
export const playReelSpin = () => () => {};
export const playStingSfx = () => {};
export const playTallySfx = () => {};
