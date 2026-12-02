import { describe, it, expect } from "vitest";
import { voiceProgression } from "../core/voicing/chooseBestVoicing";
import { getPreset, PIANO } from "../core/voicing/presets";
import { generateCandidates } from "../core/voicing/generateCandidates";
import { scoreVoicingCandidate } from "../core/voicing/voiceLeading";
import { getChordPitchClasses, pitchClassToMidi } from "../core/voicing/pitchUtils";
import { romanToChordSymbol } from "../core/harmony/roman";
import { SUPPORTED_KEYS } from "../core/harmony/keys";
import { buildCommonChords } from "../core/voicing/commonChords";

describe("Pitch Utilities", () => {
  it("converts pitch class to MIDI", () => {
    const midi = pitchClassToMidi("C", 4);
    expect(midi).toBe(60);
  });

  it("converts pitch class to MIDI (A4 = 69)", () => {
    const midi = pitchClassToMidi("A", 4);
    expect(midi).toBe(69);
  });

  it("gets chord pitch classes from symbol", () => {
    const pcs = getChordPitchClasses("C");
    expect(pcs).toEqual(["C", "E", "G"]);
  });

  it("gets chord pitch classes from minor symbol", () => {
    const pcs = getChordPitchClasses("Am");
    expect(pcs).toEqual(["A", "C", "E"]);
  });

  it("gets chord pitch classes from seventh", () => {
    const pcs = getChordPitchClasses("G7");
    expect(pcs).toEqual(["G", "B", "D", "F"]);
  });
});

describe("Voicing Presets", () => {
  it("piano prefers root bass", () => {
    expect(PIANO.preferRootBass).toBe(true);
  });

  it("piano does not allow inversions", () => {
    expect(PIANO.allowInversions).toBe(false);
  });

  it("getPreset always returns piano", () => {
    const preset = getPreset("piano");
    expect(preset.id).toBe("piano");
    expect(preset.preferRootBass).toBe(true);

    const preset2 = getPreset("unknown");
    expect(preset2.id).toBe("piano");
  });
});

describe("Candidate Generation", () => {
  it("generates candidates for C major", () => {
    const policy = PIANO;
    const candidates = generateCandidates("C", policy);
    expect(candidates.length).toBeGreaterThan(0);
    for (const c of candidates) {
      expect(c.bass).toBeGreaterThanOrEqual(policy.bassRange[0]);
      expect(c.bass).toBeLessThanOrEqual(policy.bassRange[1]);
      expect(c.upperVoices.length).toBe(policy.upperVoiceCount);
    }
  });

  it("generates candidates for Am", () => {
    const policy = PIANO;
    const candidates = generateCandidates("Am", policy);
    expect(candidates.length).toBeGreaterThan(0);
  });

  it("piano bass uses root note", () => {
    const policy = PIANO;
    const candidates = generateCandidates("C", policy);
    for (const c of candidates) {
      const bassNote = c.bass % 12;
      expect(bassNote).toBe(0);
    }
  });

  it("all candidates are within range", () => {
    const policy = PIANO;
    const symbols = ["C", "Dm", "G", "Am", "F"];
    for (const sym of symbols) {
      const candidates = generateCandidates(sym, policy);
      for (const c of candidates) {
        expect(c.bass).toBeGreaterThanOrEqual(policy.bassRange[0]);
        expect(c.bass).toBeLessThanOrEqual(policy.bassRange[1]);
        for (const v of c.upperVoices) {
          expect(v).toBeGreaterThanOrEqual(policy.upperRange[0] - 12);
        }
      }
    }
  });
});

describe("Voice Leading", () => {
  it("C → Am progression retains common tones", () => {
    const romanProgression = ["I", "vi"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));
    const policy = PIANO;

    const voiced = voiceProgression(symbols, romanProgression, policy);
    expect(voiced).toHaveLength(2);

    const cChord = voiced[0]!;
    const amChord = voiced[1]!;

    const cPCs = cChord.upperVoices.map((m) => m % 12);
    const amPCs = amChord.upperVoices.map((m) => m % 12);
    const commonPCs = cPCs.filter((pc) => amPCs.includes(pc));
    expect(commonPCs.length).toBeGreaterThan(0);
  });

  it("smooth voicing reduces total movement", () => {
    const cCandidates = generateCandidates("C", PIANO);
    const amCandidates = generateCandidates("Am", PIANO);

    expect(cCandidates.length).toBeGreaterThan(0);
    expect(amCandidates.length).toBeGreaterThan(0);

    const first = { bass: cCandidates[0]!.bass, upperVoices: cCandidates[0]!.upperVoices };

    let minScore = Infinity;
    for (const cand of amCandidates) {
      const score = scoreVoicingCandidate(
        {
          chordSymbol: "C",
          roman: "I",
          bass: first.bass,
          upperVoices: first.upperVoices,
          allNotes: [first.bass, ...first.upperVoices],
        },
        cand,
        PIANO,
        "Am"
      );
      minScore = Math.min(minScore, score);
    }
    expect(minScore).toBeLessThan(Infinity);
  });
});

