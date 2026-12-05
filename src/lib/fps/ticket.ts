import { isCharacterSkinId, type CharacterSkinId } from "./character-skins";
import { WEAPON_SKINS, isWeaponSkinId, type SkinnableGun, type WeaponSkinId } from "./weapon-skins";
import { isParachuteSkinId, type ParachuteSkinId } from "./parachute-skins";
import { isBackpackSkinId, type BackpackSkinId } from "./backpack-skins";

export type Admission = {
  v: 2;
  /** 1v1 duel rooms accept only "fps-duel"; Bomb Defusal rooms only "fps-bomb"; battle royale
   * rooms only "fps-br". */
  aud: "fps-duel" | "fps-bomb" | "fps-br";
  matchId: string;
  sub: string;
  role: "player" | "spectator";
  nonce: string;
  exp: number;
  sessionId: string;
  authExpiresAt: number;
  /** Bomb Defusal and battle royale: display name shown to the other players (sanitised by the room). */
  name?: string;
  /** Public profile image, presentation only; never used for authorization. */
  avatar?: string;
  /**
   * The character skin to draw this player in (character-skins.ts), resolved and ownership-checked
   * by the app server (fps_character_skin) before signing. Absent: the default. Cosmetic only.
   */
  skin?: CharacterSkinId;
  /**
   * Weapon skins per gun (weapon-skins.ts), resolved and ownership-checked by the app server
   * (fps_weapon_skins) before signing. Absent: none. Cosmetic only.
   */
  wskins?: Partial<Record<SkinnableGun, WeaponSkinId>>;
  /**
   * Battle royale: the parachute skin (parachute-skins.ts), resolved and ownership-checked by the
   * app server (fps_parachute_skin) like the character skin. Absent: the default canopy.
   */
  chute?: ParachuteSkinId;
  /**
   * Battle royale: the backpack skin (backpack-skins.ts), resolved and ownership-checked by the
   * app server (fps_backpack_skin) like the parachute. Absent: the packs as modelled.
   */
  pack?: BackpackSkinId;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const encode = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
const decode = (s: string) =>
  Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
async function key(secret: string) {
  if (secret.length < 32) throw new Error("FPS runtime key must contain at least 32 characters");
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  );
}

export async function signAdmission(claims: Admission, secret: string): Promise<string> {
  const body = encode(new TextEncoder().encode(JSON.stringify(claims)));
  const sig = await crypto.subtle.sign("HMAC", await key(secret), new TextEncoder().encode(body));
  return `${body}.${encode(new Uint8Array(sig))}`;
}

export async function verifyAdmission(
  token: string,
  secret: string,
  now = Date.now(),
  audience: Admission["aud"] = "fps-duel",
): Promise<Admission | null> {
  if (token.length > 2048) return null;
  try {
    const parts = token.split(".");
    if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
    if (
      !(await crypto.subtle.verify(
        "HMAC",
        await key(secret),
        decode(parts[1]),
        new TextEncoder().encode(parts[0]),
      ))
    )
      return null;
    const c = JSON.parse(new TextDecoder().decode(decode(parts[0]))) as Admission;
    if (
      c.v !== 2 ||
      c.aud !== audience ||
      !UUID.test(c.matchId) ||
      !UUID.test(c.sub) ||
      !UUID.test(c.nonce) ||
      !UUID.test(c.sessionId) ||
      !Number.isSafeInteger(c.authExpiresAt) ||
      c.authExpiresAt <= now ||
      c.exp > c.authExpiresAt ||
      !["player", "spectator"].includes(c.role) ||
      !Number.isSafeInteger(c.exp) ||
      c.exp <= now ||
      c.exp > now + 65_000
    )
      return null;
    // An unknown skin id (a newer app, a retired skin) is not a reason to refuse the player:
    // they are drawn in the default.
    if (c.skin !== undefined && (!isCharacterSkinId(c.skin) || c.skin === "default")) delete c.skin;
    if (c.wskins !== undefined) {
      const kept: Partial<Record<SkinnableGun, WeaponSkinId>> = {};
      if (c.wskins && typeof c.wskins === "object")
        for (const [gun, id] of Object.entries(c.wskins))
          if (isWeaponSkinId(id) && WEAPON_SKINS[id].gun === gun) kept[gun as SkinnableGun] = id;
      if (Object.keys(kept).length) c.wskins = kept;
      else delete c.wskins;
    }
    if (c.chute !== undefined && (!isParachuteSkinId(c.chute) || c.chute === "default"))
      delete c.chute;
    if (c.pack !== undefined && (!isBackpackSkinId(c.pack) || c.pack === "default")) delete c.pack;
    return c;
  } catch {
    return null;
  }
}

export async function equalSecret(a: string, b: string): Promise<boolean> {
  if (b.length < 32 || a.length > 256) return false;
  const hashes = await Promise.all(
    [a, b].map((s) => crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))),
  );
  const left = new Uint8Array(hashes[0]!),
    right = new Uint8Array(hashes[1]!);
  let difference = 0;
  for (let i = 0; i < left.length; i++) difference |= left[i]! ^ right[i]!;
  return difference === 0;
}
