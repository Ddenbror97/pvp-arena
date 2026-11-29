import { CollisionCoordinates } from "./collision-coordinates";

const TYPES = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array };
type Packed = null | boolean | number | string | Packed[] | { [key: string]: Packed };
export type ServerWorldManifest = { format: 1; revision: string; chunks: string[]; tables: Packed };

/** Deployment-only encoder. Sections are aligned and kept below Cloudflare's asset limit. */
export function encodeServerWorld(tables: Record<string, unknown>, revision: string) {
  const chunks: Uint8Array[] = [];
  let chunk = new Uint8Array(16 * 1024 * 1024),
    offset = 0;
  function finish() {
    chunks.push(chunk.slice(0, offset));
    chunk = new Uint8Array(chunk.length);
    offset = 0;
  }
  function encode(value: unknown): Packed {
    if (
      value === null ||
      typeof value === "string" ||
      typeof value === "number" ||
      typeof value === "boolean"
    )
      return value;
    if (ArrayBuffer.isView(value)) {
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      if (bytes.length > chunk.length)
        throw new Error("Server collision section exceeds asset limit");
      offset = Math.ceil(offset / 8) * 8;
      if (offset + bytes.length > chunk.length) finish();
      const at = offset;
      chunk.set(bytes, at);
      offset += bytes.length;
      return {
        type: value.constructor.name,
        chunk: chunks.length,
        offset: at,
        bytes: bytes.length,
      };
    }
    if (value instanceof Map)
      return { type: "Map", entries: [...value].map(([k, v]) => [encode(k), encode(v)]) };
    if (value instanceof CollisionCoordinates)
      return { type: "CollisionCoordinates", fields: encode({ ...value }) };
    if (Array.isArray(value)) return value.map(encode);
    if (typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
    throw new Error("Unsupported server collision value");
  }
  const data = encode(tables);
  finish();
  return {
    chunks,
    manifest: {
      format: 1,
      revision,
      chunks: [] as string[],
      tables: data,
    } satisfies ServerWorldManifest,
  };
}

/** Views refer directly to the downloaded bytes, avoiding a second copy of the world. */
export function decodeServerWorld(
  manifest: ServerWorldManifest,
  chunks: ArrayBuffer[],
  revision: string,
): Record<string, unknown> {
  if (
    manifest.format !== 1 ||
    manifest.revision !== revision ||
    chunks.length !== manifest.chunks.length
  )
    throw new Error("Server collision bake does not match the island");
  function decode(value: Packed): unknown {
    if (value === null || typeof value !== "object") return value;
    if (Array.isArray(value)) return value.map(decode);
    if (typeof value["type"] === "string" && value["type"] in TYPES) {
      const Ctor = TYPES[value["type"] as keyof typeof TYPES];
      const buffer = chunks[value["chunk"] as number];
      return new Ctor(
        buffer!,
        value["offset"] as number,
        (value["bytes"] as number) / Ctor.BYTES_PER_ELEMENT,
      );
    }
    if (value["type"] === "Map")
      return new Map((value["entries"] as Packed[][]).map(([k, v]) => [decode(k!), decode(v!)]));
    if (value["type"] === "CollisionCoordinates")
      return Object.assign(new CollisionCoordinates(0), decode(value["fields"]!) as object);
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
  }
  return decode(manifest.tables) as Record<string, unknown>;
}
