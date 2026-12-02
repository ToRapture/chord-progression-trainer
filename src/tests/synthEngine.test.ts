import { describe, it, expect } from "vitest";
import {
  midiToFreq,
  setSynthPreset,
  getSynthPreset,
  playEvents,
  playChord,
  playScheduledNotes,
  startDrone,
  stopDrone,
  stop,
  dispose,
} from "../core/playback/synthEngine";
import {
  renderInstrumentNote,
  applyHallReverbStereo,
  encodeWavStereo16,
} from "../core/playback/pcmInstruments";
import { InstrumentPresetId } from "../core/instruments/types";

describe("Procedural Web Audio Synth Engine", () => {
  it("computes exact 12-TET frequencies from MIDI notes", () => {
    expect(midiToFreq(69)).toBeCloseTo(440, 5);
    expect(midiToFreq(60)).toBeCloseTo(261.625565, 4);
    expect(midiToFreq(81)).toBeCloseTo(880, 5);
    expect(midiToFreq(57)).toBeCloseTo(220, 5);
  });

  it("supports switching between all 5 procedural timbres", () => {
    setSynthPreset("strings");
    expect(getSynthPreset()).toBe("strings");
    setSynthPreset("guitar");
    expect(getSynthPreset()).toBe("guitar");
    setSynthPreset("pad");
    expect(getSynthPreset()).toBe("pad");
    setSynthPreset("electric_piano");
    expect(getSynthPreset()).toBe("electric_piano");
    setSynthPreset("piano");
    expect(getSynthPreset()).toBe("piano");
  });

  it("safely no-ops playback calls in Node without AudioContext", async () => {
    await expect(
      playEvents([{ time: 0, duration: 1, instrument: "piano", notes: [48, 60, 64, 67], velocity: 0.7, articulation: "block" }], "piano")
    ).resolves.toBeUndefined();
    await expect(playChord([48, 60, 64, 67], 1, "electric_piano")).resolves.toBeUndefined();
    await expect(playScheduledNotes([{ midi: 60, time: 0, duration: 0.5, track: "melody" }])).resolves.toBeUndefined();
    await expect(startDrone([36])).resolves.toBeUndefined();
    expect(() => stopDrone()).not.toThrow();
    expect(() => stop()).not.toThrow();
    expect(() => dispose()).not.toThrow();
  });

  it("renders valid bounded PCM buffers for all 5 physical/modal instruments", () => {
    const presets: InstrumentPresetId[] = ["piano", "guitar", "strings", "pad", "electric_piano"];
    const sr = 22050;
    for (const preset of presets) {
      const pcm = renderInstrumentNote(preset, 60, 2.2, sr, 0.8);
      expect(pcm.length).toBe(Math.floor(2.2 * sr));

      let sumSq = 0;
      for (let i = 0; i < pcm.length; i++) {
        const v = pcm[i]!;
        expect(Number.isFinite(v)).toBe(true);
        expect(Math.abs(v)).toBeLessThanOrEqual(1);
        sumSq += v * v;
      }
      const rms = Math.sqrt(sumSq / pcm.length);
      expect(rms).toBeGreaterThan(0.01);
    }
  });

  it("maintains healthy guitar sustain between 1.0s and 2.0s", () => {
    const sr = 44100;
    const pcm = renderInstrumentNote("guitar", 64, 2.5, sr, 0.82);
    const start = Math.floor(1.0 * sr);
    const end = Math.floor(2.0 * sr);
    let sumSq = 0;
    for (let i = start; i < end; i++) {
      sumSq += pcm[i]! * pcm[i]!;
    }
    const tailRms = Math.sqrt(sumSq / (end - start));
    expect(tailRms).toBeGreaterThan(0.005);
  });

  it("applies stereo hall reverb and encodes valid RIFF/WAVE PCM16 output", () => {
    const sr = 22050;
    const mono = renderInstrumentNote("piano", 60, 0.5, sr, 0.8);
    const [l, r] = applyHallReverbStereo(mono, mono, sr, 0.24);
    expect(l.length).toBe(mono.length);
    expect(r.length).toBe(mono.length);

    const wav = encodeWavStereo16(l, r, sr);
    expect(wav.length).toBe(44 + mono.length * 4);
    expect(String.fromCharCode(wav[0]!, wav[1]!, wav[2]!, wav[3]!)).toBe("RIFF");
    expect(String.fromCharCode(wav[8]!, wav[9]!, wav[10]!, wav[11]!)).toBe("WAVE");
  });
});
