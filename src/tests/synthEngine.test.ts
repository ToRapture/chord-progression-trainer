import { describe, it, expect } from "vitest";
import {
  midiToFreq,
  midiToAbsoluteNoteName,
  formatChordNoteNames,
  groupChordLogEntries,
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
  findNearestSample,
  getSampleUrl,
  isSampledPreset,
} from "../core/playback/sampleEngine";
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
    expect(tailRms).toBeGreaterThan(0.003);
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

  it("identifies sampled vs procedural presets", () => {
    expect(isSampledPreset("piano")).toBe(true);
    expect(isSampledPreset("guitar")).toBe(true);
    expect(isSampledPreset("strings")).toBe(true);
    expect(isSampledPreset("electric_piano")).toBe(true);
    expect(isSampledPreset("pad")).toBe(false);
  });

  it("maps target MIDI notes to nearest bundled samples with exact pitch-shift ratio", () => {
    const exactPiano = findNearestSample("piano", 60);
    expect(exactPiano.midi).toBe(60);
    expect(exactPiano.file).toBe("C4.mp3");
    expect(exactPiano.playbackRate).toBe(1);

    const exactGuitar = findNearestSample("guitar", 60);
    expect(exactGuitar.midi).toBe(60);
    expect(exactGuitar.file).toBe("C4.mp3");
    expect(exactGuitar.playbackRate).toBe(1);

    const exactGuitarA3 = findNearestSample("guitar", 57);
    expect(exactGuitarA3.midi).toBe(57);
    expect(exactGuitarA3.file).toBe("A3.mp3");
    expect(exactGuitarA3.playbackRate).toBe(1);

    const exactStrings = findNearestSample("strings", 72);
    expect(exactStrings.midi).toBe(72);
    expect(exactStrings.file).toBe("C5.mp3");
    expect(exactStrings.playbackRate).toBe(1);

    const exactEp = findNearestSample("electric_piano", 62);
    expect(exactEp.midi).toBe(62);
    expect(exactEp.file).toBe("D4.mp3");
    expect(exactEp.playbackRate).toBe(1);

    for (let midi = 33; midi <= 84; midi++) {
      const m = findNearestSample("piano", midi);
      expect(Math.abs(midi - m.midi)).toBeLessThanOrEqual(2);
      expect(m.playbackRate).toBeCloseTo(Math.pow(2, (midi - m.midi) / 12), 6);
    }

    for (let midi = 37; midi <= 84; midi++) {
      const m = findNearestSample("guitar", midi);
      expect(Math.abs(midi - m.midi)).toBeLessThanOrEqual(2);
      expect(m.playbackRate).toBeCloseTo(Math.pow(2, (midi - m.midi) / 12), 6);
    }

    for (let midi = 36; midi <= 86; midi++) {
      const m = findNearestSample("strings", midi);
      expect(Math.abs(midi - m.midi)).toBeLessThanOrEqual(2);
      expect(m.playbackRate).toBeCloseTo(Math.pow(2, (midi - m.midi) / 12), 6);
    }

    for (let midi = 35; midi <= 86; midi++) {
      const m = findNearestSample("electric_piano", midi);
      expect(Math.abs(midi - m.midi)).toBeLessThanOrEqual(3);
      expect(m.playbackRate).toBeCloseTo(Math.pow(2, (midi - m.midi) / 12), 6);
    }

    expect(getSampleUrl("piano", "C4.mp3").endsWith("samples/piano/C4.mp3")).toBe(true);
    expect(getSampleUrl("guitar", "A3.mp3").endsWith("samples/guitar/A3.mp3")).toBe(true);
    expect(getSampleUrl("strings", "C5.mp3").endsWith("samples/strings/C5.mp3")).toBe(true);
    expect(getSampleUrl("electric_piano", "D4.mp3").endsWith("samples/electric_piano/D4.mp3")).toBe(true);
  });

  it("formats absolute chord pitch names and clusters strummed/arpeggiated chord logs", () => {
    expect(midiToAbsoluteNoteName(60)).toBe("C4");
    expect(midiToAbsoluteNoteName(45)).toBe("A2");
    expect(midiToAbsoluteNoteName(58)).toBe("Bb3");

    expect(formatChordNoteNames([64, 48, 67, 60, 60])).toBe("C3 C4 E4 G4");

    const grouped = groupChordLogEntries(
      [
        { time: 0.0, notes: [48] },
        { time: 0.03, notes: [60] },
        { time: 0.06, notes: [64] },
        { time: 0.09, notes: [67] },
        // Single-note melody steps spaced 0.42s apart should NOT be logged as chords
        { time: 1.0, notes: [60] },
        { time: 1.42, notes: [62] },
      ],
      0.16
    );
    expect(grouped).toHaveLength(1);
    expect(grouped[0]!.time).toBe(0);
    expect(grouped[0]!.notes).toEqual([48, 60, 64, 67]);
  });
});
