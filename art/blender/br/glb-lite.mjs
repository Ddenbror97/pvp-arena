/**
 * Reading and writing the island's model files without @gltf-transform (art/blender/package.json):
 * only meshoptimizer, which the repository installs (package.json devDependencies). For small
 * passes that add a few faces to a near LOD (close_bay_gaps.mjs).
 *
 *  - readGlb(path): the document's JSON, every buffer view decoded (EXT_meshopt_compression).
 *  - attribute(glb, accessor): an accessor's elements as numbers (dequantized when normalized).
 *  - writeGlb(path, json, primitives): the document again with each primitive's attributes and
 *    indices replaced by the arrays given, written as float32 (colours as 8-bit), packed with
 *    EXT_meshopt_compression (and its fallback), images and materials as they were.
 *
 * KHR_mesh_quantization is kept in the list if it was there (other primitives may be quantized
 * still), the node's transform unchanged: positions stay in the node's units.
 */
import fs from "node:fs";
import { MeshoptDecoder, MeshoptEncoder } from "meshoptimizer";

await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);

const SIZE = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 };
const COMPONENTS = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const GETTER = {
  5120: "getInt8",
  5121: "getUint8",
  5122: "getInt16",
  5123: "getUint16",
  5125: "getUint32",
  5126: "getFloat32",
};
const RANGE = { 5120: 127, 5121: 255, 5122: 32767, 5123: 65535 };

export function readGlb(path) {
  const b = fs.readFileSync(path);
  const jsonLength = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + jsonLength).toString());
  const binLength = b.length > 20 + jsonLength ? b.readUInt32LE(20 + jsonLength) : 0;
  const bin = b.subarray(28 + jsonLength, 28 + jsonLength + binLength);
  const views = json.bufferViews.map((v) => {
    const ext = v.extensions?.EXT_meshopt_compression;
    if (ext) {
      const source = bin.subarray(ext.byteOffset ?? 0, (ext.byteOffset ?? 0) + ext.byteLength);
      const out = new Uint8Array(ext.count * ext.byteStride);
      MeshoptDecoder.decodeGltfBuffer(
        out,
        ext.count,
        ext.byteStride,
        source,
        ext.mode,
        ext.filter ?? "NONE",
      );
      return { bytes: out, stride: ext.byteStride };
    }
    return {
      bytes: new Uint8Array(bin.buffer, bin.byteOffset + (v.byteOffset ?? 0), v.byteLength),
      stride: v.byteStride,
    };
  });
  return { json, views };
}

/** An accessor's elements, flat. */
export function attribute(glb, index) {
  const a = glb.json.accessors[index];
  const view = glb.views[a.bufferView];
  const n = COMPONENTS[a.type];
  const size = SIZE[a.componentType];
  const stride = view.stride ?? n * size;
  const dv = new DataView(view.bytes.buffer, view.bytes.byteOffset, view.bytes.byteLength);
  const out = new Array(a.count * n);
  for (let k = 0; k < a.count; k++)
    for (let c = 0; c < n; c++) {
      let x = dv[GETTER[a.componentType]]((a.byteOffset ?? 0) + k * stride + c * size, true);
      if (a.normalized) x = Math.max(x / RANGE[a.componentType], -1);
      out[k * n + c] = x;
    }
  return out;
}

/**
 * Write the document with new data for some primitives: `primitives` maps a primitive (the
 * object in json.meshes[].primitives) to { attributes: { NAME: { type, values } }, indices }.
 * Every other primitive's data is carried over as it was decoded.
 */
