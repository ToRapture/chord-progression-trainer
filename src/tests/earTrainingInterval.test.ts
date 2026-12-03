import { describe, it, expect } from "vitest";
import * as Tonal from "tonal";
import { SUPPORTED_KEYS } from "../core/harmony/keys";
import {
  DIATONIC_INTERVALS,
  buildIntervalNotes,
  findDiatonicIntervalPairs,
  generateEarExercise,
  generateIntervalExercise,
} from "../core/earTraining/index";

describe("Ear Training - Diatonic Interval Engine", () => {
  it("finds valid in-key diatonic pairs in [48, 79] for all 13 intervals across all 26 keys", () => {
    for (const key of SUPPORTED_KEYS) {
      const scalePcs =
        key.mode === "major"
          ? Tonal.Key.majorKey(key.tonic).scale
          : Tonal.Key.minorKey(key.tonic).natural.scale;
      const scaleChromas = new Set(scalePcs.map((pc) => Tonal.Note.chroma(pc)));

      for (const spec of DIATONIC_INTERVALS) {
        const pairs = findDiatonicIntervalPairs(key, spec.semitones);
        expect(pairs.length).toBeGreaterThan(0);

        for (const pair of pairs) {
          expect(pair.highMidi - pair.lowMidi).toBe(spec.semitones);
          expect(pair.lowMidi).toBeGreaterThanOrEqual(48);
          expect(pair.highMidi).toBeLessThanOrEqual(79);
          expect(scaleChromas.has(pair.lowMidi % 12)).toBe(true);
          expect(scaleChromas.has(pair.highMidi % 12)).toBe(true);
        }
      }
    }
  });

  it("exposes increasing interval choices in ascending semitone order across difficulties 1-5", () => {
    const expectedCounts = [6, 8, 10, 12, 13];
    for (let diff = 1; diff <= 5; diff++) {
      const ex = generateEarExercise("interval", {
        key: { tonic: "C", mode: "major" },
        difficulty: diff,
      });
      expect(ex.kind).toBe("interval");
      expect(ex.category).toBe("tonality");
      expect(ex.inputMode).toBe("choice");
      expect(ex.choices).toHaveLength(expectedCounts[diff - 1]!);
      expect(ex.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
      expect(ex.referenceNotes?.length).toBeGreaterThan(0);
      expect(ex.referenceLabel).toBeTruthy();
      expect(ex.droneNotes).toHaveLength(1);

      const availableIds = DIATONIC_INTERVALS.filter((s) => s.minDiff <= diff).map((s) => s.id);
      expect(ex.choices!.map((c) => c.id)).toEqual(availableIds);
      for (const c of ex.choices!) {
        expect(c.previewNotes?.length).toBeGreaterThan(0);
      }
    }
  });

  it("supports harmonic, melodic_asc, melodic_desc, melodic, and mixed modes", () => {
    const key = { tonic: "G", mode: "major" as const };

    const harm = generateIntervalExercise(key, 3, "harmonic");
    expect(harm.metadata?.presentation).toBe("harmonic");
    const harmSemis = harm.metadata?.semitones as number;
    if (harmSemis === 0) {
      expect(harm.notes).toHaveLength(1);
    } else {
      expect(harm.notes).toHaveLength(2);
      expect(harm.notes[0]!.time).toBe(0);
      expect(harm.notes[1]!.time).toBe(0);
    }

    const asc = generateIntervalExercise(key, 3, "melodic_asc");
    expect(asc.metadata?.presentation).toBe("melodic_asc");
    expect(asc.notes).toHaveLength(2);
    expect(asc.notes[0]!.time).toBe(0);
    expect(asc.notes[1]!.time).toBeGreaterThan(0);
    expect(asc.notes[1]!.midi).toBeGreaterThanOrEqual(asc.notes[0]!.midi);

    const desc = generateIntervalExercise(key, 3, "melodic_desc");
    expect(desc.metadata?.presentation).toBe("melodic_desc");
    expect(desc.notes).toHaveLength(2);
    expect(desc.notes[0]!.time).toBe(0);
    expect(desc.notes[1]!.time).toBeGreaterThan(0);
    expect(desc.notes[0]!.midi).toBeGreaterThanOrEqual(desc.notes[1]!.midi);

    const mel = generateIntervalExercise(key, 3, "melodic");
    expect(["melodic_asc", "melodic_desc"]).toContain(mel.metadata?.presentation);

    const mixed = generateIntervalExercise(key, 3, "mixed");
    expect(["harmonic", "melodic_asc", "melodic_desc"]).toContain(mixed.metadata?.presentation);
  });

  it("builds 1 note for harmonic unison P1 and 2 repeated notes for melodic unison P1", () => {
    const harmonicUnison = buildIntervalNotes(60, 60, "harmonic");
    expect(harmonicUnison).toHaveLength(1);

    const melodicUnison = buildIntervalNotes(60, 60, "melodic_asc");
    expect(melodicUnison).toHaveLength(2);
    expect(melodicUnison[0]!.midi).toBe(60);
    expect(melodicUnison[1]!.midi).toBe(60);
    expect(melodicUnison[1]!.time).toBeGreaterThan(0);
  });

  it("includes tritone spelling (增四度 / 减五度) when tritone is selected", () => {
    let sawTritone = false;
    for (let i = 0; i < 120; i++) {
      const ex = generateIntervalExercise({ tonic: "C", mode: "major" }, 5, "harmonic");
      if (ex.answerChoiceId === "TT") {
        sawTritone = true;
        expect(ex.explanation).toMatch(/增四度 \(A4\)|减五度 \(d5\)/);
        expect(ex.comparisonClips).toHaveLength(3);
        break;
      }
    }
    expect(sawTritone).toBe(true);
  });
});
