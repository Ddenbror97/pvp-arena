import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import sharp from "sharp";
import { GamePlayerAvatar } from "../src/components/prestige/GamePlayerAvatar";
import { framePhotoWindow } from "../src/components/prestige/frames";

const id = "12345678-1234-1234-1234-123456789abc";

describe("game avatar cosmetics", () => {
  it("uses the equipped identity already cached by chat and reserves the same space while loading", () => {
    const client = new QueryClient();
    const portrait = () =>
      renderToStaticMarkup(
        <QueryClientProvider client={client}>
          <GamePlayerAvatar userId={id} name="Player" size={44} />
        </QueryClientProvider>,
      );
    const before = portrait();
    client.setQueryData(
      ["prestige-identities", [id]],
      [{ user_id: id, frame: "void", crown: "crown-diamond", level: 12, tier: "Veteran" }],
    );
    const after = portrait();
    expect(after).toContain("frame-void");
    expect(after).toContain("crown-diamond");
    const padding = (html: string) => html.match(/padding-top:([^;"]+)/)?.[1];
    expect(padding(after)).toBe(padding(before));
    expect(padding(before)).toBeTruthy();
    client.clear();
  });

  it.each(["stone", "nature", "tidal", "glitch", "void", "nebula", "dragonfire", "orbit", "angel"])(
    "%s fills the artwork's transparent opening on both axes",
    async (key) => {
      const { data, info } = await sharp(
        new URL(`../src/assets/prestige/frame-${key}.webp`, import.meta.url).pathname.replace(
          /^\/(\w:)/,
          "$1",
        ),
      )
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      const box = framePhotoWindow(key);
      const cx = Math.round((box.left + box.width / 2) * info.width);
      const cy = Math.round((box.top + box.height / 2) * info.height);
      const alpha = (x: number, y: number) => data[(y * info.width + x) * 4 + 3]!;
      let left = cx,
        right = cx,
        top = cy,
        bottom = cy;
      while (left > 0 && alpha(left - 1, cy) < 128) left--;
      while (right < info.width - 1 && alpha(right + 1, cy) < 128) right++;
      while (top > 0 && alpha(cx, top - 1) < 128) top--;
      while (bottom < info.height - 1 && alpha(cx, bottom + 1) < 128) bottom++;
      expect(box.left * info.width).toBeLessThanOrEqual(left);
      expect((box.left + box.width) * info.width).toBeGreaterThanOrEqual(right);
      expect(box.top * info.height).toBeLessThanOrEqual(top);
      expect((box.top + box.height) * info.height).toBeGreaterThanOrEqual(bottom);
    },
  );
});
