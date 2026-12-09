import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { uploadFirst } from "@/lib/fps/br/update-range";

/** One reused update range (memory and garbage collection audit, 2026-12-09). */
describe("uploadFirst", () => {
  it("asks for the first `count` values, as clearUpdateRanges + addUpdateRange did", () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(64), 16);
    a.addUpdateRange(32, 16);
    const v0 = a.version;
    uploadFirst(a, 48);
    expect(a.updateRanges).toEqual([{ start: 0, count: 48 }]);
    expect(a.version).toBe(v0 + 1);
  });

  it("keeps the same range object from one call to the next (no garbage)", () => {
    const a = new THREE.InstancedBufferAttribute(new Float32Array(64), 16);
    uploadFirst(a, 16);
    const first = a.updateRanges[0];
    // (three empties the list once it has uploaded.)
    a.clearUpdateRanges();
    uploadFirst(a, 32);
    expect(a.updateRanges.length).toBe(1);
    expect(a.updateRanges[0]).toBe(first);
    expect(a.updateRanges[0]).toEqual({ start: 0, count: 32 });
  });

  it("works on an interleaved buffer (the grass's instances)", () => {
    const b = new THREE.InstancedInterleavedBuffer(new Float32Array(110), 11);
    const v0 = b.version;
    uploadFirst(b, 55);
    expect(b.updateRanges).toEqual([{ start: 0, count: 55 }]);
    expect(b.version).toBe(v0 + 1);
  });
});
