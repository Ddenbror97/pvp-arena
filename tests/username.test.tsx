import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

// Owner, 2026-12-07: "make sure username is required to create an account, minimum 3".

// The sign-up server function as the server runs it: its validator, without the transport.
vi.mock("@tanstack/react-start", () => ({
  createServerFn: () => ({
    validator: (validate: (d: unknown) => unknown) => ({
      handler: (handler: unknown) => ({ validate, handler }),
    }),
  }),
}));
vi.mock("@tanstack/react-start/server", () => ({ getRequestHeader: () => null }));
vi.mock("../src/lib/auth-otp/signup.server", () => ({
  startSignup: vi.fn(),
  resendSignupCode: vi.fn(),
  verifySignupCode: vi.fn(),
}));
vi.mock("../src/lib/auth-otp/turnstile.server", () => ({ verifyTurnstile: vi.fn() }));
// The username dialog (Discord sign-ups) drawn in place, for a page with no profile yet.
vi.mock("@/lib/auth", () => ({
  useAuth: () => ({ needsProfile: true, refreshProfile: vi.fn(), session: null }),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { rpc: vi.fn() } }));
vi.mock("@/components/ui/dialog", () => {
  const Pass = ({ children }: { children?: React.ReactNode }) => <div>{children}</div>;
  return {
    Dialog: ({ open, children }: { open: boolean; children?: React.ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: Pass,
    DialogHeader: Pass,
    DialogTitle: Pass,
    DialogDescription: Pass,
  };
});
vi.mock("@/components/promo/PromoCodePanel", () => ({ PromoCodeField: () => null }));

import { USERNAME_HINT, USERNAME_PATTERN, USERNAME_RULE, usernameProblem } from "@/lib/username";
import { startSignupFn } from "../src/lib/auth-otp/signup.functions";
import { ProfileSetupDialog } from "../src/components/ProfileSetupDialog";

const signup = startSignupFn as unknown as { validate: (d: unknown) => unknown };
const form = (username?: unknown) => ({
  email: "player@example.com",
  password: "long-enough-1",
  ...(username === undefined ? {} : { username }),
  ageConfirmed: true,
});

describe("usernames: required for every account, at least 3 characters", () => {
  it("is the database's rule: 3–20 letters, numbers or underscores", () => {
    for (const ok of ["abc", "Abc_123", "___", "x".repeat(20)])
      expect(USERNAME_RULE.test(ok)).toBe(true);
    for (const bad of ["", "a", "ab", "abc!", "a b c", "åäö", "x".repeat(21)])
      expect(USERNAME_RULE.test(bad)).toBe(false);
    // An input's pattern is anchored to the whole value, as the rule is.
    for (const name of ["ab", "abc", "abc!", "x".repeat(21)])
      expect(new RegExp(`^(?:${USERNAME_PATTERN})$`).test(name)).toBe(USERNAME_RULE.test(name));
    // The same rule as the profiles table (username not null, the check) and ensure_profile.
    const table = readFileSync(
      "supabase/migrations/20260923224342_e251cc26-5740-4e92-a808-6ff09a3667a8.sql",
      "utf8",
    );
    expect(table).toContain("username text not null check (username ~ '^[A-Za-z0-9_]{3,20}$')");
  });

  it("says what is wrong as it is typed", () => {
    expect(usernameProblem("")).toBe("At least 3 characters");
    expect(usernameProblem("ab")).toBe("At least 3 characters");
    expect(usernameProblem("abc!")).toBe("Only letters, numbers and underscores");
    expect(usernameProblem("x".repeat(21))).toBe("At most 20 characters");
    expect(usernameProblem("abc")).toBeNull();
  });

  it("the sign-up server refuses an account without one", () => {
    expect(() => signup.validate(form())).toThrow();
    for (const bad of ["", "ab", "abc!"]) expect(() => signup.validate(form(bad))).toThrow();
    expect(signup.validate(form("abc"))).toMatchObject({ username: "abc" });
  });

  it("the sign-up form asks for it before it is sent", () => {
    const page = readFileSync("src/routes/auth.tsx", "utf8");
    const input = page.slice(page.indexOf('id="username"'), page.indexOf('id="username-hint"'));
    for (const attr of [
      "required",
      "minLength={USERNAME_MIN}",
      "maxLength={USERNAME_MAX}",
      "pattern={USERNAME_PATTERN}",
    ])
      expect(input).toContain(attr);
    expect(page).toContain("USERNAME_RULE.test(username)");
  });

  it("a Discord sign-up picks one before anything else, and cannot continue without it", () => {
    const html = renderToStaticMarkup(<ProfileSetupDialog />);
    expect(html).toContain("Pick your username");
    expect(html).toContain(USERNAME_HINT);
    expect(html).toMatch(/<input[^>]*required/);
    expect(html).toMatch(/minLength="3"|minlength="3"/);
    expect(html).toMatch(/<button[^>]*disabled/);
    expect(html).toContain("Finish sign-up");
    const source = readFileSync("src/components/ProfileSetupDialog.tsx", "utf8");
    expect(source).not.toContain("[&>button]:hidden");
    expect(source).toContain("showCloseButton={false}");
  });
});
