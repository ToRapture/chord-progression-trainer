import { InstrumentEvent, InstrumentPresetId } from "../instruments/types";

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

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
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
let convolver: ConvolverNode | null = null;
let noiseBuffer: AudioBuffer | null = null;

let currentPreset: InstrumentPresetId = "piano";
let activeVoices: Set<VoiceHandle> = new Set();
let droneVoices: Set<VoiceHandle> = new Set();
let scheduledTimers: Set<ReturnType<typeof setTimeout>> = new Set();

function getAudioContextClass(): typeof AudioContext | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

function buildImpulseResponse(ctx: AudioContext, durationSec = 1.45, decay = 3.2): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const impulse = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (ctx.sampleRate * 0.008)));
      const white = Math.random() * 2 - 1;
      // Gentle one-pole lowpass so hall tail sounds warm, not metallic
      lp = lp * 0.68 + white * 0.32;
      data[i] = lp * env * 0.55;
    }
  }
  return impulse;
}

function buildNoiseBuffer(ctx: AudioContext, durationSec = 0.06): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function ensureAudioGraph(): AudioContext | null {
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;

  if (!audioCtx || audioCtx.state === "closed") {
    audioCtx = new Ctor();

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -14;
    compressor.knee.value = 18;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.004;
    compressor.release.value = 0.18;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.85;

    dryGain = audioCtx.createGain();
    dryGain.gain.value = 0.84;

    wetGain = audioCtx.createGain();
    wetGain.gain.value = 0.22;

    convolver = audioCtx.createConvolver();
    convolver.buffer = buildImpulseResponse(audioCtx);

    noiseBuffer = buildNoiseBuffer(audioCtx);

    dryGain.connect(compressor);
    wetGain.connect(convolver);
    convolver.connect(compressor);
    compressor.connect(masterGain);
    masterGain.connect(audioCtx.destination);
  }

  return audioCtx;
}

export async function initAudio(): Promise<void> {
  const ctx = ensureAudioGraph();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    await ctx.resume();
  }
}

export function setSynthPreset(preset: InstrumentPresetId): void {
  currentPreset = preset;
}

export function getSynthPreset(): InstrumentPresetId {
  return currentPreset;
}

function routeToMaster(ctx: AudioContext, source: AudioNode, panValue: number): AudioNode {
  if (typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(panValue, -0.6, 0.6);
    source.connect(panner);
    if (dryGain) panner.connect(dryGain);
    if (wetGain) panner.connect(wetGain);
    return panner;
  }
  if (dryGain) source.connect(dryGain);
  if (wetGain) source.connect(wetGain);
  return source;
}

function triggerAcousticPiano(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 36, -0.45, 0.45);

  // Higher notes decay faster, bass notes ring longer
  const pitchFactor = clamp((84 - midi) / 48, 0.35, 1.6);
  const decayTime = Math.max(0.6, duration * 1.15 * pitchFactor);
  const releaseTime = 0.28;
  const endTime = startTime + duration + releaseTime;

  const voiceGain = ctx.createGain();
  const level = (0.19 * vel) / (1 + Math.max(0, (midi - 60) * 0.008));
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + 0.006);
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.22), startTime + decayTime);
  voiceGain.gain.setValueAtTime(Math.max(0.0002, level * 0.22), startTime + duration);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  const brightFreq = clamp(f0 * (5 + vel * 6), 900, 11000);
  const warmFreq = clamp(f0 * 2.6, 360, 3400);
  lpf.frequency.setValueAtTime(brightFreq, startTime);
  lpf.frequency.exponentialRampToValueAtTime(warmFreq, startTime + Math.min(0.65, duration * 0.8 + 0.12));
  lpf.Q.value = 0.7;

  lpf.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  const oscs: AudioScheduledSourceNode[] = [];
  // Stiffness coefficient B for acoustic piano string inharmonicity
  const B = 0.00014 * Math.pow(2, (midi - 60) / 24);
  const harmonics: [number, number][] = [
    [1, 1.0],
    [2, 0.48],
    [3, 0.24],
    [4, 0.12 * vel],
    [5, 0.065 * vel],
  ];

  for (const [k, amp] of harmonics) {
    const freq = f0 * k * Math.sqrt(1 + B * k * k);
    if (freq > ctx.sampleRate * 0.42) continue;

    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq, startTime);

    const hGain = ctx.createGain();
    hGain.gain.setValueAtTime(amp, startTime);
    // Upper partials decay noticeably faster than the fundamental
    if (k > 1) {
      hGain.gain.exponentialRampToValueAtTime(
        Math.max(0.001, amp * 0.08),
        startTime + Math.max(0.18, decayTime / k)
      );
    }

    osc.connect(hGain);
    hGain.connect(lpf);
    osc.start(startTime);
    osc.stop(endTime + 0.03);
    oscs.push(osc);
  }

  // Slight detuned unison string for warmth
  const unisonOsc = ctx.createOscillator();
  unisonOsc.type = "sine";
  unisonOsc.frequency.setValueAtTime(f0, startTime);
  unisonOsc.detune.setValueAtTime(0.9, startTime);
  const unisonGain = ctx.createGain();
  unisonGain.gain.setValueAtTime(0.45, startTime);
  unisonOsc.connect(unisonGain);
  unisonGain.connect(lpf);
  unisonOsc.start(startTime);
  unisonOsc.stop(endTime + 0.03);
  oscs.push(unisonOsc);

  // Hammer transient burst
  if (noiseBuffer) {
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuffer;
    const bp = ctx.createBiquadFilter();
    bp.type = "bandpass";
    bp.frequency.setValueAtTime(clamp(f0 * 3.5, 600, 4200), startTime);
    bp.Q.value = 1.4;
    const nGain = ctx.createGain();
    nGain.gain.setValueAtTime(0.055 * vel, startTime);
    nGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.015);
    noiseSrc.connect(bp);
    bp.connect(nGain);
    nGain.connect(voiceGain);
    noiseSrc.start(startTime);
    noiseSrc.stop(startTime + 0.02);
    oscs.push(noiseSrc);
  }

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.035) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        for (const o of oscs) {
          try {
            o.stop(now + fadeSeconds + 0.01);
          } catch {
            // already stopped
          }
        }
      } catch {
        // context closed
      }
    },
  };

  targetSet.add(handle);
  const cleanupMs = Math.max(50, (endTime - ctx.currentTime + 0.06) * 1000);
  const timer = setTimeout(() => {
    targetSet.delete(handle);
    scheduledTimers.delete(timer);
  }, cleanupMs);
  scheduledTimers.add(timer);
}

