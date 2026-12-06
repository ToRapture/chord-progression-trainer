import { describe, it, expect } from "vitest";
import * as Tonal from "tonal";
import { SUPPORTED_KEYS } from "../core/harmony/keys";
import {
  EAR_TRAINING_CATALOG,
  generateEarExercise,
  gradeDegreeSequence,
  prependTonicChordAnchor,
} from "../core/earTraining/index";

describe("Ear Training - Melody & Harmony Engines", () => {
  const majorKey = { tonic: "C", mode: "major" as const };
  const minorKey = { tonic: "A", mode: "minor" as const };

  it("exposes all 10 studio exercises across 4 categories", () => {
    expect(EAR_TRAINING_CATALOG).toHaveLength(10);
  });

  it("generates melodic dictation with increasing length by difficulty and grades sequences", () => {
    const l1 = generateEarExercise("melodic_dictation", { key: majorKey, difficulty: 1 });
    const l5 = generateEarExercise("melodic_dictation", { key: minorKey, difficulty: 5 });

    expect(l1.answerDegrees).toHaveLength(4);
    expect(l5.answerDegrees).toHaveLength(8);
    expect(l1.referenceNotes?.length).toBeGreaterThan(0);
    expect(l1.referenceLabel).toBeTruthy();

    const exact = gradeDegreeSequence(l1.answerDegrees!, l1.answerDegrees!);
    expect(exact.allCorrect).toBe(true);
    expect(exact.correctCount).toBe(4);

    const partial = gradeDegreeSequence(["1", "X", l1.answerDegrees![2]!, "Y"], l1.answerDegrees!);
    expect(partial.allCorrect).toBe(false);
    expect(partial.perSlot[0]).toBe(l1.answerDegrees![0] === "1");
    expect(partial.perSlot[1]).toBe(false);
  });

  it("generates melody-over-chords with bass, chords, and melody stems", () => {
    for (const key of [majorKey, minorKey]) {
      const ex = generateEarExercise("melody_over_chords", { key, difficulty: 3 });
      expect(ex.supportsStems).toBe(true);
      const tracks = new Set(ex.notes.map((n) => n.track));
      expect(tracks.has("bass")).toBe(true);
      expect(tracks.has("chords")).toBe(true);
      expect(tracks.has("melody")).toBe(true);
      expect(ex.answerDegrees!.length).toBeGreaterThanOrEqual(4);
    }
  });

  it("generates bass line exercises with bass and chords stems across difficulties", () => {
    for (const key of [majorKey, minorKey]) {
      for (const diff of [1, 3, 5]) {
        const ex = generateEarExercise("bass_line", { key, difficulty: diff });
        expect(ex.supportsStems).toBe(true);
        expect(ex.notes.some((n) => n.track === "bass")).toBe(true);
        expect(ex.notes.some((n) => n.track === "chords")).toBe(true);
        expect(ex.answerDegrees!.length).toBeGreaterThanOrEqual(4);
      }
    }
  });

  it("generates reharmonization exercises where every choice has previewNotes", () => {
    for (const key of [majorKey, minorKey]) {
      const ex = generateEarExercise("reharmonization", { key, difficulty: 3 });
      expect(ex.choices!.length).toBeGreaterThanOrEqual(3);
      expect(ex.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
      for (const ch of ex.choices!) {
        expect(ch.previewNotes?.length).toBeGreaterThan(0);
      }
    }
  });

  it("generates chord quality exercises with both blockNotes and arpeggioNotes", () => {
    for (const diff of [1, 2, 3, 4, 5]) {
      const ex = generateEarExercise("chord_quality", { key: majorKey, difficulty: diff });
      expect(ex.supportsArpeggio).toBe(true);
      expect(ex.blockNotes!.length).toBeGreaterThanOrEqual(3);
      expect(ex.arpeggioNotes!.length).toBe(ex.blockNotes!.length);
      expect(ex.choices!.filter((c) => c.isCorrect)).toHaveLength(1);
      for (const ch of ex.choices!) {
        expect(ch.previewBlockNotes?.length).toBeGreaterThanOrEqual(3);
        expect(ch.previewArpeggioNotes?.length).toBe(ch.previewBlockNotes?.length);
        expect(ch.previewBlockNotes!.every((n) => n.time === 0)).toBe(true);
        for (let i = 1; i < ch.previewArpeggioNotes!.length; i++) {
          expect(ch.previewArpeggioNotes![i]!.time).toBeGreaterThan(
            ch.previewArpeggioNotes![i - 1]!.time
          );
        }
      }
    }
  });

  it("grounds chord quality exercises in the selected key across all supported keys and difficulties", () => {
    for (const key of SUPPORTED_KEYS) {
      const naturalScale =
        key.mode === "major"
          ? (Tonal.Key.majorKey(key.tonic).scale as readonly string[])
          : (Tonal.Key.minorKey(key.tonic).natural.scale as readonly string[]);
      const harmonicScale =
        key.mode === "minor"
          ? (Tonal.Key.minorKey(key.tonic).harmonic.scale as readonly string[])
          : [];

      const naturalChromas = new Set(naturalScale.map((n) => Tonal.Note.chroma(n)));
      const allowedRootChromas = new Set([
        ...naturalChromas,
        ...harmonicScale.map((n) => Tonal.Note.chroma(n)),
      ]);

      for (const diff of [1, 2, 3, 4, 5]) {
        const ex = generateEarExercise("chord_quality", { key, difficulty: diff });
        expect(ex.prompt).not.toContain("孤立和弦");
        expect(ex.referenceNotes?.length).toBeGreaterThan(0);
        expect(ex.referenceLabel).toBeTruthy();
        expect(ex.droneNotes?.length).toBe(1);
        expect(ex.comparisonClips?.length).toBe(1);

        const meta = ex.metadata as {
          roman?: string;
          rootName?: string;
          rootMidi?: number;
          isDiatonic?: boolean;
          contextNote?: string;
        };
        expect(meta).toBeDefined();
        expect(typeof meta.roman).toBe("string");
        expect(typeof meta.rootName).toBe("string");
        expect(typeof meta.rootMidi).toBe("number");
        expect(allowedRootChromas.has(meta.rootMidi! % 12)).toBe(true);

        if (meta.isDiatonic) {
          for (const note of ex.blockNotes!) {
            expect(naturalChromas.has(note.midi % 12)).toBe(true);
          }
        } else {
          expect(meta.contextNote).toBeTruthy();
          expect(ex.explanation).toContain(meta.contextNote!);
          expect(ex.explanation).toContain(meta.roman!);
        }
      }
    }
  });

  it("prepends a tonic triad anchor without mutating target notes", () => {
    for (const key of [majorKey, minorKey]) {
      const ex = generateEarExercise("chord_quality", { key, difficulty: 2 });
      const originalTimes = ex.blockNotes!.map((n) => n.time);
      const anchored = prependTonicChordAnchor(key, ex.blockNotes!);

      expect(ex.blockNotes!.map((n) => n.time)).toEqual(originalTimes);
      const anchorNotes = anchored.filter((n) => n.time === 0);
      const targetNotes = anchored.filter((n) => n.time > 0);

      expect(anchorNotes).toHaveLength(3);
      expect(targetNotes).toHaveLength(ex.blockNotes!.length);
      expect(targetNotes.every((n) => n.time >= 1.2)).toBe(true);

      const tonicChroma = Tonal.Note.chroma(key.tonic)!;
      const expectedTriadChromas =
        key.mode === "major"
          ? [tonicChroma, (tonicChroma + 4) % 12, (tonicChroma + 7) % 12]
          : [tonicChroma, (tonicChroma + 3) % 12, (tonicChroma + 7) % 12];
      expect(anchorNotes.map((n) => n.midi % 12)).toEqual(expectedTriadChromas);
    }
  });
});
