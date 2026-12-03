import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from "@tanstack/react-router";
import { BrAccessGate } from "../src/components/fps/BrAccessGate";
import { StrikeModePicker } from "../src/components/fps/StrikeModePicker";

const state = vi.hoisted(() => ({
  auth: { ready: true, userId: null as string | null },
  access: { data: false as boolean | undefined, isPending: false, isError: false },
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => state.auth }));
vi.mock("@/lib/fps/br/use-access", () => ({ useBrAccess: () => state.access }));
const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });
const render = (element: React.ReactNode) =>
  renderToStaticMarkup(<RouterContextProvider router={router}>{element}</RouterContextProvider>);
const gate = () =>
  render(
    <BrAccessGate>
      <div data-match="mounted">BR match</div>
    </BrAccessGate>,
  );

beforeEach(() => {
  state.auth = { ready: true, userId: null };
  state.access = { data: false, isPending: false, isError: false };
});

describe("BR direct route gate (public release)", () => {
  it("asks anonymous visitors to sign in and never mounts the match", () => {
    state.auth.userId = null;
    expect(gate()).toContain("Sign in");
    expect(gate()).toContain('href="/auth"');
    expect(gate()).not.toContain("data-match");
  });
  it("waits for authentication", () => {
    state.auth.ready = false;
    state.access.isPending = true;
    expect(gate()).toContain("Loading");
    expect(gate()).not.toContain("data-match");
  });
  it("mounts only the fullscreen match for any signed-in player", () => {
    state.auth.userId = "player";
    state.access.data = true;
    expect(gate()).not.toContain("<p");
    expect(gate()).toContain('data-match="mounted"');
  });
  it("a stale positive answer after sign-out does not mount the match", () => {
    state.auth.userId = null;
    state.access.data = true;
    expect(gate()).not.toContain("data-match");
  });
});

describe("BR mode picker", () => {
  it("shows the three modes without a second play button underneath", () => {
    const html = render(<StrikeModePicker mode="duel" onSelect={() => {}} />);
    expect(html).toContain("Browser Royale");
    expect(html).toContain("1v1 Duel");
    expect(html).toContain("Defuse the Bomb");
    expect(html).not.toContain("strike-play-now");
  });
});
