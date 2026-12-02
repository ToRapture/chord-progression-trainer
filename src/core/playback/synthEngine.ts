import * as Tonal from "tonal";
import { InstrumentEvent, InstrumentPresetId } from "../instruments/types";
import { midiToFreq, renderInstrumentNote } from "./pcmInstruments";
import {
  clearSampleCache,
  getDecodedSample,
  isSampledPreset,
  loadInstrumentSamples,
  SampledPresetId,
} from "./sampleEngine";

export { midiToFreq };

export function midiToAbsoluteNoteName(midi: number): string {
  const rounded = Math.round(midi);
  return Tonal.Note.fromMidi(rounded) || `MIDI${rounded}`;
}

export function formatChordNoteNames(notes: number[]): string {
  const uniqueSorted = [...new Set(notes.map((n) => Math.round(n)))].sort((a, b) => a - b);
  return uniqueSorted.map(midiToAbsoluteNoteName).join(" ");
}

export function groupChordLogEntries(
  items: { time: number; notes: number[] }[],
  clusterSec: number
): { time: number; notes: number[] }[] {
  if (items.length === 0) return [];
  const sorted = [...items].sort((a, b) => a.time - b.time);
  const groups: { time: number; lastTime: number; notes: number[] }[] = [];

  for (const item of sorted) {
    const last = groups[groups.length - 1];
    if (last && item.time - last.lastTime <= clusterSec) {
      last.notes.push(...item.notes);
      last.lastTime = item.time;
    } else {
      groups.push({ time: item.time, lastTime: item.time, notes: [...item.notes] });
    }
  }

  return groups
    .map((g) => ({ time: g.time, notes: [...new Set(g.notes.map((n) => Math.round(n)))].sort((a, b) => a - b) }))
    .filter((g) => g.notes.length >= 2);
}

export interface ScheduledNote {
  midi: number;
  time: number;
  duration: number;
  velocity?: number;
  preset?: InstrumentPresetId;
  track?: "bass" | "chords" | "melody" | "drone";
}

export interface PlayScheduledOptions {
  mutedTracks?: Set<string>;
  speed?: number;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

type VoiceHandle = {
  stop: (fadeSeconds?: number) => void;
};

let audioCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let compressor: DynamicsCompressorNode | null = null;
let dryGain: GainNode | null = null;
let wetGain: GainNode | null = null;
let reverbHPF: BiquadFilterNode | null = null;
let reverbLPF: BiquadFilterNode | null = null;
let convolver: ConvolverNode | null = null;

const MAX_BUFFER_CACHE = 160;
const bufferCache: Map<string, AudioBuffer> = new Map();

let currentPreset: InstrumentPresetId = "piano";
let activeVoices: Set<VoiceHandle> = new Set();
let droneVoices: Set<VoiceHandle> = new Set();
let scheduledTimers: Set<ReturnType<typeof setTimeout>> = new Set();
let playbackSeq = 0;

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function buildImpulseResponse(ctx: AudioContext, durationSec = 1.25, decay = 3.4): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const impulse = ctx.createBuffer(2, length, sr);

  const earlyTaps: [number, number][] = [
    [0.014, 0.36],
    [0.027, 0.24],
    [0.043, 0.14],
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (sr * 0.016)));
      const white = Math.random() * 2 - 1;
      lp = lp * 0.78 + white * 0.22;
      data[i] = lp * env * 0.42;
    }
    for (const [tapSec, amp] of earlyTaps) {
      const idx = Math.floor((tapSec + (ch === 1 ? 0.003 : 0)) * sr);
      if (idx < length) {
        data[idx] = (data[idx] ?? 0) + amp * (ch === 0 ? 1 : -0.9);
      }
    }
  }
  return impulse;
}

