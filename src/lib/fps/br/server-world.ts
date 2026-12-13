import { InstancedBoxes } from "./collision-boxes";
import {
  BakedCollisionCoordinates,
  CollisionCoordinates,
  type BakedArray,
} from "./collision-coordinates";

const TYPES = { Uint8Array, Uint16Array, Uint32Array, Int32Array, Float32Array, Float64Array };
type Packed = null | boolean | number | string | Packed[] | { [key: string]: Packed };
export type ServerWorldManifest = { format: 1; revision: string; chunks: string[]; tables: Packed };
/**
 * The whole server island (server-island.ts): the collision tables and everything else a room
 * needs, so a cold room computes nothing. `chunks` begins with the tables' own chunks, which
 * the format 1 manifest lists alone.
 *
 * Format 3 (island-v3.json, 2026-12-13): the collision world's tables as StaticWorld keeps them
 * since (instanced boxes, packed cell lists, flag bits). Format 2 (island-v2.json) has them as
 * before; the bake still writes it for the rooms of the Worker deployed before, and a newer
 * room reads it when the site has not been deployed with format 3 yet (StaticWorld.
 * upgradeTables).
 */
export type ServerIslandManifest = {
  format: 2 | 3;
  revision: string;
  chunks: string[];
  tables: Packed;
  island: Packed;
};

/** The island's section a room reads once (server-island.ts): kept apart from the rest. */
const ASSEMBLY = "assembly";

/**
 * Deployment-only encoder. Sections are aligned and kept below Cloudflare's asset limit.
 * With `island`, its sections go in chunks of their own after the tables' (`tableChunks` of
 * them), and `islandManifest` describes both.
 */
export function encodeServerWorld(
  tables: Record<string, unknown>,
  revision: string,
  island?: Record<string, unknown>,
  /** The island manifest's format: 3, or 2 for tables of the older format (legacyTables). */
  format: 2 | 3 = 3,
) {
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
    if (value instanceof InstancedBoxes)
      return { type: "InstancedBoxes", fields: encode({ ...value }) };
    // A restored world's coordinates are views of a bake: bakes are made from built worlds.
    if (value instanceof BakedCollisionCoordinates)
      throw new Error("Baked collision coordinates cannot be baked again");
    if (Array.isArray(value)) return value.map(encode);
    if (typeof value === "object")
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)]));
    throw new Error("Unsupported server collision value");
  }
  const data = encode(tables);
  finish();
  const tableChunks = chunks.length;
  let islandData: Packed = null;
  if (island) {
    // The sections a room reads once and drops go in chunks of their own, after the rest: a
    // view keeps its whole chunk alive, so a chunk is freed only when nothing in it is kept.
    const { [ASSEMBLY]: assembly, ...kept } = island;
    const packedKept = encode(kept) as { [key: string]: Packed };
    if (offset) finish();
    islandData =
      assembly === undefined ? packedKept : { ...packedKept, [ASSEMBLY]: encode(assembly) };
    if (offset) finish();
  }
  return {
    chunks,
    tableChunks,
    manifest: {
      format: 1,
      revision,
      chunks: [] as string[],
      tables: data,
    } satisfies ServerWorldManifest,
    islandManifest: {
      format,
      revision,
      chunks: [] as string[],
      tables: data,
      island: islandData,
    } satisfies ServerIslandManifest,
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
  return unpack(manifest.tables, chunks) as Record<string, unknown>;
}

/** The tables and the island's own sections of a format 2 bake, as views of the chunks. */
export function decodeServerIsland(
  manifest: ServerIslandManifest,
  chunks: ArrayBuffer[],
  revision: string,
): { tables: Record<string, unknown>; island: Record<string, unknown> } {
  if (
    (manifest.format !== 2 && manifest.format !== 3) ||
    manifest.revision !== revision ||
    chunks.length !== manifest.chunks.length
  )
    throw new Error("Server island bake does not match the island");
  return {
    tables: unpack(manifest.tables, chunks) as Record<string, unknown>,
    island: unpack(manifest.island, chunks) as Record<string, unknown>,
  };
}

function unpack(packed: Packed, chunks: ArrayBuffer[]): unknown {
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
    if (value["type"] === "InstancedBoxes")
      // Its arrays are views of the chunks: read where they lie.
      return new InstancedBoxes(
        decode(value["fields"]!) as ConstructorParameters<typeof InstancedBoxes>[0],
      );
    if (value["type"] === "CollisionCoordinates") {
      // Read in place: no object or views a page (BakedCollisionCoordinates). A layout that
      // cannot be read so gets each page's own views, as before.
      const fields = value["fields"] as { length: number; pages: Packed[] };
      return (
        BakedCollisionCoordinates.read(
          fields.length,
          fields.pages as unknown as { values: BakedArray; codes?: BakedArray }[],
          chunks,
        ) ?? Object.assign(new CollisionCoordinates(0), decode(value["fields"]!) as object)
      );
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, decode(v)]));
  }
  return decode(packed);
}
