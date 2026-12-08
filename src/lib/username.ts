/**
 * The username every account needs (owner, 2026-12-07: "username is required to create an
 * account, minimum 3"): 3–20 letters, numbers or underscores. The database holds the same rule
 * (`profiles_username_check`, and `ensure_profile`, which creates no profile without one), so a
 * form can only explain it early, never loosen it.
 */
export const USERNAME_RULE = /^[A-Za-z0-9_]{3,20}$/;
/** The rule as an input's `pattern` (the browser anchors it to the whole value). */
export const USERNAME_PATTERN = "[A-Za-z0-9_]{3,20}";
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 20;
export const USERNAME_HINT = "3–20 letters, numbers or underscores";

/** What is wrong with a username as typed, in a few words, or null when it is fine. */
export function usernameProblem(name: string): string | null {
  if (name.length < USERNAME_MIN) return `At least ${USERNAME_MIN} characters`;
  if (name.length > USERNAME_MAX) return `At most ${USERNAME_MAX} characters`;
  if (!USERNAME_RULE.test(name)) return "Only letters, numbers and underscores";
  return null;
}
