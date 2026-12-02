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
let reverbLPF: BiquadFilterNode | null = null;
let convolver: ConvolverNode | null = null;
let noiseBuffer: AudioBuffer | null = null;
let pianoWave: PeriodicWave | null = null;
let ksBufferCache: Map<number, AudioBuffer> = new Map();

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

function buildImpulseResponse(ctx: AudioContext, durationSec = 1.8, decay = 3.0): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const impulse = ctx.createBuffer(2, length, sr);

  const earlyTaps: [number, number][] = [
    [0.014, 0.42],
    [0.027, 0.28],
    [0.043, 0.18],
  ];

  for (let ch = 0; ch < 2; ch++) {
    const data = impulse.getChannelData(ch);
    let lp = 0;
    for (let i = 0; i < length; i++) {
      const t = i / length;
      const env = Math.pow(1 - t, decay) * (1 - Math.exp(-i / (sr * 0.015)));
      const white = Math.random() * 2 - 1;
      lp = lp * 0.74 + white * 0.26;
      data[i] = lp * env * 0.48;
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

function buildNoiseBuffer(ctx: AudioContext, durationSec = 0.05): AudioBuffer {
  const length = Math.floor(ctx.sampleRate * durationSec);
  const buf = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = Math.random() * 2 - 1;
  }
  return buf;
}

function getPianoWave(ctx: AudioContext): PeriodicWave {
  if (pianoWave) return pianoWave;
  // Warm grand-piano harmonic profile (10 harmonics)
  const imag = new Float32Array([
    0, 1.0, 0.56, 0.34, 0.2, 0.12, 0.075, 0.045, 0.025, 0.015, 0.009,
  ]);
  const real = new Float32Array(imag.length);
  pianoWave = ctx.createPeriodicWave(real, imag, { disableNormalization: false });
  return pianoWave;
}

function getKarplusStrongBuffer(ctx: AudioContext, midi: number): AudioBuffer {
  const roundedMidi = Math.round(midi);
  const cached = ksBufferCache.get(roundedMidi);
  if (cached) return cached;

  const sr = ctx.sampleRate;
  const freq = midiToFreq(roundedMidi);
  const durationSec = clamp(2.8 - (roundedMidi - 48) * 0.025, 1.6, 3.2);
  const totalSamples = Math.floor(sr * durationSec);

  const buf = ctx.createBuffer(1, totalSamples, sr);
  const out = buf.getChannelData(0);

  // Fractional delay length for exact 12-TET tuning
  const exactN = sr / freq;
  const N = Math.max(2, Math.floor(exactN));
  const frac = exactN - N;

  // Initialize delay line with warm lowpassed noise + pluck position comb filter
  const delayLine = new Float32Array(N + 2);
  let lpInit = 0;
  for (let i = 0; i < N + 2; i++) {
    const white = Math.random() * 2 - 1;
    lpInit = lpInit * 0.55 + white * 0.45;
    delayLine[i] = lpInit;
  }

  // Pluck-position comb filter (~22% along the string) for acoustic body tone
  const pickOffset = Math.max(1, Math.floor(N * 0.22));
  const pluckedInit = new Float32Array(N + 2);
  for (let i = 0; i < N + 2; i++) {
    const delayed = i >= pickOffset ? delayLine[i - pickOffset]! : 0;
    pluckedInit[i] = (delayLine[i]! - delayed * 0.72) * 0.75;
  }

  // Pitch-scaled damping: bass strings ring longer, treble decays slightly faster
  const decay = clamp(0.9968 - Math.max(0, roundedMidi - 60) * 0.00012, 0.992, 0.9972);
  let writeIdx = 0;
  let prevSample = pluckedInit[N - 1] ?? 0;

  for (let i = 0; i < totalSamples; i++) {
    if (i < N) {
      out[i] = pluckedInit[i]!;
      continue;
    }

    const idxA = (writeIdx + N) % N;
    const idxB = (writeIdx + N - 1) % N;
    const rawA = pluckedInit[idxA]!;
    const rawB = pluckedInit[idxB]!;
    const interp = rawA * (1 - frac) + rawB * frac;

    const filtered = 0.5 * (interp + prevSample) * decay;
    prevSample = interp;
    pluckedInit[writeIdx] = filtered;
    out[i] = filtered;

    writeIdx = (writeIdx + 1) % N;
  }

  // Normalize gently
  let peak = 0.001;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i]!);
    if (a > peak) peak = a;
  }
  const norm = 0.75 / peak;
  for (let i = 0; i < totalSamples; i++) {
    out[i] = out[i]! * norm;
  }

  ksBufferCache.set(roundedMidi, buf);
  return buf;
}

