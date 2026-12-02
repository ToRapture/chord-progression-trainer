import * as Tonal from "tonal";
import { MusicalKey } from "../harmony/types";
import { romanToChordSymbol } from "../harmony/roman";
import { voiceProgression } from "../voicing/chooseBestVoicing";
import { getPreset } from "../voicing/presets";
import { ScheduledNote } from "../playback/synthEngine";
import { EarExercise } from "./types";
import {
  buildKeyEstablishmentCadence,
  degreeToMidi,
  getTonicMidi,
} from "./tonalityExercises";

let melCounter = 0;
function nextMelId(prefix: string): string {
  melCounter++;
  return `${prefix}_${Date.now()}_${melCounter}`;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

export interface SequenceGradeResult {
  correctCount: number;
  total: number;
  allCorrect: boolean;
  perSlot: boolean[];
}

export function gradeDegreeSequence(
  user: string[],
  answer: string[]
): SequenceGradeResult {
  const perSlot = answer.map((ans, idx) => user[idx] === ans);
  const correctCount = perSlot.filter(Boolean).length;
  return {
    correctCount,
    total: answer.length,
    allCorrect: user.length === answer.length && correctCount === answer.length,
    perSlot,
  };
}

export function generateMelodicDictationExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const pentatonic =
    key.mode === "major" ? ["1", "2", "3", "5", "6"] : ["1", "3", "4", "5", "7"];
  const diatonic = ["1", "2", "3", "4", "5", "6", "7"];

  const length =
    difficulty <= 1
      ? 4
      : difficulty === 2
      ? 5
      : difficulty === 3
      ? 6
      : difficulty === 4
      ? 7
      : 8;

  const pool = difficulty <= 1 ? pentatonic : diatonic;
  const startPool = ["1", "3", "5"];
  const endPool = ["1", "3", "5"];

  const degrees: string[] = [pick(startPool)];
  for (let i = 1; i < length - 1; i++) {
    const prevIdx = pool.indexOf(degrees[i - 1]!);
    const maxStep = difficulty <= 2 ? 2 : difficulty === 3 ? 3 : 4;
    const candidates = pool.filter((_, idx) => {
      const dist = Math.abs(idx - prevIdx);
      return dist >= 1 && dist <= maxStep;
    });
    degrees.push(pick(candidates.length > 0 ? candidates : pool));
  }
  degrees.push(pick(endPool));

  const durationsByDiff: Record<number, number[]> = {
    1: [0.55, 0.55, 0.55, 0.9],
    2: [0.5, 0.5, 0.5, 0.5, 0.9],
    3: [0.48, 0.34, 0.34, 0.52, 0.48, 0.9],
    4: [0.65, 0.28, 0.48, 0.48, 0.34, 0.34, 0.9],
    5: [0.45, 0.26, 0.52, 0.28, 0.48, 0.3, 0.45, 0.95],
  };
  const durs = durationsByDiff[Math.min(5, Math.max(1, difficulty))]!;

  const cadence = buildKeyEstablishmentCadence(key, 0.44);
  const refNotes: ScheduledNote[] = [
    ...cadence.notes,
    {
      midi: degreeToMidi(degrees[0]!, key, 4),
      time: cadence.endTime + 0.3,
      duration: 0.65,
      velocity: 0.78,
      track: "melody",
    },
  ];

  const notes: ScheduledNote[] = [];
  let cursor = 0;
  for (let i = 0; i < degrees.length; i++) {
    const dur = durs[i % durs.length]!;
    notes.push({
      midi: degreeToMidi(degrees[i]!, key, 4),
      time: cursor,
      duration: Math.max(0.2, dur * 0.9),
      velocity: 0.86,
      track: "melody",
    });
    cursor += dur;
  }

  return {
    id: nextMelId("ear_mel"),
    kind: "melodic_dictation",
    category: "melody",
    title: "Melodic Dictation (Movable-Do)",
    prompt: `Reference key: ${key.tonic} ${key.mode} (starts on ${degrees[0]}). Transcribe the ${length}-note melody using scale degrees.`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: refNotes,
    answerDegrees: degrees,
    availableDegrees: diatonic,
    explanation: `Melody in ${key.tonic} ${key.mode}: ${degrees.join(" → ")}. Anchor your ear on the starting degree (${degrees[0]}) and track stepwise vs chordal leaps.`,
  };
}

