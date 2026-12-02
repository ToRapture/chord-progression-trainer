import * as Tonal from "tonal";
import { MusicalKey } from "../harmony/types";
import { romanToChordSymbol } from "../harmony/roman";
import { voiceProgression } from "../voicing/chooseBestVoicing";
import { getPreset } from "../voicing/presets";
import { ScheduledNote } from "../playback/synthEngine";
import { EarChoice, EarExercise } from "./types";
import {
  buildKeyEstablishmentCadence,
  degreeToMidi,
  getTonicMidi,
} from "./tonalityExercises";

let harmCounter = 0;
function nextHarmId(prefix: string): string {
  harmCounter++;
  return `${prefix}_${Date.now()}_${harmCounter}`;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function shuffle<T>(arr: T[]): T[] {
  const out = [...arr];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

interface BassProgressionSpec {
  label: string;
  romans: string[];
  bassDegrees: string[];
  minDiff: number;
}

export function generateBassLineExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const majorSpecs: BassProgressionSpec[] = [
    { label: "I → IV → V → I", romans: ["I", "IV", "V", "I"], bassDegrees: ["1", "4", "5", "1"], minDiff: 1 },
    { label: "I → vi → IV → V", romans: ["I", "vi", "IV", "V"], bassDegrees: ["1", "6", "4", "5"], minDiff: 1 },
    { label: "I → V → vi → IV", romans: ["I", "V", "vi", "IV"], bassDegrees: ["1", "5", "6", "4"], minDiff: 2 },
    { label: "ii → V → I → vi", romans: ["ii", "V", "I", "vi"], bassDegrees: ["2", "5", "1", "6"], minDiff: 2 },
    { label: "I → V/7 → vi → IV", romans: ["I", "V", "vi", "IV"], bassDegrees: ["1", "7", "6", "4"], minDiff: 3 },
    { label: "I → I/3 → IV → V", romans: ["I", "I", "IV", "V"], bassDegrees: ["1", "3", "4", "5"], minDiff: 3 },
    { label: "vi → vi/5 → IV → V", romans: ["vi", "vi", "IV", "V"], bassDegrees: ["6", "5", "4", "5"], minDiff: 4 },
    { label: "I → V/7 → vi → iii/5 → IV", romans: ["I", "V", "vi", "iii", "IV"], bassDegrees: ["1", "7", "6", "5", "4"], minDiff: 5 },
  ];

  const minorSpecs: BassProgressionSpec[] = [
    { label: "i → iv → V → i", romans: ["i", "iv", "V", "i"], bassDegrees: ["1", "4", "5", "1"], minDiff: 1 },
    { label: "i → VI → III → VII", romans: ["i", "VI", "III", "VII"], bassDegrees: ["1", "6", "3", "7"], minDiff: 1 },
    { label: "i → VII → VI → V", romans: ["i", "VII", "VI", "V"], bassDegrees: ["1", "7", "6", "5"], minDiff: 2 },
    { label: "i → V/7 → VI → iv", romans: ["i", "V", "VI", "iv"], bassDegrees: ["1", "#7", "6", "4"], minDiff: 3 },
    { label: "i → i/3 → iv → V", romans: ["i", "i", "iv", "V"], bassDegrees: ["1", "3", "4", "5"], minDiff: 3 },
    { label: "i → i/7 → VI → V", romans: ["i", "i", "VI", "V"], bassDegrees: ["1", "7", "6", "5"], minDiff: 4 },
  ];

  const specs = (key.mode === "major" ? majorSpecs : minorSpecs).filter(
    (s) => s.minDiff <= difficulty
  );
  const chosen = pick(specs);
  const symbols = chosen.romans.map((r) => romanToChordSymbol(r, key));
  const voiced = voiceProgression(symbols, chosen.romans, getPreset("piano", false));

  const stepSec = 1.15;
  const notes: ScheduledNote[] = [];

  voiced.forEach((vc, idx) => {
    const t = idx * stepSec;
    const bassDeg = chosen.bassDegrees[idx]!;
    // Place bass cleanly in octave 2-3
    let bassMidi = degreeToMidi(bassDeg, key, 2);
    if (bassMidi < 36) bassMidi += 12;

    notes.push({
      midi: bassMidi,
      time: t,
      duration: stepSec * 0.94,
      velocity: 0.86,
      track: "bass",
    });
    for (const u of vc.upperVoices) {
      notes.push({
        midi: u,
        time: t,
        duration: stepSec * 0.9,
        velocity: 0.52,
        track: "chords",
      });
    }
  });

  const cadence = buildKeyEstablishmentCadence(key, 0.44);
  const availableDegrees =
    key.mode === "major"
      ? ["1", "2", "3", "4", "5", "6", "7"]
      : ["1", "2", "3", "4", "5", "6", "7", "#7"];

  return {
    id: nextHarmId("ear_bass"),
    kind: "bass_line",
    category: "harmony",
    title: "Bass Line & Inversion Dictation",
    prompt: `Listen to the progression in ${key.tonic} ${key.mode} and transcribe the ${chosen.bassDegrees.length}-note bass line (watch for slash-chord inversions!).`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: cadence.notes,
    answerDegrees: chosen.bassDegrees,
    availableDegrees,
    supportsStems: true,
    explanation: `Harmony: ${chosen.label} (${symbols.join(" → ")}). Bass degrees: ${chosen.bassDegrees.join(" → ")}.`,
  };
}

export function generateReharmonizationExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  // Fix melody note at degree 3 (in major: E5 in C major; in minor: C5 in A minor)
  // or degree 5 at higher difficulty
  const melDegree = difficulty >= 3 && Math.random() < 0.5 ? "5" : "3";
  const melMidi = degreeToMidi(melDegree, key, 5);
  const melChroma = melMidi % 12;

  const candidateRomans =
    key.mode === "major"
      ? ["I", "vi", "iii", "IVmaj7", "ii", "V", "VI7", "bVI"]
      : ["i", "III", "VI", "iv", "v", "V", "iiø7"];

  // Keep chords that naturally contain melChroma (or color it as 7th/9th)
  const matching: { roman: string; symbol: string; notes: number[] }[] = [];
  for (const r of candidateRomans) {
    const sym = romanToChordSymbol(r, key);
    const pcs = Tonal.Chord.get(sym).notes;
    const hasMelTone = pcs.some((pc) => Tonal.Note.chroma(pc) === melChroma);
    if (!hasMelTone) continue;
    const vc = voiceProgression([sym], [r], getPreset("piano", false))[0]!;
    matching.push({
      roman: r,
      symbol: sym,
      notes: [vc.bass, ...vc.upperVoices.filter((u) => u < melMidi - 2)],
    });
  }

  const pool = matching.slice(0, difficulty <= 2 ? 4 : 6);
  const target = pick(pool);

  const buildReharmClip = (entry: { roman: string; symbol: string; notes: number[] }): ScheduledNote[] => {
    const out: ScheduledNote[] = entry.notes.map((m, idx) => ({
      midi: m,
      time: 0,
      duration: 1.55,
      velocity: idx === 0 ? 0.72 : 0.56,
      track: "chords",
    }));
    out.push({
      midi: melMidi,
      time: 0,
      duration: 1.65,
      velocity: 0.9,
      track: "melody",
    });
    return out;
  };

  const cadence = buildKeyEstablishmentCadence(key, 0.42);
  const targetClip = buildReharmClip(target).map((n) => ({
    ...n,
    time: cadence.endTime + 0.35 + n.time,
  }));

  const choices: EarChoice[] = shuffle(
    pool.map((entry, i) => ({
      id: entry.roman === target.roman ? "correct" : `dist_${i}`,
      label: `${entry.roman} (${entry.symbol})`,
      sublabel: "Hear this chord under the same melody note",
      isCorrect: entry.roman === target.roman,
      previewNotes: buildReharmClip(entry),
      previewLabel: `Hear ${entry.roman}`,
    }))
  );

  const melNoteName = Tonal.Note.fromMidi(melMidi) ?? `degree ${melDegree}`;

  return {
    id: nextHarmId("ear_reharm"),
    kind: "reharmonization",
    category: "harmony",
    title: "Reharmonization (Same Melody, Different Chord)",
    prompt: `The top melody note stays fixed on ${melNoteName} (degree ${melDegree} in ${key.tonic} ${key.mode}). Which chord is harmonizing it?`,
    key,
    difficulty,
    inputMode: "choice",
    notes: [...cadence.notes, ...targetClip],
    referenceNotes: cadence.notes,
    choices,
    answerChoiceId: "correct",
    explanation: `The fixed melody note ${melNoteName} (degree ${melDegree}) was harmonized by ${target.roman} (${target.symbol}). Click any choice below to compare how each chord recolors the exact same melody note!`,
  };
}

