import { describe, it, expect } from "vitest";
import {
  buildScaleReferenceNotes,
  buildTonicReferenceNotes,
  generateScaleDegreeExercise,
  generateTonicCadenceExercise,
  generateModulationExercise,
} from "../core/earTraining/tonalityExercises";
import { generateModalEarExercise } from "../core/earTraining/modalExercises";

describe("Ear Training - Tonality & Modal Engines", () => {
  const keys = [
    { tonic: "C", mode: "major" as const },
    { tonic: "G", mode: "major" as const },
    { tonic: "A", mode: "minor" as const },
  ];

  it("generates valid scale degree exercises across difficulties 1-5", () => {
    for (const key of keys) {
      for (const diff of [1, 2, 3, 4, 5]) {
        const ex = generateScaleDegreeExercise(key, diff);
        expect(ex.kind).toBe("scale_degree");
        expect(ex.notes.length).toBe(ex.answerDegrees!.length);
        expect(ex.notes[0]!.time).toBe(0);
        expect(ex.referenceNotes?.length).toBeGreaterThan(0);
        expect(ex.referenceLabel).toBeTruthy();
        expect(ex.droneNotes?.length).toBe(1);
        expect(ex.answerDegrees?.length).toBe(diff === 3 || diff === 5 ? 2 : 1);
        expect(ex.availableDegrees).toEqual(expect.arrayContaining(ex.answerDegrees!));
      }
    }
  });

  it("generates both Find the Tonic (piano_key) and Cadence Type (choice) exercises", () => {
    const findTonic = generateTonicCadenceExercise({ tonic: "C", mode: "major" }, 2, "find_tonic");
    expect(findTonic.inputMode).toBe("piano_key");
    expect(findTonic.answerPitchClass).toBeTruthy();
    expect(findTonic.notes.length).toBeGreaterThan(0);

    const cadence = generateTonicCadenceExercise({ tonic: "D", mode: "major" }, 2, "cadence");
    expect(cadence.inputMode).toBe("choice");
    expect(cadence.choices).toHaveLength(4);
    expect(cadence.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
    for (const c of cadence.choices!) {
      expect(c.previewNotes?.length).toBeGreaterThan(0);
    }
  });

  it("generates modulation exercises with Section A and Section B comparison clips", () => {
    for (const diff of [1, 2, 4]) {
      const ex = generateModulationExercise({ tonic: "F", mode: "major" }, diff);
      expect(ex.kind).toBe("modulation");
      expect(ex.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
      expect(ex.comparisonClips).toHaveLength(2);
      expect(ex.comparisonClips![0]!.notes.length).toBeGreaterThan(0);
      expect(ex.comparisonClips![1]!.notes.length).toBeGreaterThan(0);
    }
  });

  it("generates modal ear exercises with tonic drone and parallel Ionian/Aeolian comparison clips", () => {
    for (const diff of [1, 2, 3, 4, 5]) {
      const ex = generateModalEarExercise({ tonic: "C", mode: "major" }, diff);
      expect(ex.kind).toBe("modal_ear");
      expect(ex.droneNotes).toHaveLength(1);
      expect(ex.notes.length).toBeGreaterThan(0);
      expect(ex.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
      expect(ex.comparisonClips).toHaveLength(2);
    }
  });

  it("builds 1-octave ascending scale reference notes for major and minor keys", () => {
    const cMajor = buildScaleReferenceNotes({ tonic: "C", mode: "major" });
    expect(cMajor.map((n) => n.midi)).toEqual([60, 62, 64, 65, 67, 69, 71, 72]);
    for (let i = 1; i < cMajor.length; i++) {
      expect(cMajor[i]!.time).toBeGreaterThan(cMajor[i - 1]!.time);
    }
    expect(cMajor[cMajor.length - 1]!.duration).toBe(0.85);

    const aMinor = buildScaleReferenceNotes({ tonic: "A", mode: "minor" });
    expect(aMinor.map((n) => n.midi)).toEqual([57, 59, 60, 62, 64, 65, 67, 69]);
  });

  it("builds a single tonic reference note in the requested octave", () => {
    const cMajor = buildTonicReferenceNotes({ tonic: "C", mode: "major" });
    expect(cMajor).toHaveLength(1);
    expect(cMajor[0]!.midi).toBe(60);
    expect(cMajor[0]!.time).toBe(0);
    expect(cMajor[0]!.duration).toBeGreaterThan(0);

    const aMinor = buildTonicReferenceNotes({ tonic: "A", mode: "minor" });
    expect(aMinor[0]!.midi).toBe(69);

    const cBass = buildTonicReferenceNotes({ tonic: "C", mode: "major" }, 3);
    expect(cBass[0]!.midi).toBe(48);
  });
});