function getDegreeForChordTone(
  chroma: number,
  tonicChroma: number,
  mode: "major" | "minor"
): string {
  const offset = (chroma - tonicChroma + 12) % 12;
  const majorMap: Record<number, string> = {
    0: "1",
    2: "2",
    3: "b3",
    4: "3",
    5: "4",
    6: "#4",
    7: "5",
    8: "b6",
    9: "6",
    10: "b7",
    11: "7",
  };
  const minorMap: Record<number, string> = {
    0: "1",
    2: "2",
    3: "3",
    4: "#3",
    5: "4",
    6: "#4",
    7: "5",
    8: "6",
    9: "#6",
    10: "7",
    11: "#7",
  };
  return (mode === "major" ? majorMap : minorMap)[offset] ?? "1";
}

export function generateMelodyOverChordsExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const majorProgs = [
    ["I", "V", "vi", "IV"],
    ["I", "IV", "V", "I"],
    ["I", "vi", "IV", "V"],
    ["ii", "V", "I", "vi"],
  ];
  const minorProgs = [
    ["i", "iv", "V", "i"],
    ["i", "VI", "III", "VII"],
    ["i", "VI", "iv", "V"],
  ];

  const romans = pick(key.mode === "major" ? majorProgs : minorProgs);
  const symbols = romans.map((r) => romanToChordSymbol(r, key));
  const voiced = voiceProgression(symbols, romans, getPreset("piano", false));

  const tonicChroma = getTonicMidi(key.tonic, 4) % 12;
  const diatonic = ["1", "2", "3", "4", "5", "6", "7"];
  const notesPerChord = difficulty <= 2 ? 1 : 2;
  const stepSec = 1.1;

  const notes: ScheduledNote[] = [];
  const answerDegrees: string[] = [];

  voiced.forEach((vc, idx) => {
    const t = idx * stepSec;
    notes.push({
      midi: vc.bass,
      time: t,
      duration: stepSec * 0.94,
      velocity: 0.68,
      track: "bass",
    });
    for (const u of vc.upperVoices) {
      notes.push({
        midi: u,
        time: t,
        duration: stepSec * 0.92,
        velocity: 0.54,
        track: "chords",
      });
    }

    // Strong-beat melody note from chord tones in octave 5
    const chordPcs = Tonal.Chord.get(vc.chordSymbol).notes;
    const chosenPc = pick(chordPcs.length > 0 ? chordPcs : [key.tonic]);
    const chordToneChroma = Tonal.Note.chroma(chosenPc) ?? tonicChroma;
    const deg1 = getDegreeForChordTone(chordToneChroma, tonicChroma, key.mode);
    const safeDeg1 = diatonic.includes(deg1) ? deg1 : "1";
    const melMidi1 = degreeToMidi(safeDeg1, key, 5);

    answerDegrees.push(safeDeg1);
    notes.push({
      midi: melMidi1,
      time: t,
      duration: notesPerChord === 1 ? stepSec * 0.9 : stepSec * 0.45,
      velocity: 0.88,
      track: "melody",
    });

    if (notesPerChord === 2) {
      // Second note: stepwise neighbor or another chord tone
      const idx1 = diatonic.indexOf(safeDeg1);
      const stepIdx = Math.min(diatonic.length - 1, Math.max(0, idx1 + (Math.random() < 0.5 ? 1 : -1)));
      const deg2 = diatonic[stepIdx === idx1 ? (idx1 + 1) % diatonic.length : stepIdx]!;
      const melMidi2 = degreeToMidi(deg2, key, 5);
      answerDegrees.push(deg2);
      notes.push({
        midi: melMidi2,
        time: t + stepSec * 0.5,
        duration: stepSec * 0.45,
        velocity: 0.82,
        track: "melody",
      });
    }
  });

  const cadence = buildKeyEstablishmentCadence(key, 0.44);

  return {
    id: nextMelId("ear_moc"),
    kind: "melody_over_chords",
    category: "melody",
    title: "Melody over Harmony (Stem Mixer)",
    prompt: `Listen to the melody over ${romans.join(" → ")} in ${key.tonic} ${key.mode}. Transcribe the ${answerDegrees.length}-note top melody (use the Stem Mixer to isolate tracks!).`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: cadence.notes,
    answerDegrees,
    availableDegrees: diatonic,
    supportsStems: true,
    explanation: `Progression: ${romans.join(" → ")} (${symbols.join(" → ")}). Top melody degrees: ${answerDegrees.join(" → ")}.`,
  };
}
