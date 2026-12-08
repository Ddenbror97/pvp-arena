import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
const auth = vi.hoisted(() => ({
  userId: null as string | null,
  profile: null as { username: string } | null,
}));
vi.mock("@/lib/auth", () => ({ useAuth: () => auth }));
import { ProfileCompletionGate } from "../src/components/ProfileCompletionGate";

describe("unfinished OAuth registration", () => {
  it("does not mount game controls until the player has completed their profile", () => {
    auth.userId = "discord-user";
    auth.profile = null;
    const mounted = vi.fn(() => <button>Play</button>);
    const Child = mounted;
    const html = renderToStaticMarkup(
      <ProfileCompletionGate>
        <Child />
      </ProfileCompletionGate>,
    );
    expect(html).toContain("Finish creating your account");
    expect(html).not.toContain("<button");
    expect(mounted).not.toHaveBeenCalled();
    auth.profile = { username: "Player123" };
    expect(
      renderToStaticMarkup(
        <ProfileCompletionGate>
          <Child />
        </ProfileCompletionGate>,
      ),
    ).toContain("Play");
    expect(mounted).toHaveBeenCalledOnce();
  });
  it("keeps public games visible to signed-out visitors", () => {
    auth.userId = null;
    auth.profile = null;
    expect(
      renderToStaticMarkup(<ProfileCompletionGate>Public lobby</ProfileCompletionGate>),
    ).toContain("Public lobby");
  });
});
