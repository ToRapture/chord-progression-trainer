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
});
