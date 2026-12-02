import { createFileRoute, redirect } from "@tanstack/react-router";

/** Prestige is now Rewards: old links and bookmarks keep working. */
export const Route = createFileRoute("/prestige")({
  beforeLoad: () => {
    throw redirect({ to: "/rewards", search: true, hash: true, statusCode: 301, replace: true });
  },
});