function ensureAudioGraph(): AudioContext | null {
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;

  if (!audioCtx || audioCtx.state === "closed") {
    audioCtx = new Ctor();
    bufferCache.clear();
    clearSampleCache();

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -6;
    compressor.knee.value = 12;
    compressor.ratio.value = 2.5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.18;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.92;

    dryGain = audioCtx.createGain();
    dryGain.gain.value = 0.9;

    wetGain = audioCtx.createGain();
    wetGain.gain.value = 0.16;

    reverbHPF = audioCtx.createBiquadFilter();
    reverbHPF.type = "highpass";
    reverbHPF.frequency.value = 280;
    reverbHPF.Q.value = 0.7;

    reverbLPF = audioCtx.createBiquadFilter();
    reverbLPF.type = "lowpass";
    reverbLPF.frequency.value = 3400;
    reverbLPF.Q.value = 0.6;

    convolver = audioCtx.createConvolver();
    convolver.buffer = buildImpulseResponse(audioCtx, 1.15, 3.5);

    dryGain.connect(compressor);
    wetGain.connect(reverbHPF);
    reverbHPF.connect(reverbLPF);
    reverbLPF.connect(convolver);
    convolver.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);
  }

  return audioCtx;
}

function getCachedNoteBuffer(
  ctx: AudioContext,
  preset: InstrumentPresetId,
  midi: number
): AudioBuffer {
  const roundedMidi = Math.round(midi);
  const key = `${preset}_${roundedMidi}`;
  const existing = bufferCache.get(key);
  if (existing) {
    // Refresh LRU order
    bufferCache.delete(key);
    bufferCache.set(key, existing);
    return existing;
  }

  const renderDur = preset === "strings" || preset === "pad" ? 5.5 : 4.5;
  const pcm = renderInstrumentNote(preset, roundedMidi, renderDur, ctx.sampleRate, 0.82);
  const audioBuf = ctx.createBuffer(1, pcm.length, ctx.sampleRate);
  audioBuf.getChannelData(0).set(pcm);

  if (bufferCache.size >= MAX_BUFFER_CACHE) {
    const oldestKey = bufferCache.keys().next().value;
    if (oldestKey) bufferCache.delete(oldestKey);
  }
  bufferCache.set(key, audioBuf);
  return audioBuf;
}

export async function initAudio(): Promise<void> {
  const ctx = ensureAudioGraph();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    await ctx.resume();
  }
  void loadInstrumentSamples(ctx, "piano");
  if (isSampledPreset(currentPreset) && currentPreset !== "piano") {
    void loadInstrumentSamples(ctx, currentPreset);
  }
}

export function setSynthPreset(preset: InstrumentPresetId): void {
  currentPreset = preset;
  if (audioCtx && audioCtx.state !== "closed" && isSampledPreset(preset)) {
    void loadInstrumentSamples(audioCtx, preset);
  }
}

export function getSynthPreset(): InstrumentPresetId {
  return currentPreset;
}

async function ensurePresetsLoaded(
  ctx: AudioContext,
  presets: Iterable<InstrumentPresetId>
): Promise<void> {
  const sampled = new Set<SampledPresetId>();
  for (const preset of presets) {
    if (isSampledPreset(preset)) {
      sampled.add(preset);
    }
  }
  if (sampled.size === 0) return;
  await Promise.all([...sampled].map((p) => loadInstrumentSamples(ctx, p)));
}

function getWetScale(preset: InstrumentPresetId): number {
  if (preset === "piano") return 0.42;
  if (preset === "guitar") return 0.68;
  if (preset === "strings") return 0.62;
  if (preset === "electric_piano") return 0.55;
  return 1.0;
}

function routeToMaster(
  ctx: AudioContext,
  source: AudioNode,
  panValue: number,
  wetScale: number
): void {
  let outNode: AudioNode = source;
  if (typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(panValue, -0.55, 0.55);
    source.connect(panner);
    outNode = panner;
  }

  if (dryGain) {
    outNode.connect(dryGain);
  }
  if (wetGain && wetScale > 0) {
    const sendGain = ctx.createGain();
    sendGain.gain.value = wetScale;
    outNode.connect(sendGain);
    sendGain.connect(wetGain);
  }
}

