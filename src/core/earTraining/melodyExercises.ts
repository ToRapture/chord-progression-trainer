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

function modeZh(mode: "major" | "minor"): string {
  return mode === "major" ? "大调" : "小调";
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
    1: [0.78, 0.78, 0.78, 1.25],
    2: [0.72, 0.72, 0.72, 0.72, 1.25],
    3: [0.7, 0.52, 0.52, 0.74, 0.7, 1.25],
    4: [0.85, 0.45, 0.7, 0.7, 0.52, 0.52, 1.25],
    5: [0.68, 0.42, 0.75, 0.45, 0.7, 0.48, 0.68, 1.3],
  };
  const durs = durationsByDiff[Math.min(5, Math.max(1, difficulty))]!;

  const cadence = buildKeyEstablishmentCadence(key, 0.82);
  const startMidi = degreeToMidi(degrees[0]!, key, 4);
  const startNoteName = Tonal.Note.fromMidi(startMidi) ?? `${degrees[0]} 级`;
  const refNotes: ScheduledNote[] = [
    ...cadence.notes,
    {
      midi: startMidi,
      time: cadence.endTime + 0.4,
      duration: 0.9,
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
      duration: Math.max(0.28, dur * 0.92),
      velocity: 0.86,
      track: "melody",
    });
    cursor += dur;
  }

  return {
    id: nextMelId("ear_mel"),
    kind: "melodic_dictation",
    category: "melody",
    title: "首调旋律听写（简谱扒谱）",
    prompt: `参考调性：${key.tonic} ${modeZh(key.mode)}（起始音为 ${degrees[0]}）。请用首调音级拼出听到的 ${length} 个旋律音。`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: refNotes,
    referenceLabel: `${cadence.label} + 起始音 ${startNoteName}（${degrees[0]} 级）`,
    answerDegrees: degrees,
    availableDegrees: diatonic,
    explanation: `在 ${key.tonic} ${modeZh(key.mode)} 中，这段旋律的首调音级为：${degrees.join(" → ")}。先锁定起始音 (${degrees[0]})，再分辨级进与三度/五度跳进。`,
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
  const stepSec = 1.85;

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
      duration: notesPerChord === 1 ? stepSec * 0.9 : stepSec * 0.46,
      velocity: 0.88,
      track: "melody",
    });

    if (notesPerChord === 2) {
      const idx1 = diatonic.indexOf(safeDeg1);
      const stepIdx = Math.min(
        diatonic.length - 1,
        Math.max(0, idx1 + (Math.random() < 0.5 ? 1 : -1))
      );
      const deg2 =
        diatonic[stepIdx === idx1 ? (idx1 + 1) % diatonic.length : stepIdx]!;
      const melMidi2 = degreeToMidi(deg2, key, 5);
      answerDegrees.push(deg2);
      notes.push({
        midi: melMidi2,
        time: t + stepSec * 0.5,
        duration: stepSec * 0.46,
        velocity: 0.82,
        track: "melody",
      });
    }
  });

  const cadence = buildKeyEstablishmentCadence(key, 0.82);

  return {
    id: nextMelId("ear_moc"),
    kind: "melody_over_chords",
    category: "melody",
    title: "和声背景下的旋律扒谱（分轨）",
    prompt: `在 ${romans.join(" → ")}（${key.tonic} ${modeZh(key.mode)}）伴奏下听出顶层 ${answerDegrees.length} 个旋律音（可用下方分轨混音开关单独听旋律或伴奏）。`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    answerDegrees,
    availableDegrees: diatonic,
    supportsStems: true,
    explanation: `伴奏进行：${romans.join(" → ")}（${symbols.join(" → ")}）。顶层主旋律首调音级为：${answerDegrees.join(" → ")}。`,
  };
}