function triggerElectricPiano(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 40, -0.4, 0.4);
  const endTime = startTime + duration + 0.3;

  const voiceGain = ctx.createGain();
  const level = 0.21 * vel;
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + 0.008);
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.45), startTime + Math.max(0.3, duration * 0.85));
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.setValueAtTime(f0, startTime);

  // FM bell tine modulator
  const mod = ctx.createOscillator();
  mod.type = "sine";
  mod.frequency.setValueAtTime(f0 * 2, startTime);
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(f0 * 2.1 * vel, startTime);
  modGain.gain.exponentialRampToValueAtTime(Math.max(0.5, f0 * 0.15), startTime + 0.24);

  // Subtle 4.5Hz tremolo
  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.setValueAtTime(4.5, startTime);
  const lfoGain = ctx.createGain();
  lfoGain.gain.setValueAtTime(0.04, startTime);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);
  lfo.connect(lfoGain);
  lfoGain.connect(voiceGain.gain);
  carrier.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  carrier.start(startTime);
  mod.start(startTime);
  lfo.start(startTime);
  carrier.stop(endTime + 0.02);
  mod.stop(endTime + 0.02);
  lfo.stop(endTime + 0.02);

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.035) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        carrier.stop(now + fadeSeconds + 0.01);
        mod.stop(now + fadeSeconds + 0.01);
        lfo.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  targetSet.add(handle);
  const cleanupMs = Math.max(50, (endTime - ctx.currentTime + 0.06) * 1000);
  const timer = setTimeout(() => {
    targetSet.delete(handle);
    scheduledTimers.delete(timer);
  }, cleanupMs);
  scheduledTimers.add(timer);
}

function triggerPad(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>,
  sustainedIndefinitely = false
): VoiceHandle {
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 48, -0.35, 0.35);
  const attack = 0.09;
  const release = 0.35;
  const endTime = startTime + duration + release;

  const voiceGain = ctx.createGain();
  const level = 0.14 * vel;
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + attack);
  if (!sustainedIndefinitely) {
    voiceGain.gain.setValueAtTime(level, startTime + Math.max(attack, duration));
    voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);
  }

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  lpf.frequency.setValueAtTime(clamp(f0 * 3.2, 420, 2600), startTime);
  lpf.Q.value = 0.8;

  const osc1 = ctx.createOscillator();
  osc1.type = "triangle";
  osc1.frequency.setValueAtTime(f0, startTime);
  osc1.detune.setValueAtTime(-5, startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = "sawtooth";
  osc2.frequency.setValueAtTime(f0, startTime);
  osc2.detune.setValueAtTime(5, startTime);

  const osc2Gain = ctx.createGain();
  osc2Gain.gain.value = 0.35;

  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(f0, startTime);

  osc1.connect(lpf);
  osc2.connect(osc2Gain);
  osc2Gain.connect(lpf);
  sub.connect(lpf);
  lpf.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  osc1.start(startTime);
  osc2.start(startTime);
  sub.start(startTime);

  if (!sustainedIndefinitely) {
    osc1.stop(endTime + 0.03);
    osc2.stop(endTime + 0.03);
    sub.stop(endTime + 0.03);
  }

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.05) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        osc1.stop(now + fadeSeconds + 0.01);
        osc2.stop(now + fadeSeconds + 0.01);
        sub.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  targetSet.add(handle);
  if (!sustainedIndefinitely) {
    const cleanupMs = Math.max(50, (endTime - ctx.currentTime + 0.06) * 1000);
    const timer = setTimeout(() => {
      targetSet.delete(handle);
      scheduledTimers.delete(timer);
    }, cleanupMs);
    scheduledTimers.add(timer);
  }
  return handle;
}