function ensureAudioGraph(): AudioContext | null {
  const Ctor = getAudioContextClass();
  if (!Ctor) return null;

  if (!audioCtx || audioCtx.state === "closed") {
    audioCtx = new Ctor();
    pianoWave = null;
    ksBufferCache.clear();

    compressor = audioCtx.createDynamicsCompressor();
    compressor.threshold.value = -15;
    compressor.knee.value = 18;
    compressor.ratio.value = 3.5;
    compressor.attack.value = 0.005;
    compressor.release.value = 0.2;

    masterGain = audioCtx.createGain();
    masterGain.gain.value = 0.88;

    dryGain = audioCtx.createGain();
    dryGain.gain.value = 0.84;

    wetGain = audioCtx.createGain();
    wetGain.gain.value = 0.26;

    reverbLPF = audioCtx.createBiquadFilter();
    reverbLPF.type = "lowpass";
    reverbLPF.frequency.value = 2600;
    reverbLPF.Q.value = 0.6;

    convolver = audioCtx.createConvolver();
    convolver.buffer = buildImpulseResponse(audioCtx);

    noiseBuffer = buildNoiseBuffer(audioCtx);

    dryGain.connect(compressor);
    wetGain.connect(reverbLPF);
    reverbLPF.connect(convolver);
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

function routeToMaster(ctx: AudioContext, source: AudioNode, panValue: number): void {
  if (typeof ctx.createStereoPanner === "function") {
    const panner = ctx.createStereoPanner();
    panner.pan.value = clamp(panValue, -0.55, 0.55);
    source.connect(panner);
    if (dryGain) panner.connect(dryGain);
    if (wetGain) panner.connect(wetGain);
  } else {
    if (dryGain) source.connect(dryGain);
    if (wetGain) source.connect(wetGain);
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

  const pitchFactor = clamp((86 - midi) / 46, 0.4, 1.75);
  const promptDecay = Math.min(duration * 0.45, 0.35 * pitchFactor);
  const sustainDecay = Math.max(0.75, duration * 1.15 * pitchFactor);
  const releaseTime = 0.32;
  const endTime = startTime + duration + releaseTime;

  const voiceGain = ctx.createGain();
  const level = (0.24 * vel) / (1 + Math.max(0, (midi - 60) * 0.006));
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + 0.006);
  // Dual-stage decay: initial prompt drop then singing piano aftersound
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0004, level * 0.52), startTime + Math.max(0.08, promptDecay));
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0002, level * 0.16), startTime + sustainDecay);
  voiceGain.gain.setValueAtTime(Math.max(0.0002, level * 0.16), startTime + duration);
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  // Soundboard body warmth + mild nasal dip + dynamic brightness lowpass
  const bodyWarmth = ctx.createBiquadFilter();
  bodyWarmth.type = "peaking";
  bodyWarmth.frequency.value = 220;
  bodyWarmth.gain.value = 2.5;
  bodyWarmth.Q.value = 0.9;

  const nasalDip = ctx.createBiquadFilter();
  nasalDip.type = "peaking";
  nasalDip.frequency.value = 1100;
  nasalDip.gain.value = -2.0;
  nasalDip.Q.value = 1.2;

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  const brightFreq = clamp(f0 * (7 + vel * 6), 1400, 9500);
  const warmFreq = clamp(f0 * 2.4, 340, 2600);
  lpf.frequency.setValueAtTime(brightFreq, startTime);
  lpf.frequency.exponentialRampToValueAtTime(warmFreq, startTime + Math.min(0.7, duration * 0.75 + 0.15));
  lpf.Q.value = 0.65;

  lpf.connect(bodyWarmth);
  bodyWarmth.connect(nasalDip);
  nasalDip.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  const oscs: AudioScheduledSourceNode[] = [];
  const wave = getPianoWave(ctx);

  // 3-string unison choir
  for (const detuneCents of [-1.1, 0, 1.1]) {
    const osc = ctx.createOscillator();
    osc.setPeriodicWave(wave);
    osc.frequency.setValueAtTime(f0, startTime);
    osc.detune.setValueAtTime(detuneCents, startTime);
    const g = ctx.createGain();
    g.gain.value = detuneCents === 0 ? 0.42 : 0.29;
    osc.connect(g);
    g.connect(lpf);
    osc.start(startTime);
    osc.stop(endTime + 0.04);
    oscs.push(osc);
  }

  // Subtle inharmonic 2nd partial shimmer
  const B = 0.00014 * Math.pow(2, (midi - 60) / 24);
  const f2 = f0 * 2 * Math.sqrt(1 + B * 4);
  if (f2 < ctx.sampleRate * 0.42) {
    const shimmer = ctx.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.setValueAtTime(f2, startTime);
    const sGain = ctx.createGain();
    sGain.gain.setValueAtTime(0.14 * vel, startTime);
    sGain.gain.exponentialRampToValueAtTime(0.001, startTime + Math.max(0.2, sustainDecay * 0.5));
    shimmer.connect(sGain);
    sGain.connect(lpf);
    shimmer.start(startTime);
    shimmer.stop(endTime + 0.04);
    oscs.push(shimmer);
  }

  // Soft felt hammer thump
  const thump = ctx.createOscillator();
  thump.type = "sine";
  thump.frequency.setValueAtTime(165, startTime);
  thump.frequency.exponentialRampToValueAtTime(65, startTime + 0.018);
  const thumpGain = ctx.createGain();
  thumpGain.gain.setValueAtTime(0.045 * vel, startTime);
  thumpGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.02);
  thump.connect(thumpGain);
  thumpGain.connect(voiceGain);
  thump.start(startTime);
  thump.stop(startTime + 0.025);
  oscs.push(thump);

  if (noiseBuffer) {
    const felt = ctx.createBufferSource();
    felt.buffer = noiseBuffer;
    const feltLPF = ctx.createBiquadFilter();
    feltLPF.type = "lowpass";
    feltLPF.frequency.value = 1800;
    const fGain = ctx.createGain();
    fGain.gain.setValueAtTime(0.025 * vel, startTime);
    fGain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.011);
    felt.connect(feltLPF);
    feltLPF.connect(fGain);
    fGain.connect(voiceGain);
    felt.start(startTime);
    felt.stop(startTime + 0.016);
    oscs.push(felt);
  }

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.04) {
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

  registerCleanup(ctx, targetSet, handle, endTime);
}

