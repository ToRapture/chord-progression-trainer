import { InstrumentPresetId } from "../instruments/types";

export type SampledPresetId = "piano" | "guitar" | "strings" | "electric_piano";

export interface SampleEntry {
  midi: number;
  file: string;
}

export const SAMPLE_MANIFESTS: Record<SampledPresetId, readonly SampleEntry[]> = {
  piano: [
    { midi: 33, file: "A1.mp3" },
    { midi: 36, file: "C2.mp3" },
    { midi: 39, file: "Ds2.mp3" },
    { midi: 42, file: "Fs2.mp3" },
    { midi: 45, file: "A2.mp3" },
    { midi: 48, file: "C3.mp3" },
    { midi: 51, file: "Ds3.mp3" },
    { midi: 54, file: "Fs3.mp3" },
    { midi: 57, file: "A3.mp3" },
    { midi: 60, file: "C4.mp3" },
    { midi: 63, file: "Ds4.mp3" },
    { midi: 66, file: "Fs4.mp3" },
    { midi: 69, file: "A4.mp3" },
    { midi: 72, file: "C5.mp3" },
    { midi: 75, file: "Ds5.mp3" },
    { midi: 78, file: "Fs5.mp3" },
    { midi: 81, file: "A5.mp3" },
    { midi: 84, file: "C6.mp3" },
  ],
  guitar: [
    { midi: 38, file: "D2.mp3" },
    { midi: 40, file: "E2.mp3" },
    { midi: 42, file: "Fs2.mp3" },
    { midi: 44, file: "Gs2.mp3" },
    { midi: 46, file: "As2.mp3" },
    { midi: 48, file: "C3.mp3" },
    { midi: 50, file: "D3.mp3" },
    { midi: 52, file: "E3.mp3" },
    { midi: 54, file: "Fs3.mp3" },
    { midi: 56, file: "Gs3.mp3" },
    { midi: 58, file: "As3.mp3" },
    { midi: 60, file: "C4.mp3" },
    { midi: 62, file: "D4.mp3" },
    { midi: 64, file: "E4.mp3" },
    { midi: 66, file: "Fs4.mp3" },
    { midi: 68, file: "Gs4.mp3" },
    { midi: 70, file: "As4.mp3" },
    { midi: 72, file: "C5.mp3" },
    { midi: 74, file: "D5.mp3" },
  ],
  strings: [
    { midi: 36, file: "C2.mp3" },
    { midi: 40, file: "E2.mp3" },
    { midi: 43, file: "G2.mp3" },
    { midi: 47, file: "B2.mp3" },
    { midi: 50, file: "D3.mp3" },
    { midi: 53, file: "F3.mp3" },
    { midi: 55, file: "G3.mp3" },
    { midi: 59, file: "B3.mp3" },
    { midi: 62, file: "D4.mp3" },
    { midi: 65, file: "F4.mp3" },
    { midi: 69, file: "A4.mp3" },
    { midi: 72, file: "C5.mp3" },
    { midi: 76, file: "E5.mp3" },
    { midi: 79, file: "G5.mp3" },
    { midi: 83, file: "B5.mp3" },
    { midi: 86, file: "D6.mp3" },
  ],
  electric_piano: [
    { midi: 35, file: "B1.mp3" },
    { midi: 40, file: "E2.mp3" },
    { midi: 45, file: "A2.mp3" },
    { midi: 50, file: "D3.mp3" },
    { midi: 55, file: "G3.mp3" },
    { midi: 59, file: "B3.mp3" },
    { midi: 62, file: "D4.mp3" },
    { midi: 65, file: "F4.mp3" },
    { midi: 71, file: "B4.mp3" },
    { midi: 76, file: "E5.mp3" },
    { midi: 81, file: "A5.mp3" },
    { midi: 86, file: "D6.mp3" },
  ],
};

export function isSampledPreset(preset: InstrumentPresetId): preset is SampledPresetId {
  return (
    preset === "piano" ||
    preset === "guitar" ||
    preset === "strings" ||
    preset === "electric_piano"
  );
}

