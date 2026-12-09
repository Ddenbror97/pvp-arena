import { describe, expect, it } from "vitest";
import { homeVideoResponse } from "../src/lib/home-video.server";

const bytes = new TextEncoder().encode("0123456789");
const env = {
  HOME_MEDIA: {
    head: async () => ({ size: bytes.length, httpEtag: '"original"' }),
    get: async (_key: string, { range }: { range: { offset: number; length: number } }) => ({
      body: new Response(bytes.slice(range.offset, range.offset + range.length)).body!,
    }),
  },
};
const request = (range?: string, method = "GET") =>
  new Request("https://example.com/media/home-gameplay-faststart-v1.mp4", {
    method,
    headers: range ? { range } : {},
  });
describe("original homepage video", () => {
  it("preserves the full file and supports metadata without a body", async () => {
    const full = await homeVideoResponse(request(), env);
    expect(await full!.text()).toBe("0123456789");
    const head = await homeVideoResponse(request(undefined, "HEAD"), env);
    expect(head!.headers.get("Content-Length")).toBe("10");
    expect(await head!.text()).toBe("");
  });
  it.each([
    ["bytes=2-4", "234"],
    ["bytes=8-", "89"],
    ["bytes=-3", "789"],
  ])("streams %s exactly", async (range, expected) => {
    const response = await homeVideoResponse(request(range), env);
    expect(response!.status).toBe(206);
    expect(await response!.text()).toBe(expected);
  });
  it.each(["bytes=20-", "bytes=-0", "bytes=4-2", "bytes=0-1,3-4"])(
    "rejects invalid range %s",
    async (range) => {
      expect((await homeVideoResponse(request(range), env))!.status).toBe(416);
    },
  );
});