function triggerOrchestralStrings(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 40, -0.45, 0.45);
  const attack = Math.min(0.18, duration * 0.35);
  const release = 0.42;
  const endTime = startTime + duration + release;

  const voiceGain = ctx.createGain();
  const level = 0.14 * vel;
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + attack);
  voiceGain.gain.setValueAtTime(level * 0.92, startTime + Math.max(attack, duration));
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  // Formant EQ for rich wooden string body
  const body = ctx.createBiquadFilter();
  body.type = "peaking";
  body.frequency.value = 280;
  body.gain.value = 3.0;
  body.Q.value = 1.0;

  const dip = ctx.createBiquadFilter();
  dip.type = "peaking";
  dip.frequency.value = 1600;
  dip.gain.value = -2.5;
  dip.Q.value = 1.2;

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  lpf.frequency.setValueAtTime(clamp(f0 * 4.5, 1100, 3200), startTime);
  lpf.Q.value = 0.7;

  lpf.connect(body);
  body.connect(dip);
  dip.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  // Delayed vibrato LFO (5.1Hz ramping in over 0.4s)
  const vibLfo = ctx.createOscillator();
  vibLfo.type = "sine";
  vibLfo.frequency.setValueAtTime(5.1, startTime);
  const vibDepth = ctx.createGain();
  vibDepth.gain.setValueAtTime(0.0001, startTime);
  vibDepth.gain.linearRampToValueAtTime(7.0, startTime + 0.4);
  vibLfo.connect(vibDepth);
  vibLfo.start(startTime);
  vibLfo.stop(endTime + 0.04);

  const oscs: AudioScheduledSourceNode[] = [vibLfo];
  const detunes: [number, OscillatorType, number][] = [
    [-10, "sawtooth", 0.24],
    [-3.5, "sawtooth", 0.26],
    [3.5, "triangle", 0.28],
    [10, "sawtooth", 0.22],
    [0, "sine", 0.22],
  ];

  for (const [detune, type, amp] of detunes) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, startTime);
    osc.detune.setValueAtTime(detune, startTime);
    vibDepth.connect(osc.detune);

    const g = ctx.createGain();
    g.gain.value = amp;
    osc.connect(g);
    g.connect(lpf);
    osc.start(startTime);
    osc.stop(endTime + 0.04);
    oscs.push(osc);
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
        for (const o of oscs) {
          try {
            o.stop(now + fadeSeconds + 0.01);
          } catch {
            // ignore
          }
        }
      } catch {
        // ignore
      }
    },
  };

  registerCleanup(ctx, targetSet, handle, endTime);
}