export function findNearestSample(
  preset: SampledPresetId,
  targetMidi: number
): { midi: number; file: string; playbackRate: number } {
  const entries = SAMPLE_MANIFESTS[preset];
  let best = entries[0]!;
  let bestDist = Math.abs(targetMidi - best.midi);

  for (let i = 1; i < entries.length; i++) {
    const entry = entries[i]!;
    const dist = Math.abs(targetMidi - entry.midi);
    if (dist < bestDist) {
      best = entry;
      bestDist = dist;
    }
  }

  return {
    midi: best.midi,
    file: best.file,
    playbackRate: Math.pow(2, (targetMidi - best.midi) / 12),
  };
}

export function getSampleUrl(preset: SampledPresetId, file: string): string {
  const rawBase = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? "/";
  const base = rawBase.endsWith("/") ? rawBase : `${rawBase}/`;
  return `${base}samples/${preset}/${file}`;
}

let cachedCtx: AudioContext | null = null;
const decodedBuffers: Map<SampledPresetId, Map<number, AudioBuffer>> = new Map();
const inFlightLoads: Map<SampledPresetId, Promise<boolean>> = new Map();

function syncCacheContext(ctx: AudioContext): void {
  if (cachedCtx !== ctx) {
    decodedBuffers.clear();
    inFlightLoads.clear();
    cachedCtx = ctx;
  }
}

export async function loadInstrumentSamples(
  ctx: AudioContext,
  preset: SampledPresetId
): Promise<boolean> {
  syncCacheContext(ctx);

  const existing = decodedBuffers.get(preset);
  if (existing && existing.size > 0) {
    return true;
  }

  const inflight = inFlightLoads.get(preset);
  if (inflight) {
    return inflight;
  }

  if (typeof fetch !== "function") {
    return false;
  }

  const loadPromise = (async () => {
    const entries = SAMPLE_MANIFESTS[preset];
    const map = new Map<number, AudioBuffer>();

    await Promise.all(
      entries.map(async (entry) => {
        try {
          const url = getSampleUrl(preset, entry.file);
          const res = await fetch(url);
          if (!res.ok) return;
          const arrayBuffer = await res.arrayBuffer();
          const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
          map.set(entry.midi, audioBuffer);
        } catch {
          // Skip individual failed sample; nearest neighbor or PCM fallback will cover
        }
      })
    );

    if (cachedCtx !== ctx) {
      return false;
    }

    if (map.size > 0) {
      decodedBuffers.set(preset, map);
      return true;
    }

    console.warn(`[sampleEngine] Failed to decode any samples for preset "${preset}", using PCM fallback.`);
    inFlightLoads.delete(preset);
    return false;
  })();

  inFlightLoads.set(preset, loadPromise);
  try {
    return await loadPromise;
  } finally {
    if (inFlightLoads.get(preset) === loadPromise) {
      inFlightLoads.delete(preset);
    }
  }
}

export function getDecodedSample(
  preset: SampledPresetId,
  targetMidi: number
): { buffer: AudioBuffer; playbackRate: number } | null {
  const map = decodedBuffers.get(preset);
  if (!map || map.size === 0) return null;

  let bestMidi: number | null = null;
  let bestDist = Infinity;
  let bestBuffer: AudioBuffer | null = null;

  for (const [midi, buffer] of map.entries()) {
    const dist = Math.abs(targetMidi - midi);
    if (dist < bestDist) {
      bestDist = dist;
      bestMidi = midi;
      bestBuffer = buffer;
    }
  }

  if (bestMidi === null || !bestBuffer) return null;

  return {
    buffer: bestBuffer,
    playbackRate: Math.pow(2, (targetMidi - bestMidi) / 12),
  };
}

export function clearSampleCache(): void {
  cachedCtx = null;
  decodedBuffers.clear();
  inFlightLoads.clear();
}