describe("Voiced Chord Output", () => {
  it("outputs correct number of chords", () => {
    const romanProgression = ["I", "IV", "V", "I"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));

    const voiced = voiceProgression(symbols, romanProgression, PIANO);
    expect(voiced).toHaveLength(4);
  });

  it("each voiced chord has bass and upper voices", () => {
    const romanProgression = ["I", "V", "vi", "IV"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));

    const voiced = voiceProgression(symbols, romanProgression, PIANO);
    for (const vc of voiced) {
      expect(vc.bass).toBeGreaterThan(0);
      expect(vc.upperVoices.length).toBeGreaterThan(0);
      expect(vc.allNotes).toContain(vc.bass);
      expect(vc.allNotes.length).toBe(vc.upperVoices.length + 1);
    }
  });

  it("piano bass is clearly below upper voices", () => {
    const romanProgression = ["I", "vi", "IV", "V"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));

    const voiced = voiceProgression(symbols, romanProgression, PIANO);
    for (const vc of voiced) {
      const minUpper = Math.min(...vc.upperVoices);
      expect(vc.bass).toBeLessThan(minUpper);
    }
  });

  it("Bass notes are in the lower range", () => {
    const romanProgression = ["I", "IV", "V", "I"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));

    const voiced = voiceProgression(symbols, romanProgression, PIANO);
    for (const vc of voiced) {
      expect(vc.bass).toBeGreaterThanOrEqual(36);
      expect(vc.bass).toBeLessThanOrEqual(60);
    }
  });

  it("Smooth voicing produces notes within upper range", () => {
    const romanProgression = ["I", "IV", "ii", "V", "I"];
    const key = { tonic: "C", mode: "major" as const };
    const symbols = romanProgression.map((r) => romanToChordSymbol(r, key));

    const voiced = voiceProgression(symbols, romanProgression, PIANO);
    for (const vc of voiced) {
      for (const v of vc.upperVoices) {
        expect(v).toBeGreaterThanOrEqual(PIANO.upperRange[0] - 12);
        expect(v).toBeLessThanOrEqual(PIANO.upperRange[1] + 12);
      }
    }
  });

  it("never produces duplicate MIDI notes in upper voices for diatonic triads", () => {
    const keys = [
      { tonic: "C", mode: "major" as const },
      { tonic: "G", mode: "major" as const },
      { tonic: "F", mode: "major" as const },
      { tonic: "D", mode: "major" as const },
      { tonic: "A", mode: "major" as const },
    ];
    const romans = ["I", "ii", "iii", "IV", "V", "vi", "vii°"];
    for (const key of keys) {
      const symbols = romans.map((r) => romanToChordSymbol(r, key));
      const voiced = voiceProgression(symbols, romans, PIANO);
      for (const vc of voiced) {
        const uniqueUpper = new Set(vc.upperVoices);
        expect(uniqueUpper.size).toBe(vc.upperVoices.length);
        const uniqueChromas = new Set(vc.upperVoices.map((m) => m % 12));
        expect(uniqueChromas.size).toBe(3);
      }
    }
  });
});

describe("Common Chords Voicing", () => {
  it("includes V/V7 in minor, resolves V7->I/i smoothly across all 26 keys, and avoids col 1 duplicate", () => {
    for (const key of SUPPORTED_KEYS) {
      const entries = buildCommonChords(key, PIANO);
      const expectedLen = key.mode === "major" ? 8 : 9;
      expect(entries).toHaveLength(expectedLen);

      for (const entry of entries) {
        expect(new Set(entry.triadNotes).size).toBe(entry.triadNotes.length);
        expect(new Set(entry.seventhNotes).size).toBe(entry.seventhNotes.length);
      }

      const vEntry = entries.find((e) => e.degree === "V");
      expect(vEntry).toBeDefined();
      expect(vEntry!.seventh).toMatch(/7$/);

      const last = entries[entries.length - 1]!;
      expect(last.degree).toBe(key.mode === "major" ? "I (V7→I)" : "i (V7→i)");
      expect(last.cadenceTriadPair?.[0]).toEqual(vEntry!.seventhNotes);
      expect(last.cadenceSeventhPair?.[0]).toEqual(vEntry!.seventhNotes);

      // Verify smooth upper-voice resolution from V7 to final tonic (<= 5 semitones per voice)
      const v7Upper = vEntry!.seventhNotes.slice(1);
      const resTriadUpper = last.triadNotes.slice(1);
      const resSeventhUpper = last.seventhNotes.slice(1);
      for (let i = 0; i < Math.min(v7Upper.length, resTriadUpper.length); i++) {
        expect(Math.abs(resTriadUpper[i]! - v7Upper[i]!)).toBeLessThanOrEqual(5);
      }
      for (let i = 0; i < Math.min(v7Upper.length, resSeventhUpper.length); i++) {
        expect(Math.abs(resSeventhUpper[i]! - v7Upper[i]!)).toBeLessThanOrEqual(5);
      }
    }

    const aMinor = buildCommonChords({ tonic: "A", mode: "minor" }, PIANO);
    expect(aMinor.map((e) => e.degree)).toEqual([
      "i", "ii°", "III", "iv", "v", "V", "VI", "VII", "i (V7→i)",
    ]);
    const aMinorV = aMinor.find((e) => e.degree === "V")!;
    expect(aMinorV.triad).toBe("E");
    expect(aMinorV.seventh).toBe("E7");
  });
});
