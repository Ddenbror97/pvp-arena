import { describe, expect, it } from "vitest";
import {
  crouchPressed,
  newStanceKeys,
  pronePressed,
  stanceCleared,
} from "../src/lib/fps/br/stance-keys";

// The battle royale's Crouch (C) and Prone (Z) are pressed, not held, each on its own key
// (owner, 2026-11-29). What each press asks the room for, from each stance.
const asked = (k: { crouch: boolean; prone: boolean }) => [k.crouch, k.prone];

describe("battle royale stance keys", () => {
  it("Crouch: a press crouches and it stays; another gets up", () => {
    const k = newStanceKeys();
    crouchPressed(k);
    expect(asked(k)).toEqual([true, false]);
    crouchPressed(k);
    expect(asked(k)).toEqual([false, false]);
  });

  it("two quick presses of Crouch never lie down", () => {
    const k = newStanceKeys();
    crouchPressed(k);
    crouchPressed(k);
    crouchPressed(k);
    expect(asked(k)).toEqual([true, false]);
  });

  it("Prone: down from the feet or a crouch, and up onto the feet", () => {
    const k = newStanceKeys();
    pronePressed(k, true);
    expect(asked(k)).toEqual([false, true]);
    pronePressed(k, true);
    expect(asked(k)).toEqual([false, false]);
    crouchPressed(k);
    pronePressed(k, true);
    expect(asked(k)).toEqual([false, true]);
  });

  it("lying: Crouch gets up to a crouch", () => {
    const k = newStanceKeys();
    pronePressed(k, true);
    crouchPressed(k);
    expect(asked(k)).toEqual([true, false]);
  });

  it("where the body may not lie down, Prone changes nothing (a crouch stays a crouch)", () => {
    const k = newStanceKeys();
    crouchPressed(k);
    pronePressed(k, false);
    expect(asked(k)).toEqual([true, false]);
    // (Getting up needs no room to lie in.)
    const lying = newStanceKeys();
    pronePressed(lying, true);
    pronePressed(lying, false);
    expect(asked(lying)).toEqual([false, false]);
  });

  it("a jump clears both", () => {
    const k = newStanceKeys();
    pronePressed(k, true);
    stanceCleared(k);
    expect(asked(k)).toEqual([false, false]);
    crouchPressed(k);
    stanceCleared(k);
    expect(asked(k)).toEqual([false, false]);
  });
});