function triggerKarplusGuitar(
  ctx: AudioContext,
  midi: number,
  startTime: number,
  duration: number,
  velocity: number,
  targetSet: Set<VoiceHandle>
): void {
  const vel = clamp(velocity, 0.08, 1);
  const pan = clamp((midi - 60) / 40, -0.38, 0.38);
  const buf = getKarplusStrongBuffer(ctx, midi);
  const release = 0.28;
  const endTime = startTime + Math.min(buf.duration, duration + release);

  const src = ctx.createBufferSource();
  src.buffer = buf;

  const voiceGain = ctx.createGain();
  const level = 0.34 * vel;
  voiceGain.gain.setValueAtTime(level, startTime);
  voiceGain.gain.setValueAtTime(level, startTime + Math.max(0.1, duration));
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  // Acoustic guitar wooden body resonance EQ
  const bodyLow = ctx.createBiquadFilter();
  bodyLow.type = "peaking";
  bodyLow.frequency.value = 110;
  bodyLow.gain.value = 3.5;
  bodyLow.Q.value = 1.1;

  const bodyMid = ctx.createBiquadFilter();
  bodyMid.type = "peaking";
  bodyMid.frequency.value = 240;
  bodyMid.gain.value = 2.0;
  bodyMid.Q.value = 1.0;

  const lpf = ctx.createBiquadFilter();
  lpf.type = "lowpass";
  lpf.frequency.value = 5200;
  lpf.Q.value = 0.6;

  src.connect(bodyLow);
  bodyLow.connect(bodyMid);
  bodyMid.connect(lpf);
  lpf.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  src.start(startTime);
  src.stop(endTime + 0.03);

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
        src.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  registerCleanup(ctx, targetSet, handle, endTime);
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
  const endTime = startTime + duration + 0.34;

  const voiceGain = ctx.createGain();
  const level = 0.22 * vel;
  voiceGain.gain.setValueAtTime(0.0001, startTime);
  voiceGain.gain.linearRampToValueAtTime(level, startTime + 0.007);
  voiceGain.gain.exponentialRampToValueAtTime(Math.max(0.0003, level * 0.48), startTime + Math.max(0.35, duration * 0.85));
  voiceGain.gain.exponentialRampToValueAtTime(0.0001, endTime);

  const carrier = ctx.createOscillator();
  carrier.type = "sine";
  carrier.frequency.setValueAtTime(f0, startTime);

  // Warm 2:1 bell-tine FM attack
  const mod = ctx.createOscillator();
  mod.type = "sine";
  mod.frequency.setValueAtTime(f0 * 2, startTime);
  const modGain = ctx.createGain();
  modGain.gain.setValueAtTime(f0 * 1.65 * vel, startTime);
  modGain.gain.exponentialRampToValueAtTime(Math.max(0.5, f0 * 0.12), startTime + 0.19);

  // Soft 2nd harmonic body
  const body2 = ctx.createOscillator();
  body2.type = "sine";
  body2.frequency.setValueAtTime(f0 * 2, startTime);
  const body2Gain = ctx.createGain();
  body2Gain.gain.value = 0.12;

  // Gentle 4.2Hz tremolo
  const lfo = ctx.createOscillator();
  lfo.type = "sine";
  lfo.frequency.setValueAtTime(4.2, startTime);
  const lfoGain = ctx.createGain();
  lfoGain.gain.setValueAtTime(0.032, startTime);

  mod.connect(modGain);
  modGain.connect(carrier.frequency);
  lfo.connect(lfoGain);
  lfoGain.connect(voiceGain.gain);
  carrier.connect(voiceGain);
  body2.connect(body2Gain);
  body2Gain.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  carrier.start(startTime);
  mod.start(startTime);
  body2.start(startTime);
  lfo.start(startTime);
  carrier.stop(endTime + 0.02);
  mod.stop(endTime + 0.02);
  body2.stop(endTime + 0.02);
  lfo.stop(endTime + 0.02);

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.04) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        carrier.stop(now + fadeSeconds + 0.01);
        mod.stop(now + fadeSeconds + 0.01);
        body2.stop(now + fadeSeconds + 0.01);
        lfo.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  registerCleanup(ctx, targetSet, handle, endTime);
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
  const attack = 0.22;
  const release = 0.58;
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
  const baseCutoff = clamp(f0 * 2.8, 380, 2200);
  lpf.frequency.setValueAtTime(baseCutoff, startTime);
  lpf.Q.value = 1.2;

  // Slow breathing filter LFO (0.22Hz)
  const breathLfo = ctx.createOscillator();
  breathLfo.type = "sine";
  breathLfo.frequency.setValueAtTime(0.22, startTime);
  const breathGain = ctx.createGain();
  breathGain.gain.setValueAtTime(baseCutoff * 0.28, startTime);
  breathLfo.connect(breathGain);
  breathGain.connect(lpf.frequency);
  breathLfo.start(startTime);

  const osc1 = ctx.createOscillator();
  osc1.type = "sawtooth";
  osc1.frequency.setValueAtTime(f0, startTime);
  osc1.detune.setValueAtTime(-7, startTime);

  const osc2 = ctx.createOscillator();
  osc2.type = "sawtooth";
  osc2.frequency.setValueAtTime(f0, startTime);
  osc2.detune.setValueAtTime(7, startTime);

  const osc3 = ctx.createOscillator();
  osc3.type = "triangle";
  osc3.frequency.setValueAtTime(f0, startTime);

  const sub = ctx.createOscillator();
  sub.type = "sine";
  sub.frequency.setValueAtTime(f0 * 0.5, startTime);
  const subGain = ctx.createGain();
  subGain.gain.value = 0.32;

  osc1.connect(lpf);
  osc2.connect(lpf);
  osc3.connect(lpf);
  sub.connect(subGain);
  subGain.connect(lpf);
  lpf.connect(voiceGain);
  routeToMaster(ctx, voiceGain, pan);

  osc1.start(startTime);
  osc2.start(startTime);
  osc3.start(startTime);
  sub.start(startTime);

  if (!sustainedIndefinitely) {
    osc1.stop(endTime + 0.04);
    osc2.stop(endTime + 0.04);
    osc3.stop(endTime + 0.04);
    sub.stop(endTime + 0.04);
    breathLfo.stop(endTime + 0.04);
  }

  let stopped = false;
  const handle: VoiceHandle = {
    stop(fadeSeconds = 0.08) {
      if (stopped) return;
      stopped = true;
      const now = ctx.currentTime;
      try {
        voiceGain.gain.cancelScheduledValues(now);
        voiceGain.gain.setValueAtTime(Math.max(0.0001, voiceGain.gain.value), now);
        voiceGain.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
        osc1.stop(now + fadeSeconds + 0.01);
        osc2.stop(now + fadeSeconds + 0.01);
        osc3.stop(now + fadeSeconds + 0.01);
        sub.stop(now + fadeSeconds + 0.01);
        breathLfo.stop(now + fadeSeconds + 0.01);
      } catch {
        // ignore
      }
    },
  };

  if (sustainedIndefinitely) {
    targetSet.add(handle);
  } else {
    registerCleanup(ctx, targetSet, handle, endTime);
  }
  return handle;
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
    case "strings":
      triggerOrchestralStrings(ctx, midi, startTime, duration, velocity, targetSet);
      break;
    case "guitar":
      triggerKarplusGuitar(ctx, midi, startTime, duration, velocity, targetSet);
      break;
    case "pad":
      triggerPad(ctx, midi, startTime, duration, velocity, targetSet, false);
      break;
    case "electric_piano":
      triggerElectricPiano(ctx, midi, startTime, duration, velocity, targetSet);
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
    const polyScale = 1 / Math.sqrt(count);
    for (const midi of event.notes) {
      triggerSingleNote(
        ctx,
        midi,
        baseNow + event.time,
        event.duration,
        preset,
        event.velocity * polyScale * 1.25,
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
  const polyScale = 1 / Math.sqrt(Math.max(1, notes.length));
  for (const midi of notes) {
    triggerSingleNote(ctx, midi, baseNow, duration, preset, velocity * polyScale * 1.25, activeVoices);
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

export async function startDrone(notes: number[], gain = 0.24): Promise<void> {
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
    v.stop(0.04);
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
  ksBufferCache.clear();
  pianoWave = null;
  if (audioCtx && audioCtx.state !== "closed") {
    void audioCtx.close();
  }
  audioCtx = null;
  masterGain = null;
  compressor = null;
  dryGain = null;
  wetGain = null;
  reverbLPF = null;
  convolver = null;
  noiseBuffer = null;
}
