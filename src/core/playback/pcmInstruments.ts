import { InstrumentPresetId } from "../instruments/types";

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function softLimit(x: number, threshold = 0.9): number {
  const ax = Math.abs(x);
  if (ax <= threshold) return x;
  const excess = ax - threshold;
  const limited = threshold + (1 - threshold) * Math.tanh(excess / (1 - threshold));
  return x < 0 ? -limited : limited;
}

// Fast 4096-entry sine lookup table for high-speed polyphonic synthesis
const LUT_SIZE = 4096;
const LUT_MASK = LUT_SIZE - 1;
const TWO_PI = 2 * Math.PI;
const SIN_LUT = (() => {
  const lut = new Float32Array(LUT_SIZE);
  for (let i = 0; i < LUT_SIZE; i++) {
    lut[i] = Math.sin((i / LUT_SIZE) * TWO_PI);
  }
  return lut;
})();

function fastSin(phaseRad: number): number {
  const norm = ((phaseRad / TWO_PI) % 1 + 1) % 1;
  return SIN_LUT[(norm * LUT_SIZE) & LUT_MASK]!;
}

// Deterministic PRNG so offline renders and cached notes are consistent
function createRng(seed: number): () => number {
  let s = seed | 0 || 123456789;
  return () => {
    s = (s * 1664525 + 1013904223) | 0;
    return ((s >>> 0) / 4294967296) * 2 - 1;
  };
}

function applyBiquadInPlace(
  buf: Float32Array,
  sampleRate: number,
  type: "lowpass" | "highpass" | "bandpass" | "peaking",
  freq: number,
  Q: number,
  gainDb = 0
): void {
  const f = clamp(freq, 20, sampleRate * 0.45);
  const w0 = (TWO_PI * f) / sampleRate;
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Q);
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (type === "lowpass") {
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === "highpass") {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (type === "bandpass") {
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  }

  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;

  for (let i = 0; i < buf.length; i++) {
    const x0 = buf[i]!;
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    buf[i] = y0;
  }
}

function renderGrandPiano(
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity: number
): Float32Array {
  const nSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(nSamples);
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.1, 1);
  const maxFreq = sampleRate * 0.42;

  // Measured grand piano inharmonicity coefficient B
  const B = 0.00006 * Math.pow(2, (midi - 36) / 12);
  const pitchFactor = clamp((84 - midi) / 48, 0.35, 1.5);
  const rolloffExp = 1.38 + (1 - vel) * 0.4;

  const numPartials = Math.min(18, Math.floor(maxFreq / f0));
  const attackSamples = Math.max(1, Math.floor(0.0034 * sampleRate));

  for (let k = 1; k <= numPartials; k++) {
    const fk = f0 * k * Math.sqrt(1 + B * k * k);
    if (fk >= maxFreq) break;

    const strikeComb = 0.25 + 0.75 * Math.abs(Math.sin(k * Math.PI * 0.125));
    const bodyBoost = k === 1 ? 1.15 : k === 2 ? 1.06 : 1.0;
    const amp =
      (1 / Math.pow(k, rolloffExp)) *
      Math.exp(-k * 0.085) *
      strikeComb *
      bodyBoost;

    const tauPrompt = Math.max(0.04, (0.27 * pitchFactor) / Math.pow(k, 1.22));
    const tauAfter = Math.max(0.14, (3.4 * pitchFactor) / Math.pow(k, 1.42));
    const promptWeight = k <= 2 ? 0.38 : 0.74;
    const afterWeight = 1 - promptWeight;

    const decay1 = Math.exp(-1 / (tauPrompt * sampleRate));
    const decay2 = Math.exp(-1 / (tauAfter * sampleRate));

    // Balanced unison mistuning (±0.75 cents) for warm shimmer and chord clarity
    const detune = Math.pow(2, 0.75 / 1200);
    const wA = (TWO_PI * fk * detune) / sampleRate;
    const wB = (TWO_PI * (fk / detune)) / sampleRate;

    const cosA = Math.cos(wA);
    const sinA = Math.sin(wA);
    const cosB = Math.cos(wB);
    const sinB = Math.sin(wB);

    let reA = 1;
    let imA = 0;
    let reB = Math.cos(k * 0.5);
    let imB = Math.sin(k * 0.5);

    let env1 = promptWeight * amp;
    let env2 = afterWeight * amp;

    for (let i = 0; i < nSamples; i++) {
      const att = i < attackSamples ? i / attackSamples : 1;
      const sample = 0.5 * (imA + imB) * (env1 + env2) * att;
      out[i] = out[i]! + sample;

      const nextReA = reA * cosA - imA * sinA;
      const nextImA = reA * sinA + imA * cosA;
      reA = nextReA;
      imA = nextImA;

      const nextReB = reB * cosB - imB * sinB;
      const nextImB = reB * sinB + imB * cosB;
      reB = nextReB;
      imB = nextImB;

      env1 *= decay1;
      env2 *= decay2;
    }
  }

  // Soft felt-hammer transient
  const rng = createRng(midi * 7919 + 17);
  const knockLen = Math.min(nSamples, Math.floor(0.02 * sampleRate));
  const noiseBuf = new Float32Array(knockLen);
  for (let i = 0; i < knockLen; i++) {
    const t = i / sampleRate;
    const env = Math.exp(-t / 0.0032) * (1 - Math.exp(-t / 0.0008));
    noiseBuf[i] = rng() * env;
  }
  applyBiquadInPlace(noiseBuf, sampleRate, "lowpass", 1100 + vel * 500, 0.7);

  let phase = 0;
  for (let i = 0; i < knockLen; i++) {
    const t = i / sampleRate;
    const fKnock = 140 - (78 * t) / 0.02;
    phase += (TWO_PI * fKnock) / sampleRate;
    const wood = Math.sin(phase) * Math.exp(-t / 0.0055) * 0.055 * vel;
    out[i] = out[i]! + noiseBuf[i]! * 0.065 * vel + wood;
  }

  // Balanced warm + clear Studio Grand Piano EQ
  applyBiquadInPlace(out, sampleRate, "highpass", 48, 0.7);
  applyBiquadInPlace(out, sampleRate, "peaking", 210, 0.8, 1.2);
  applyBiquadInPlace(out, sampleRate, "peaking", 380, 1.2, -1.2);
  applyBiquadInPlace(out, sampleRate, "peaking", 2200, 1.0, -1.2);
  applyBiquadInPlace(out, sampleRate, "lowpass", clamp(f0 * 8.5, 3000, 5600), 0.65);

  const scale = 0.38 * vel;
  for (let i = 0; i < nSamples; i++) {
    out[i] = softLimit(out[i]! * scale, 0.9);
  }

  return out;
}