interface ChordQualitySpec {
  id: string;
  label: string;
  sublabel: string;
  intervals: number[];
  minDiff: number;
}

const CHORD_QUALITIES: ChordQualitySpec[] = [
  { id: "maj", label: "Major Triad", sublabel: "1 - 3 - 5", intervals: [0, 4, 7], minDiff: 1 },
  { id: "min", label: "Minor Triad", sublabel: "1 - b3 - 5", intervals: [0, 3, 7], minDiff: 1 },
  { id: "dim", label: "Diminished Triad", sublabel: "1 - b3 - b5", intervals: [0, 3, 6], minDiff: 2 },
  { id: "aug", label: "Augmented Triad", sublabel: "1 - 3 - #5", intervals: [0, 4, 8], minDiff: 2 },
  { id: "sus2", label: "Suspended 2nd (sus2)", sublabel: "1 - 2 - 5", intervals: [0, 2, 7], minDiff: 2 },
  { id: "sus4", label: "Suspended 4th (sus4)", sublabel: "1 - 4 - 5", intervals: [0, 5, 7], minDiff: 2 },
  { id: "maj7", label: "Major 7th (maj7)", sublabel: "1 - 3 - 5 - 7", intervals: [0, 4, 7, 11], minDiff: 3 },
  { id: "min7", label: "Minor 7th (m7)", sublabel: "1 - b3 - 5 - b7", intervals: [0, 3, 7, 10], minDiff: 3 },
  { id: "dom7", label: "Dominant 7th (7)", sublabel: "1 - 3 - 5 - b7", intervals: [0, 4, 7, 10], minDiff: 3 },
  { id: "m7b5", label: "Half-Diminished (m7b5)", sublabel: "1 - b3 - b5 - b7", intervals: [0, 3, 6, 10], minDiff: 4 },
  { id: "dim7", label: "Diminished 7th (dim7)", sublabel: "1 - b3 - b5 - bb7", intervals: [0, 3, 6, 9], minDiff: 4 },
  { id: "add9", label: "Add 9 (add9)", sublabel: "1 - 3 - 5 - 9", intervals: [0, 4, 7, 14], minDiff: 4 },
  { id: "mMaj7", label: "Minor Major 7th", sublabel: "1 - b3 - 5 - 7", intervals: [0, 3, 7, 11], minDiff: 5 },
  { id: "7sus4", label: "7sus4", sublabel: "1 - 4 - 5 - b7", intervals: [0, 5, 7, 10], minDiff: 5 },
  { id: "maj9", label: "Major 9th (maj9)", sublabel: "1 - 3 - 5 - 7 - 9", intervals: [0, 4, 7, 11, 14], minDiff: 5 },
];