function registerCleanup(
  ctx: AudioContext,
  targetSet: Set<VoiceHandle>,
  handle: VoiceHandle,
  endTime: number
): void {
  targetSet.add(handle);
  const cleanupMs = Math.max(60, (endTime - ctx.currentTime + 0.08) * 1000);
  const timer = setTimeout(() => {
    targetSet.delete(handle);
    scheduledTimers.delete(timer);
  }, cleanupMs);
  scheduledTimers.add(timer);
}

function triggerBufferedVoice(
  ctx: AudioContext,
  preset: InstrumentPresetId,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>,
  loopDrone = false
): void {
  const sampled = !loopDrone && isSampledPreset(preset) ? getDecodedSample(preset, midi) : null;
  const src = ctx.createBufferSource();
  let effectiveDur: number;

  if (sampled) {
    src.buffer = sampled.buffer;
    src.playbackRate.setValueAtTime(sampled.playbackRate, startTime);
    effectiveDur = sampled.buffer.duration / sampled.playbackRate;
  } else {
    const buf = getCachedNoteBuffer(ctx, preset, midi);
    src.buffer = buf;
    effectiveDur = buf.duration;
  }

  const presetGainScale =
    preset === "piano"
      ? 0.92
      : preset === "guitar" || preset === "electric_piano"
      ? 0.9
      : preset === "strings"
      ? 0.88
      : 1.0;
  const gainPeak = clamp(velocity, 0.08, 1) * presetGainScale;
  const pan = clamp((midi - 60) / 38, -0.45, 0.45);
  const attackSec = preset === "strings" && !loopDrone ? 0.025 : 0.003;
  const release =
    preset === "strings"
      ? 0.42
      : preset === "pad"
      ? 0.36
      : preset === "guitar"
      ? 0.28
      : 0.24;

  const holdEnd = startTime + Math.max(0.05, duration);
  const endTime = Math.min(startTime + effectiveDur, holdEnd + release);

  const voiceGain = ctx.createGain();
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(gainPeak, startTime + attackSec);

  if (loopDrone) {
    src.loop = true;
    src.loopStart = 1.0;
    src.loopEnd = Math.min(4.2, effectiveDur - 0.2);
  } else {
    const releaseStart = Math.max(startTime + attackSec + 0.002, Math.min(holdEnd, endTime - 0.015));
    voiceGain.gain.setValueAtTime(gainPeak, releaseStart);
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
  }

  src.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan, getWetScale(preset));

  src.start(startTime);
  if (!loopDrone) {
    src.stop(endTime + 0.03);
  }

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.045) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        src.stop(now + fadeSeconds + 0.015);
      } catch {
        // already stopped
      }
    },
  };

  if (loopDrone) {
    targetSet.add(handle);
  } else {
    registerCleanup(ctx, targetSet, handle, endTime);
  }
}

function scheduleChordConsoleLogs(
  ctx: AudioContext,
  groups: { time: number; notes: number[] }[],
  baseNow: number
): void {
  for (const group of groups) {
    const label = formatChordNoteNames(group.notes);
    if (!label) continue;
    const delayMs = Math.max(0, (baseNow + group.time - ctx.currentTime) * 1000);
    if (delayMs <= 25) {
      console.log("[Chord]", label);
    } else {
      const timer = setTimeout(() => {
        console.log("[Chord]", label);
        scheduledTimers.delete(timer);
      }, delayMs);
      scheduledTimers.add(timer);
    }
  }
}

export async function playEvents(
  events: InstrumentEvent[],
  presetId?: InstrumentPresetId
): Promise<void> {
  const reqId = ++playbackSeq;
  await initAudio();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const neededPresets = events.map((e) => presetId ?? e.instrument ?? currentPreset);
  await ensurePresetsLoaded(ctx, neededPresets);
  if (reqId !== playbackSeq) return;

  stopActiveVoicesOnly();
  const baseNow = ctx.currentTime + 0.02;
  const chordGroups = groupChordLogEntries(
    events.map((e) => ({ time: e.time, notes: e.notes })),
    0.16
  );
  scheduleChordConsoleLogs(ctx, chordGroups, baseNow);

  for (const event of events) {
    const preset = presetId ?? event.instrument ?? currentPreset;
    const count = Math.max(1, event.notes.length);
    const polyScale = 1 / Math.sqrt(count);
    for (const midi of event.notes) {
      triggerBufferedVoice(
        ctx,
        preset,
        midi,
        baseNow + event.time,
        event.duration,
        event.velocity * polyScale * 1.05,
        activeVoices,
        false
      );
    }
  }
}