function renderKarplusGuitar(
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity: number
): Float32Array {
  const nSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(nSamples);
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.1, 1);

  // Natural acoustic/clean guitar sustain T60 (3.4s - 6.0s)
  const T60 = clamp(5.2 - (midi - 45) * 0.045, 3.4, 6.0);
  const g = Math.pow(10, -3 / (T60 * f0));

  // Warm acoustic string damping (0.13..0.25)
  const totalDelay = sampleRate / f0;
  const s = clamp(0.14 + (midi - 48) * 0.0035, 0.13, 0.25);
  const exactN = Math.max(2, totalDelay - s);
  const N = Math.floor(exactN);
  const delta = exactN - N;
  const allpassC = (1 - delta) / (1 + delta);

  // Smooth warm pluck noise
  const rng = createRng(midi * 4099 + 31);
  const rawNoise = new Float32Array(N);
  const fadeSamples = Math.max(1, Math.floor(0.0022 * sampleRate));
  for (let i = 0; i < N; i++) {
    const fade = i < fadeSamples ? i / fadeSamples : 1;
    rawNoise[i] = rng() * fade;
  }
  const pluckCutoff = clamp(1750 + vel * 1000, 1600, 2800);
  applyBiquadInPlace(rawNoise, sampleRate, "lowpass", pluckCutoff, 0.7);

  const pickOffset = Math.max(1, Math.floor(N * 0.2));
  const delayLine = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const delayed = i >= pickOffset ? rawNoise[i - pickOffset]! : 0;
    delayLine[i] = (rawNoise[i]! - 0.65 * delayed) * 0.85;
  }

  let idx = 0;
  let prevLP = 0;
  let prevAPIn = 0;
  let prevAPOut = 0;

  for (let i = 0; i < nSamples; i++) {
    const x = delayLine[idx]!;
    out[i] = x;

    const lp = (1 - s) * x + s * prevLP;
    prevLP = lp;

    const ap = allpassC * (lp - prevAPOut) + prevAPIn;
    prevAPIn = lp;
    prevAPOut = ap;

    delayLine[idx] = ap * g;
    idx++;
    if (idx >= N) idx = 0;
  }

  // Subtle acoustic guitar wooden body resonance
  const body1 = new Float32Array(out);
  applyBiquadInPlace(body1, sampleRate, "bandpass", 102, 2.2);
  const body2 = new Float32Array(out);
  applyBiquadInPlace(body2, sampleRate, "bandpass", 215, 2.0);

  let peak = 0.001;
  for (let i = 0; i < nSamples; i++) {
    const a = Math.abs(out[i]!);
    if (a > peak) peak = a;
  }
  const norm = (0.46 * vel) / peak;
  const attackFade = Math.max(1, Math.floor(0.002 * sampleRate));

  for (let i = 0; i < nSamples; i++) {
    const att = i < attackFade ? i / attackFade : 1;
    out[i] = (out[i]! + body1[i]! * 0.2 + body2[i]! * 0.14) * norm * att;
  }

  // Balanced warm + clear Guitar EQ
  applyBiquadInPlace(out, sampleRate, "highpass", 68, 0.7);
  applyBiquadInPlace(out, sampleRate, "peaking", 360, 1.1, -1.0);
  applyBiquadInPlace(out, sampleRate, "lowpass", 3600, 0.65);

  for (let i = 0; i < nSamples; i++) {
    out[i] = softLimit(out[i]!, 0.9);
  }

  return out;
}

