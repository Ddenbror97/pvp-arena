import { execFileSync } from "node:child_process";

/**
 * The match server's island is baked by the site build (scripts/br/bake-server-world.mjs), and
 * its files are not in git. The tests that run the real Worker (br-runtime, br-own-worker,
 * anti-cheat runtime, br-worker-memory) read them as a room does, so they are baked before
 * the suite: about fifteen seconds on a clean checkout, a second when they are current.
 */
export default function setup() {
  execFileSync(process.execPath, ["scripts/br/bake-server-world.mjs"], { stdio: "inherit" });
}
