import { useQuery } from "@tanstack/react-query";
import { useAuth } from "@/lib/auth";
import { fetchFpsQueueStatus } from "./api";

/** Only the site-wide owner enables polling; other consumers observe the same cache. */
export function useFpsQueue(enabled = false) {
  const { userId } = useAuth();
  return useQuery({
    queryKey: ["fps-queue", userId],
    queryFn: fetchFpsQueueStatus,
    enabled: enabled && !!userId,
    refetchInterval: (q) => {
      const cash = q.state.data?.cash;
      if (cash?.status === "WAITING" || cash?.ready_deadline) return 2000;
      // Idle: every 30 s while the tab is visible. A hidden tab stops polling until it is
      // focused again (refetch on focus), so it no longer asks twice a minute all day.
      return typeof document !== "undefined" && document.hidden ? false : 30000;
    },
    // In the queue or a ready check, keep polling in a background tab (the ready deadline).
    refetchIntervalInBackground: true,
    staleTime: 1000,
    retry: 1,
  });
}
