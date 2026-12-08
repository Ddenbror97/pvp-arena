import { STEP_VARIANTS, type FootstepSurface } from "./footstep-surfaces";
import { materialFootstep } from "./footsteps";
import { fetchFpsAsset } from "./asset-cache";
import { OPUS_COPIES } from "./audio-opus";

/**
 * What the two PvPStrike audio engines share (audio.ts for the 1v1 and Defuse the Bomb,
 * br/br-audio.ts for the Battle Royale): the output chain, sample loading and the footstep
 * surface variants. Each engine keeps its own mix levels and cues.
 */
export type MasterMix = {
  gain: number;
  threshold: number;
  ratio: number;
  knee?: number;
  attack?: number;
  release?: number;
};

/** master gain → compressor → the speakers. Unset compressor values keep the browser's. */
export function masterChain(context: AudioContext, mix: MasterMix) {
  const master = context.createGain(),
    compressor = context.createDynamicsCompressor();
  master.gain.value = mix.gain;
  compressor.threshold.value = mix.threshold;
  if (mix.knee !== undefined) compressor.knee.value = mix.knee;
  compressor.ratio.value = mix.ratio;
  if (mix.attack !== undefined) compressor.attack.value = mix.attack;
  if (mix.release !== undefined) compressor.release.value = mix.release;
  master.connect(compressor);
  compressor.connect(context.destination);
  return { master, compressor };
}

/**
 * An Ogg Opus clip of exactly OPUS_PROBE_SAMPLES at 48 kHz (a quiet 1 kHz tone): the encoder's
 * delay (pre-skip) and an end inside the second packet are both in it. Made with
 * `ffmpeg -f lavfi -i sine=frequency=1000:sample_rate=48000:duration=1
 * -af atrim=end_sample=700,volume=-30dB -ac 1 -c:a libopus -b:a 24k -application audio
 * -frame_duration 20 -map_metadata -1 -fflags +bitexact -flags:a +bitexact -f ogg`.
 */
export const OPUS_PROBE =
  "T2dnUwACAAAAAAAAAAAAAAAAAAAAAAIotXIBE09wdXNIZWFkAQE4AYC7AAAAAABPZ2dTAAAAAAAAAAAAAAAAAAABAAAASZW+VAEuT3B1c1RhZ3MGAAAAZmZtcGVnAQAAABQAAABlbmNvZGVyPUxhdmMgbGlib3B1c09nZ1MABPQDAAAAAAAAAAAAAAIAAAAR5UpiAj8keAHPV0XB9FyrpKooGj9I9/08sTbDRfJ0PRmqfUHT35PB17h5Po6O4E4SBJXSj8hj08vjuNmOkiIZyHdyz3+5eALyAD/5mdtswj0tl0f+0w2GUYmqMr0xa188NdbI4wDPoIPq";
export const OPUS_PROBE_SAMPLES = 700;
let opusExact: Promise<boolean> | null = null;
/**
 * Whether this browser decodes Ogg Opus exactly: the clip above comes back with its own length
 * (at the context's rate), so its start and its end were both trimmed as the file says. Chrome,
 * Edge and Firefox do (audio audit 2026-12-08). Safari decodes Ogg Opus badly or not at all, and
 * the test spares its players a recording that starts late or comes with a gap: they get the
 * WAV, as before. Asked once a page; a failure of any kind is a no.
 */
export function decodesOpusExactly(context: BaseAudioContext): Promise<boolean> {
  return (opusExact ??= (async () => {
    try {
      const bytes = Uint8Array.from(atob(OPUS_PROBE), (c) => c.charCodeAt(0));
      const buffer = await context.decodeAudioData(bytes.buffer);
      const want = (OPUS_PROBE_SAMPLES * buffer.sampleRate) / 48000;
      return Math.abs(buffer.length - want) <= 2;
    } catch {
      return false;
    }
  })());
}
/** For tests: ask the browser again. */
export function forgetOpusCheck() {
  opusExact = null;
}

/**
 * One recorded sample, decoded. Rejects when the file is missing or not audio.
 *
 * A WAV with an Ogg Opus copy beside it (audio-opus.ts; scripts/fps/build-opus-audio.mjs: the
 * 42 recordings of 40 kB or more, 8.1 MB of WAV in 1.6 MB of Opus) is fetched as the copy where
 * the browser decodes Opus exactly, and as the WAV otherwise, or if the copy cannot be had or
 * decoded (a part-deployed site): the same recording, the same length to the sample.
 */
export async function fetchSample(context: BaseAudioContext, url: string): Promise<AudioBuffer> {
  const name = url.slice(url.lastIndexOf("/") + 1);
  if (OPUS_COPIES.has(name) && (await decodesOpusExactly(context)))
    try {
      const copy = await fetchFpsAsset(url.slice(0, -".wav".length) + ".opus");
      if (copy.ok) return await context.decodeAudioData(await copy.arrayBuffer());
    } catch {
      // The WAV, below.
    }
  const response = await fetchFpsAsset(url);
  if (!response.ok) throw Error("AUDIO_UNAVAILABLE");
  return context.decodeAudioData(await response.arrayBuffer());
}

/** A recorded footstep as it sounds on each surface: [surface, buffer]. */
export function footstepVariants(
  context: BaseAudioContext,
  step: AudioBuffer,
): Array<[FootstepSurface, AudioBuffer]> {
  return STEP_VARIANTS.map((surface) => {
    const samples = materialFootstep(step.getChannelData(0), step.sampleRate, surface);
    const variant = context.createBuffer(1, samples.length, step.sampleRate);
    variant.copyToChannel(samples, 0);
    return [surface, variant];
  });
}