function renderOrchestralStrings(
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity: number
): Float32Array {
  const nSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(nSamples);
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.1, 1);
  const maxFreq = Math.min(3000, sampleRate * 0.4);

  const voiceDetunes = [-11, -3.5, 3.5, 11];
  const vibRates = [5.0, 5.2, 5.4, 5.1];
  const numHarmonics = Math.min(10, Math.floor(maxFreq / f0));

  for (let vIdx = 0; vIdx < voiceDetunes.length; vIdx++) {
    const detune = Math.pow(2, voiceDetunes[vIdx]! / 1200);
    const vf0 = f0 * detune;
    const vibRate = vibRates[vIdx]!;
    const vibPhaseOffset = vIdx * 1.1;

    const phases = new Float64Array(numHarmonics);
    const amps = new Float32Array(numHarmonics);
    for (let k = 0; k < numHarmonics; k++) {
      const h = k + 1;
      phases[k] = (vIdx * 0.9 + h * 0.5) % TWO_PI;
      amps[k] = (1 / Math.pow(h, 1.15)) * (h % 2 === 1 ? 1.0 : 0.78);
    }

    const baseRadPerSample = (TWO_PI * vf0) / sampleRate;
    const vibRadPerSample = (TWO_PI * vibRate) / sampleRate;
    const rampStart = Math.floor(0.25 * sampleRate);
    const rampLen = Math.max(1, Math.floor(0.45 * sampleRate));

    for (let i = 0; i < nSamples; i++) {
      const vibRamp = i <= rampStart ? 0 : Math.min(1, (i - rampStart) / rampLen);
      const vibCents = 7.0 * vibRamp * fastSin(vibRadPerSample * i + vibPhaseOffset);
      const vibFactor = 1 + vibCents * 0.00057762;
      const baseInc = baseRadPerSample * vibFactor;

      let sum = 0;
      for (let k = 0; k < numHarmonics; k++) {
        const p = phases[k]! + baseInc * (k + 1);
        phases[k] = p;
        sum += fastSin(p) * amps[k]!;
      }
      out[i] = out[i]! + sum * 0.25;
    }
  }

  // Bowed attack swell (0.24s)
  const attackSamples = Math.max(1, Math.floor(0.24 * sampleRate));
  for (let i = 0; i < attackSamples && i < nSamples; i++) {
    const x = i / attackSamples;
    out[i] = out[i]! * (x * x * (3 - 2 * x));
  }

  // Authentic orchestral string body formants
  applyBiquadInPlace(out, sampleRate, "highpass", 65, 0.7);
  applyBiquadInPlace(out, sampleRate, "peaking", 260, 0.95, 2.2);
  applyBiquadInPlace(out, sampleRate, "peaking", 1750, 1.2, -2.5);
  applyBiquadInPlace(out, sampleRate, "lowpass", 2900, 0.7);

  const scale = 0.34 * vel;
  for (let i = 0; i < nSamples; i++) {
    out[i] = softLimit(out[i]! * scale, 0.9);
  }

  return out;
}

