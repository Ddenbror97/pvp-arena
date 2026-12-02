import {
  isCharacterSkinId,
  skinForMode,
  type CharacterSkinId,
  type SkinMode,
} from "./character-skins";

type Rpc = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => PromiseLike<{ data: unknown; error: unknown }>;
};

/**
 * The character skin a player may wear in this match (server side, before the admission ticket
 * is signed): fps_character_skin answers from the database, as the caller (auth.uid()): the skin
 * they asked for if they own it (or, for testing, if they are an admin), else the skin they have
 * equipped in the Locker and own, else none; only a skin enabled for this mode. Any failure (the function not yet migrated, a timeout) is the
 * default: a cosmetic never stops a player joining.
 */
export async function resolveCharacterSkin(
  supabase: unknown,
  requested: unknown,
  mode: SkinMode,
): Promise<CharacterSkinId> {
  try {
    const want = isCharacterSkinId(requested) && requested !== "default" ? requested : null;
    const { data, error } = await (supabase as Rpc).rpc("fps_character_skin", {
      p_requested: want,
      p_mode: mode,
    });
    if (error) return "default";
    return skinForMode(data, mode);
  } catch {
    return "default";
  }
}

/** The ticket claim for a resolved skin (nothing for the default). */
export const skinClaim = (skin: CharacterSkinId) => (skin === "default" ? {} : { skin });