export function writeGlb(path, glb, primitives) {
  const json = structuredClone(glb.json);
  const original = glb.json;
  const raw = []; // [bytes, stride, count, mode, target]
  const accessors = [];
  const add = (bytes, stride, count, mode, target, accessor) => {
    raw.push({ bytes, stride, count, mode, target });
    accessors.push({ ...accessor, bufferView: raw.length - 1, byteOffset: undefined });
    return accessors.length - 1;
  };
  // What the primitives that are not rewritten use, copied element by element.
  const carry = (index, target) => {
    const a = original.accessors[index];
    const view = glb.views[a.bufferView];
    const n = COMPONENTS[a.type];
    const size = SIZE[a.componentType];
    const stride = view.stride ?? n * size;
    const tight = Math.ceil((n * size) / 4) * 4;
    const isIndex = target === 34963;
    const elementSize = isIndex ? size : tight;
    const out = new Uint8Array(a.count * elementSize);
    for (let k = 0; k < a.count; k++)
      out.set(
        view.bytes.subarray(
          (a.byteOffset ?? 0) + k * stride,
          (a.byteOffset ?? 0) + k * stride + n * size,
        ),
        k * elementSize,
      );
    const { byteOffset: _o, bufferView: _v, ...rest } = a;
    return add(
      out,
      elementSize,
      a.count,
      isIndex ? "TRIANGLES" : "ATTRIBUTES",
      isIndex ? 34963 : 34962,
      rest,
    );
  };
  for (const [mi, mesh] of original.meshes.entries())
    for (const [pi, p] of mesh.primitives.entries()) {
      const out = json.meshes[mi].primitives[pi];
      const data = primitives.get(p);
      if (!data) {
        for (const [name, index] of Object.entries(p.attributes))
          out.attributes[name] = carry(index, 34962);
        if (p.indices !== undefined) out.indices = carry(p.indices, 34963);
        continue;
      }
      for (const [name, { type, values, colour }] of Object.entries(data.attributes)) {
        const n = COMPONENTS[type];
        const count = values.length / n;
        if (colour) {
          // Colours as normalized 8-bit, four to an element.
          const bytes = new Uint8Array(count * 4);
          for (let k = 0; k < count; k++)
            for (let c = 0; c < 4; c++)
              bytes[k * 4 + c] = Math.round(Math.min(1, Math.max(0, values[k * n + c] ?? 1)) * 255);
          out.attributes[name] = add(bytes, 4, count, "ATTRIBUTES", 34962, {
            componentType: 5121,
            normalized: true,
            count,
            type: "VEC4",
          });
          continue;
        }
        const f = Float32Array.from(values);
        const min = [],
          max = [];
        for (let c = 0; c < n; c++) {
          let lo = Infinity,
            hi = -Infinity;
          for (let k = 0; k < count; k++) {
            lo = Math.min(lo, f[k * n + c]);
            hi = Math.max(hi, f[k * n + c]);
          }
          min.push(lo);
          max.push(hi);
        }
        out.attributes[name] = add(new Uint8Array(f.buffer), n * 4, count, "ATTRIBUTES", 34962, {
          componentType: 5126,
          count,
          type,
          ...(name === "POSITION" ? { min, max } : {}),
        });
      }
      const big = Math.max(...data.indices) > 65535;
      const idx = big ? Uint32Array.from(data.indices) : Uint16Array.from(data.indices);
      out.indices = add(
        new Uint8Array(idx.buffer),
        big ? 4 : 2,
        idx.length,
        "TRIANGLES",
        34963,
        { componentType: big ? 5125 : 5123, count: idx.length, type: "SCALAR" },
      );
    }
  // Pack: each view meshopt-encoded into buffer 0, its plain bytes as the fallback buffer 1.
  const packed = [];
  let offset = 0,
    fallback = 0;
  json.bufferViews = raw.map((r) => {
    // (Index buffers: a multiple of 3 indices; attribute strides a multiple of 4.)
    const encoded =
      r.mode === "TRIANGLES"
        ? MeshoptEncoder.encodeGltfBuffer(
            r.stride === 2
              ? new Uint16Array(r.bytes.buffer, r.bytes.byteOffset, r.count)
              : new Uint32Array(r.bytes.buffer, r.bytes.byteOffset, r.count),
            r.count,
            r.stride,
            "TRIANGLES",
          )
        : MeshoptEncoder.encodeGltfBuffer(r.bytes, r.count, r.stride, "ATTRIBUTES");
    const at = offset;
    packed.push(encoded);
    offset += encoded.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) packed.push(new Uint8Array(pad));
    offset += pad;
    const view = {
      buffer: 1,
      byteOffset: fallback,
      byteLength: r.bytes.length,
      ...(r.mode === "ATTRIBUTES" ? { byteStride: r.stride } : {}),
      target: r.target,
      extensions: {
        EXT_meshopt_compression: {
          buffer: 0,
          byteOffset: at,
          byteLength: encoded.length,
          byteStride: r.stride,
          mode: r.mode,
          count: r.count,
        },
      },
    };
    fallback += Math.ceil(r.bytes.length / 4) * 4;
    return view;
  });
  json.accessors = accessors.map((a) => {
    const { byteOffset: _o, ...rest } = a;
    return rest;
  });
  // Images stay where they were (uri), so buffers only hold the geometry.
  json.buffers = [
    { byteLength: offset },
    { byteLength: fallback, extensions: { EXT_meshopt_compression: { fallback: true } } },
  ];
  for (const list of ["extensionsUsed", "extensionsRequired"]) {
    const set = new Set(json[list] ?? []);
    set.add("EXT_meshopt_compression");
    json[list] = [...set];
  }
  let js = Buffer.from(JSON.stringify(json));
  js = Buffer.concat([js, Buffer.alloc((4 - (js.length % 4)) % 4, 0x20)]);
  const bin = Buffer.concat(packed.map((p) => Buffer.from(p.buffer, p.byteOffset, p.byteLength)));
  const head = Buffer.alloc(12);
  head.write("glTF", 0);
  head.writeUInt32LE(2, 4);
  head.writeUInt32LE(12 + 8 + js.length + 8 + bin.length, 8);
  const jh = Buffer.alloc(8);
  jh.writeUInt32LE(js.length, 0);
  jh.write("JSON", 4);
  const bh = Buffer.alloc(8);
  bh.writeUInt32LE(bin.length, 0);
  bh.write("BIN\0", 4);
  fs.writeFileSync(path, Buffer.concat([head, jh, js, bh, bin]));
}