function renderWarmPad(
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity: number
): Float32Array {
  const nSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(nSamples);
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.1, 1);
  const maxFreq = Math.min(2800, sampleRate * 0.4);

  const detunes = [-9, -3.5, 3.5, 9];
  const numHarmonics = Math.min(10, Math.floor(maxFreq / f0));

  for (let vIdx = 0; vIdx < detunes.length; vIdx++) {
    const vf0 = f0 * Math.pow(2, detunes[vIdx]! / 1200);
    for (let k = 1; k <= numHarmonics; k++) {
      const fk = vf0 * k;
      if (fk >= maxFreq) break;
      const amp = (1 / Math.pow(k, 1.22)) * 0.25;
      const w = (TWO_PI * fk) / sampleRate;
      const cosW = Math.cos(w);
      const sinW = Math.sin(w);
      let re = Math.cos(vIdx * 1.3 + k * 0.6);
      let im = Math.sin(vIdx * 1.3 + k * 0.6);

      for (let i = 0; i < nSamples; i++) {
        out[i] = out[i]! + im * amp;
        const nRe = re * cosW - im * sinW;
        const nIm = re * sinW + im * cosW;
        re = nRe;
        im = nIm;
      }
    }
  }

  const wSub = (TWO_PI * (f0 * 0.5)) / sampleRate;
  const wAir = (TWO_PI * Math.min(maxFreq, f0 * 2)) / sampleRate;
  const wBreath = (TWO_PI * 0.25) / sampleRate;
  const swellSamples = Math.max(1, Math.floor(0.26 * sampleRate));

  for (let i = 0; i < nSamples; i++) {
    const swell = i < swellSamples ? i / swellSamples : 1;
    const breath = 0.88 + 0.12 * fastSin(wBreath * i);
    const sub = fastSin(wSub * i) * 0.14;
    const air = fastSin(wAir * i) * 0.1;
    out[i] = (out[i]! + sub + air) * swell * swell * breath;
  }

  applyBiquadInPlace(out, sampleRate, "highpass", 85, 0.7);
  applyBiquadInPlace(out, sampleRate, "peaking", 280, 1.0, -2.0);
  applyBiquadInPlace(out, sampleRate, "lowpass", clamp(f0 * 4.2, 1200, 2800), 0.8);

  const scale = 0.34 * vel;
  for (let i = 0; i < nSamples; i++) {
    out[i] = softLimit(out[i]! * scale, 0.9);
  }

  return out;
}

function renderElectricPiano(
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity: number
): Float32Array {
  const nSamples = Math.floor(durationSec * sampleRate);
  const out = new Float32Array(nSamples);
  const f0 = midiToFreq(midi);
  const vel = clamp(velocity, 0.1, 1);

  const w1 = (TWO_PI * f0) / sampleRate;
  const w2 = (TWO_PI * f0 * 2) / sampleRate;
  const w3 = (TWO_PI * f0 * 3) / sampleRate;
  const wTine1 = (TWO_PI * Math.min(sampleRate * 0.4, f0 * 7)) / sampleRate;
  const wTine2 = (TWO_PI * Math.min(sampleRate * 0.4, f0 * 14)) / sampleRate;
  const wTrem = (TWO_PI * 4.2) / sampleRate;

  const decayMain = Math.exp(-1 / (2.8 * sampleRate));
  const decay2 = Math.exp(-1 / (1.5 * sampleRate));
  const decayTine = Math.exp(-1 / (0.095 * sampleRate));
  const attackSamples = Math.max(1, Math.floor(0.003 * sampleRate));

  let envMain = 1.0;
  let env2 = 0.26;
  let envTine = 0.16 * vel;

  for (let i = 0; i < nSamples; i++) {
    const att = i < attackSamples ? i / attackSamples : 1;
    const tremolo = 0.93 + 0.07 * fastSin(wTrem * i);
    const body =
      fastSin(w1 * i) * envMain +
      fastSin(w2 * i) * env2 +
      fastSin(w3 * i) * env2 * 0.28;
    const tine = (fastSin(wTine1 * i) * 0.7 + fastSin(wTine2 * i) * 0.3) * envTine;

    out[i] = (body + tine) * att * tremolo * 0.4 * vel;

    envMain *= decayMain;
    env2 *= decay2;
    envTine *= decayTine;
  }

  applyBiquadInPlace(out, sampleRate, "highpass", 65, 0.7);
  applyBiquadInPlace(out, sampleRate, "peaking", 260, 1.0, -1.5);
  applyBiquadInPlace(out, sampleRate, "lowpass", 4800, 0.7);
  for (let i = 0; i < nSamples; i++) {
    out[i] = softLimit(out[i]!, 0.9);
  }

  return out;
}

