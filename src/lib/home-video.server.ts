const PATH = "/media/home-gameplay-faststart-v1.mp4";
type Bucket = {
  head(key: string): Promise<{ size: number; httpEtag: string } | null>;
  get(
    key: string,
    options: { range: { offset: number; length: number } },
  ): Promise<{ body: ReadableStream } | null>;
};

/** Stream the unmodified original with byte ranges; never buffer the entire video. */
export async function homeVideoResponse(request: Request, env: unknown): Promise<Response | null> {
  if (new URL(request.url).pathname !== PATH) return null;
  if (request.method !== "GET" && request.method !== "HEAD")
    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
  const bucket =
    (env as { HOME_MEDIA?: Bucket } | undefined)?.HOME_MEDIA ??
    (globalThis as { __env__?: { HOME_MEDIA?: Bucket } }).__env__?.HOME_MEDIA;
  if (!bucket) return new Response(null, { status: 503 });
  const key = "home-gameplay-faststart-v1.mp4";
  const meta = await bucket.head(key);
  if (!meta) return new Response(null, { status: 404 });
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Accept-Ranges": "bytes",
    "Cache-Control": "public, max-age=31536000, immutable",
    ETag: meta.httpEtag,
    "Content-Length": String(meta.size),
  });
  if (request.method === "HEAD") return new Response(null, { headers });
  let start = 0,
    end = meta.size - 1;
  const range = request.headers.get("range");
  const useRange =
    range &&
    (!request.headers.has("if-range") || request.headers.get("if-range") === meta.httpEtag);
  if (useRange) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match || (!match[1] && !match[2]))
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${meta.size}` },
      });
    start = match[1] ? Number(match[1]) : Math.max(0, meta.size - Number(match[2]));
    end = match[1] && match[2] ? Math.min(Number(match[2]), end) : end;
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start > end ||
      start >= meta.size
    )
      return new Response(null, {
        status: 416,
        headers: { "Content-Range": `bytes */${meta.size}` },
      });
    headers.set("Content-Range", `bytes ${start}-${end}/${meta.size}`);
    headers.set("Content-Length", String(end - start + 1));
  }
  const object = await bucket.get(key, { range: { offset: start, length: end - start + 1 } });
  if (!object) return new Response(null, { status: 404 });
  return new Response(object.body, { status: useRange ? 206 : 200, headers });
}