export function generateChordQualityExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const pool = CHORD_QUALITIES.filter((q) => q.minDiff <= difficulty);
  const target = pick(pool);

  // Randomize root around C4 (55..67) so ear focuses on quality, not memorized pitch
  const rootMidi = 55 + Math.floor(Math.random() * 12);
  const rootName = Tonal.Note.fromMidi(rootMidi)?.replace(/\d/g, "") ?? key.tonic;

  const toBlock = (spec: ChordQualitySpec): ScheduledNote[] =>
    spec.intervals.map((iv) => ({
      midi: rootMidi + iv,
      time: 0,
      duration: 1.45,
      velocity: 0.72,
      track: "chords",
    }));

  const toArp = (spec: ChordQualitySpec): ScheduledNote[] =>
    spec.intervals.map((iv, idx) => ({
      midi: rootMidi + iv,
      time: idx * 0.22,
      duration: 1.45 - idx * 0.14,
      velocity: idx === 0 ? 0.78 : 0.68,
      track: "chords",
    }));

  const blockNotes = toBlock(target);
  const arpeggioNotes = toArp(target);

  // Pick up to 6 choices (always including target)
  const distractorPool = shuffle(pool.filter((q) => q.id !== target.id)).slice(0, 5);
  const choiceSpecs = shuffle([target, ...distractorPool]);

  const choices: EarChoice[] = choiceSpecs.map((q) => ({
    id: q.id,
    label: q.label,
    sublabel: q.sublabel,
    isCorrect: q.id === target.id,
    previewNotes: toArp(q),
    previewLabel: `Hear ${q.label.split(" ")[0]}`,
  }));

  return {
    id: nextHarmId("ear_qual"),
    kind: "chord_quality",
    category: "harmony",
    title: "Chord Quality & Color Recognition",
    prompt: `Listen to the chord built on ${rootName} and identify its quality/extension.`,
    key,
    difficulty,
    inputMode: "choice",
    notes: blockNotes,
    blockNotes,
    arpeggioNotes,
    choices,
    answerChoiceId: target.id,
    supportsArpeggio: true,
    explanation: `The chord on ${rootName} was ${target.label} (${target.sublabel}). Toggle Block / Arpeggio to hear each interval clearly.`,
  };
}