export function renderInstrumentNote(
  preset: InstrumentPresetId,
  midi: number,
  durationSec: number,
  sampleRate: number,
  velocity = 0.78
): Float32Array {
  switch (preset) {
    case "guitar":
      return renderKarplusGuitar(midi, durationSec, sampleRate, velocity);
    case "strings":
      return renderOrchestralStrings(midi, durationSec, sampleRate, velocity);
    case "pad":
      return renderWarmPad(midi, durationSec, sampleRate, velocity);
    case "electric_piano":
      return renderElectricPiano(midi, durationSec, sampleRate, velocity);
    case "piano":
    default:
      return renderGrandPiano(midi, durationSec, sampleRate, velocity);
  }
}

export function applyHallReverbStereo(
  leftIn: Float32Array,
  rightIn: Float32Array,
  sampleRate: number,
  wet = 0.16
): [Float32Array, Float32Array] {
  const n = Math.min(leftIn.length, rightIn.length);
  const leftOut = new Float32Array(n);
  const rightOut = new Float32Array(n);

  // High-pass the reverb send at 280Hz so bass stays 100% tight & never muddies
  const revInL = new Float32Array(leftIn);
  const revInR = new Float32Array(rightIn);
  applyBiquadInPlace(revInL, sampleRate, "highpass", 280, 0.7);
  applyBiquadInPlace(revInR, sampleRate, "highpass", 280, 0.7);

  const scale = sampleRate / 44100;
  const combLengthsL = [1116, 1188, 1277, 1356].map((d) => Math.max(16, Math.round(d * scale)));
  const combLengthsR = [1139, 1211, 1300, 1379].map((d) => Math.max(16, Math.round(d * scale)));
  const allpassLengths = [225, 341].map((d) => Math.max(8, Math.round(d * scale)));

  const makeCombs = (lengths: number[]) =>
    lengths.map((len) => ({
      buf: new Float32Array(len),
      idx: 0,
      lp: 0,
    }));

  const combsL = makeCombs(combLengthsL);
  const combsR = makeCombs(combLengthsR);
  const apL = makeCombs(allpassLengths);
  const apR = makeCombs(allpassLengths);

  const feedback = 0.74;
  const damp = 0.28;
  const dry = 1 - wet * 0.22;

  const processChannel = (
    dryInput: Float32Array,
    revInput: Float32Array,
    combs: ReturnType<typeof makeCombs>,
    allpasses: ReturnType<typeof makeCombs>,
    out: Float32Array
  ) => {
    for (let i = 0; i < n; i++) {
      const rx = revInput[i]!;
      let sum = 0;
      for (const c of combs) {
        const y = c.buf[c.idx]!;
        c.lp = y * (1 - damp) + c.lp * damp;
        c.buf[c.idx] = rx + c.lp * feedback;
        c.idx++;
        if (c.idx >= c.buf.length) c.idx = 0;
        sum += y;
      }
      let sig = sum * 0.25;
      for (const ap of allpasses) {
        const bufVal = ap.buf[ap.idx]!;
        const y = -sig + bufVal;
        ap.buf[ap.idx] = sig + bufVal * 0.5;
        ap.idx++;
        if (ap.idx >= ap.buf.length) ap.idx = 0;
        sig = y;
      }
      out[i] = dryInput[i]! * dry + sig * wet;
    }
  };

  processChannel(leftIn, revInL, combsL, apL, leftOut);
  processChannel(rightIn, revInR, combsR, apR, rightOut);

  return [leftOut, rightOut];
}

export function encodeWavStereo16(
  left: Float32Array,
  right: Float32Array,
  sampleRate: number
): Uint8Array {
  const n = Math.min(left.length, right.length);
  const dataBytes = n * 4;
  const buffer = new ArrayBuffer(44 + dataBytes);
  const view = new DataView(buffer);

  const writeStr = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) {
      view.setUint8(offset + i, str.charCodeAt(i));
    }
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes, true);

  let offset = 44;
  for (let i = 0; i < n; i++) {
    const l = clamp(left[i]!, -1, 1);
    const r = clamp(right[i]!, -1, 1);
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Uint8Array(buffer);
}
