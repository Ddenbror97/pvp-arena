import { MeshoptDecoder } from "three/addons/libs/meshopt_decoder.module.js";

/**
 * The meshopt decoder, decoding off the main thread (2026-12-07). The island's models and the
 * skins are meshopt-compressed; three's decoder unpacks them in the page's own thread unless it
 * is given workers, and a skin file's vertex and index buffers were a fifth of what a newly seen
 * skin cost there (about 9 ms of 45 on the sandbox, more on a laptop's slower cores), as are the
 * buildings' LOD files streamed in during a match. With workers the unpacking runs beside the
 * game and the page only receives the result. Started once per page; where there is no Worker
 * (tests, tools) the decoder decodes in the calling thread, as before.
 */
let started = false;
export function meshoptDecoder(): typeof MeshoptDecoder {
  if (!started && typeof Worker !== "undefined" && typeof navigator !== "undefined") {
    started = true;
    // Two on a four-thread laptop, never more than four.
    const threads = navigator.hardwareConcurrency || 4;
    // (Not a React hook: three's name for starting the decoder's workers.)
    const startWorkers = MeshoptDecoder.useWorkers.bind(MeshoptDecoder);
    try {
      startWorkers(Math.max(1, Math.min(4, Math.floor(threads / 2))));
    } catch {
      // (No worker could be made: decoded in this thread, as before.)
    }
  }
  return MeshoptDecoder;
}