export async function playChord(
  notes: number[],
  duration: number,
  presetId?: InstrumentPresetId,
  velocity = 0.72
): Promise<void> {
  const reqId = ++playbackSeq;
  await initAudio();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const preset = presetId ?? currentPreset;
  await ensurePresetsLoaded(ctx, [preset]);
  if (reqId !== playbackSeq) return;

  stopActiveVoicesOnly();
  const baseNow = ctx.currentTime + 0.02;
  if (new Set(notes.map((n) => Math.round(n))).size >= 2) {
    console.log("[Chord]", formatChordNoteNames(notes));
  }
  const polyScale = 1 / Math.sqrt(Math.max(1, notes.length));
  for (const midi of notes) {
    triggerBufferedVoice(
      ctx,
      preset,
      midi,
      baseNow,
      duration,
      velocity * polyScale * 1.05,
      activeVoices,
      false
    );
  }
}

export async function playScheduledNotes(
  notes: ScheduledNote[],
  options: PlayScheduledOptions = {}
): Promise<void> {
  const reqId = ++playbackSeq;
  await initAudio();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const speed = clamp(options.speed ?? 1, 0.4, 2.0);
  const muted = options.mutedTracks;

  const neededPresets: InstrumentPresetId[] = [];
  for (const note of notes) {
    if (muted && note.track && muted.has(note.track)) {
      continue;
    }
    neededPresets.push(note.preset ?? currentPreset);
  }
  await ensurePresetsLoaded(ctx, neededPresets);
  if (reqId !== playbackSeq) return;

  stopActiveVoicesOnly();
  const baseNow = ctx.currentTime + 0.02;

  const activeLogItems: { time: number; notes: number[] }[] = [];
  for (const note of notes) {
    if (muted && note.track && muted.has(note.track)) {
      continue;
    }
    const preset = note.preset ?? currentPreset;
    const relTime = note.time / speed;
    const time = baseNow + relTime;
    const duration = Math.max(0.08, note.duration / speed);
    const vel = note.velocity ?? 0.72;
    activeLogItems.push({ time: relTime, notes: [note.midi] });
    triggerBufferedVoice(ctx, preset, note.midi, time, duration, vel, activeVoices, false);
  }

  const chordGroups = groupChordLogEntries(activeLogItems, 0.08 / speed);
  scheduleChordConsoleLogs(ctx, chordGroups, baseNow);
}

export async function startDrone(notes: number[], gain = 0.28): Promise<void> {
  await initAudio();
  stopDrone();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const baseNow = ctx.currentTime + 0.02;
  for (const midi of notes) {
    triggerBufferedVoice(ctx, "pad", midi, baseNow, 60, gain, droneVoices, true);
  }
}

export function stopDrone(): void {
  for (const v of droneVoices) {
    v.stop(0.08);
  }
  droneVoices.clear();
}

function stopActiveVoicesOnly(): void {
  for (const v of activeVoices) {
    v.stop(0.045);
  }
  activeVoices.clear();

  for (const t of scheduledTimers) {
    clearTimeout(t);
  }
  scheduledTimers.clear();
}

function stopPlaybackOnly(): void {
  playbackSeq++;
  stopActiveVoicesOnly();
}

export function stop(): void {
  stopPlaybackOnly();
  stopDrone();
}

export function dispose(): void {
  stop();
  bufferCache.clear();
  clearSampleCache();
  if (audioCtx && audioCtx.state !== "closed") {
    void audioCtx.close();
  }
  audioCtx = null;
  masterGain = null;
  compressor = null;
  dryGain = null;
  wetGain = null;
  reverbHPF = null;
  reverbLPF = null;
  convolver = null;
}