function triggerPluckedGuitar(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 40, -0.35, 0.35);
  const decayTime = Math.max(0.55, duration * 1.05);
  const endTime = startTime + duration + 0.25;

  const voiceGain = ctx.createGain();
  const level = 0.18 * vel;
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + 0.004);
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.14), startTime + decayTime);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  lpf.frequency.setValueAtTime(clamp(f0 * 8, 1200, 7500), startTime);
  lpf.frequency.exponentialRampToValueAtTime(clamp(f0 * 2.1, 320, 1800), startTime + 0.38);
  lpf.Q.value = 1.6;

  const osc1 = ctx.createOscillator();
  osc1.type = "sawtooth";
  osc1.frequency.setValueAtTime(f0, startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = "triangle";
  osc2.frequency.setValueAtTime(f0, startTime);
  osc2.detune.setValueAtTime(1.5, startTime);

  osc1.connect(lpf);
  osc2.connect(lpf);
  lpf.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  osc1.start(startTime);
  osc2.start(startTime);
  osc1.stop(endTime + 0.02);
  osc2.stop(endTime + 0.02);

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.035) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        osc1.stop(now + fadeSeconds + 0.01);
        osc2.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  targetSet.add(handle);
  const cleanupMs = Math.max(50, (endTime - ctx.currentTime + 0.06) * 1000);
  const timer = setTimeout(() => {
    targetSet.delete(handle);
    scheduledTimers.delete(timer);
  }, cleanupMs);
  scheduledTimers.add(timer);
}

function triggerSingleNote(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  preset: InstrumentPresetId,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  switch (preset) {
    case "electric_piano":
      triggerElectricPiano(ctx, midi, startTime, duration, velocity, targetSet);
      break;
    case "pad":
      triggerPad(ctx, midi, startTime, duration, velocity, targetSet, false);
      break;
    case "guitar":
      triggerPluckedGuitar(ctx, midi, startTime, duration, velocity, targetSet);
      break;
    case "piano":
    default:
      triggerAcousticPiano(ctx, midi, startTime, duration, velocity, targetSet);
      break;
  }
}

export async function playEvents(
  events: InstrumentEvent[],
  presetId?: InstrumentPresetId
): Promise<void> {
  await initAudio();
  stopPlaybackOnly();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const baseNow = ctx.currentTime + 0.02;
  for (const event of events) {
    const preset = presetId ?? event.instrument ?? currentPreset;
    const count = Math.max(1, event.notes.length);
    const velScale = count > 3 ? 0.88 : 1;
    for (const midi of event.notes) {
      triggerSingleNote(
        ctx,
        midi,
        baseNow + event.time,
        event.duration,
        preset,
        event.velocity * velScale,
        activeVoices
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
  await initAudio();
  stopPlaybackOnly();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const baseNow = ctx.currentTime + 0.015;
  const preset = presetId ?? currentPreset;
  const velScale = notes.length > 3 ? 0.88 : 1;
  for (const midi of notes) {
    triggerSingleNote(ctx, midi, baseNow, duration, preset, velocity * velScale, activeVoices);
  }
}

export async function playScheduledNotes(
  notes: ScheduledNote[],
  options: PlayScheduledOptions = {}
): Promise<void> {
  await initAudio();
  stopPlaybackOnly();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const speed = clamp(options.speed ?? 1, 0.4, 2.0);
  const muted = options.mutedTracks;
  const baseNow = ctx.currentTime + 0.02;

  for (const note of notes) {
    if (muted && note.track && muted.has(note.track)) {
      continue;
    }
    const preset = note.preset ?? currentPreset;
    const time = baseNow + note.time / speed;
    const duration = Math.max(0.08, note.duration / speed);
    const vel = note.velocity ?? 0.72;
    triggerSingleNote(ctx, note.midi, time, duration, preset, vel, activeVoices);
  }
}

export async function startDrone(notes: number[], gain = 0.28): Promise<void> {
  await initAudio();
  stopDrone();
  const ctx = ensureAudioGraph();
  if (!ctx) return;

  const baseNow = ctx.currentTime + 0.02;
  for (const midi of notes) {
    triggerPad(ctx, midi, baseNow, 60, gain, droneVoices, true);
  }
}

export function stopDrone(): void {
  for (const v of droneVoices) {
    v.stop(0.08);
  }
  droneVoices.clear();
}

function stopPlaybackOnly(): void {
  for (const v of activeVoices) {
    v.stop(0.035);
  }
  activeVoices.clear();

  for (const t of scheduledTimers) {
    clearTimeout(t);
  }
  scheduledTimers.clear();
}

export function stop(): void {
  stopPlaybackOnly();
  stopDrone();
}

export function dispose(): void {
  stop();
  if (audioCtx && audioCtx.state !== "closed") {
    void audioCtx.close();
  }
  audioCtx = null;
  masterGain = null;
  compressor = null;
  dryGain = null;
  wetGain = null;
  convolver = null;
  noiseBuffer = null;
}
