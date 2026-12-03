import * as Tonal from "tonal";
import { MusicalKey } from "../harmony/types";
import { ScheduledNote } from "../playback/synthEngine";
import { EarChoice, EarComparisonClip, EarExercise, IntervalPresentationMode } from "./types";
import { buildKeyEstablishmentCadence, getTonicMidi } from "./tonalityExercises";

let intervalCounter = 0;
function nextIntervalId(): string {
  intervalCounter++;
  return `ear_interval_${Date.now()}_${intervalCounter}`;
}

function pick<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]!;
}

function modeZh(mode: "major" | "minor"): string {
  return mode === "major" ? "大调" : "小调";
}

export interface DiatonicIntervalSpec {
  id: string;
  semitones: number;
  label: string;
  sublabel: string;
  minDiff: number;
}

export const DIATONIC_INTERVALS: readonly DiatonicIntervalSpec[] = [
  { id: "P1", semitones: 0, label: "纯一度 (P1)", sublabel: "0 半音 · 同度", minDiff: 1 },
  { id: "m2", semitones: 1, label: "小二度 (m2)", sublabel: "1 半音", minDiff: 2 },
  { id: "M2", semitones: 2, label: "大二度 (M2)", sublabel: "2 半音", minDiff: 2 },
  { id: "m3", semitones: 3, label: "小三度 (m3)", sublabel: "3 半音", minDiff: 1 },
  { id: "M3", semitones: 4, label: "大三度 (M3)", sublabel: "4 半音", minDiff: 1 },
  { id: "P4", semitones: 5, label: "纯四度 (P4)", sublabel: "5 半音", minDiff: 1 },
  { id: "TT", semitones: 6, label: "三全音 (增四/减五)", sublabel: "6 半音 · A4 / d5", minDiff: 5 },
  { id: "P5", semitones: 7, label: "纯五度 (P5)", sublabel: "7 半音", minDiff: 1 },
  { id: "m6", semitones: 8, label: "小六度 (m6)", sublabel: "8 半音", minDiff: 3 },
  { id: "M6", semitones: 9, label: "大六度 (M6)", sublabel: "9 半音", minDiff: 3 },
  { id: "m7", semitones: 10, label: "小七度 (m7)", sublabel: "10 半音", minDiff: 4 },
  { id: "M7", semitones: 11, label: "大七度 (M7)", sublabel: "11 半音", minDiff: 4 },
  { id: "P8", semitones: 12, label: "纯八度 (P8)", sublabel: "12 半音", minDiff: 1 },
];

export interface DiatonicIntervalPair {
  lowDegIdx: number;
  highDegIdx: number;
  lowDegree: string;
  highDegree: string;
  lowMidi: number;
  highMidi: number;
  lowName: string;
  highName: string;
  tritoneSpelling?: string;
}

const MAJOR_BASE_OFFSETS = [0, 2, 4, 5, 7, 9, 11];
const MINOR_BASE_OFFSETS = [0, 2, 3, 5, 7, 8, 10];

function spellDiatonicMidi(pitchClass: string, midi: number): string {
  for (const oct of [2, 3, 4, 5, 6]) {
    const candidate = `${pitchClass}${oct}`;
    if (Tonal.Note.midi(candidate) === midi) {
      return candidate;
    }
  }
  return Tonal.Note.fromMidi(midi) ?? pitchClass;
}

export function findDiatonicIntervalPairs(
  key: MusicalKey,
  semitones: number
): DiatonicIntervalPair[] {
  const baseOffsets = key.mode === "major" ? MAJOR_BASE_OFFSETS : MINOR_BASE_OFFSETS;
  const scaleOffsets: number[] = [];
  for (let oct = 0; oct <= 2; oct++) {
    for (const off of baseOffsets) {
      scaleOffsets.push(oct * 12 + off);
    }
  }

  const keyScale =
    key.mode === "major"
      ? Tonal.Key.majorKey(key.tonic).scale
      : Tonal.Key.minorKey(key.tonic).natural.scale;

  const chroma = Tonal.Note.chroma(key.tonic) ?? 0;
  const baseTonicMidi = chroma >= 7 ? 48 + chroma : 60 + chroma;

  const pairs: DiatonicIntervalPair[] = [];
  for (let lowDegIdx = 0; lowDegIdx < 7; lowDegIdx++) {
    for (let highDegIdx = lowDegIdx; highDegIdx <= lowDegIdx + 7; highDegIdx++) {
      if (scaleOffsets[highDegIdx]! - scaleOffsets[lowDegIdx]! !== semitones) {
        continue;
      }
      let lowMidi = baseTonicMidi + scaleOffsets[lowDegIdx]!;
      let highMidi = lowMidi + semitones;
      if (highMidi > 79 && lowMidi - 12 >= 48) {
        lowMidi -= 12;
        highMidi -= 12;
      }

      const lowPc = keyScale[lowDegIdx % 7] ?? Tonal.Note.pitchClass(Tonal.Note.fromMidi(lowMidi) ?? "");
      const highPc = keyScale[highDegIdx % 7] ?? Tonal.Note.pitchClass(Tonal.Note.fromMidi(highMidi) ?? "");

      pairs.push({
        lowDegIdx,
        highDegIdx,
        lowDegree: String(lowDegIdx + 1),
        highDegree: String((highDegIdx % 7) + 1),
        lowMidi,
        highMidi,
        lowName: spellDiatonicMidi(lowPc, lowMidi),
        highName: spellDiatonicMidi(highPc, highMidi),
        tritoneSpelling:
          semitones === 6
            ? highDegIdx - lowDegIdx === 3
              ? "增四度 (A4)"
              : "减五度 (d5)"
            : undefined,
      });
    }
  }

  return pairs;
}

export function buildIntervalNotes(
  lowMidi: number,
  highMidi: number,
  presentation: "harmonic" | "melodic_asc" | "melodic_desc"
): ScheduledNote[] {
  if (presentation === "harmonic") {
    if (lowMidi === highMidi) {
      return [{ midi: lowMidi, time: 0, duration: 2.0, velocity: 0.78, track: "melody" }];
    }
    return [
      { midi: lowMidi, time: 0, duration: 2.0, velocity: 0.72, track: "melody" },
      { midi: highMidi, time: 0, duration: 2.0, velocity: 0.72, track: "melody" },
    ];
  }

  if (presentation === "melodic_asc") {
    return [
      { midi: lowMidi, time: 0, duration: 0.78, velocity: 0.76, track: "melody" },
      { midi: highMidi, time: 0.85, duration: 1.45, velocity: 0.8, track: "melody" },
    ];
  }

  return [
    { midi: highMidi, time: 0, duration: 0.78, velocity: 0.8, track: "melody" },
    { midi: lowMidi, time: 0.85, duration: 1.45, velocity: 0.76, track: "melody" },
  ];
}

type ConcreteIntervalPresentation = "harmonic" | "melodic_asc" | "melodic_desc";

function resolvePresentation(
  intervalMode: IntervalPresentationMode
): ConcreteIntervalPresentation {
  if (intervalMode === "harmonic") return "harmonic";
  if (intervalMode === "melodic_asc") return "melodic_asc";
  if (intervalMode === "melodic_desc") return "melodic_desc";
  if (intervalMode === "melodic") {
    return Math.random() < 0.5 ? "melodic_asc" : "melodic_desc";
  }
  const r = Math.random();
  if (r < 0.5) return "harmonic";
  return r < 0.75 ? "melodic_asc" : "melodic_desc";
}

function buildIntervalPrompt(
  key: MusicalKey,
  presentation: ConcreteIntervalPresentation
): string {
  const presentationTag =
    presentation === "harmonic"
      ? "【和声音程】"
      : presentation === "melodic_asc"
      ? "【上行旋律音程】"
      : "【下行旋律音程】";

  return `${presentationTag} 可先点击「播放定调参考」或「播放音阶」建立 ${key.tonic} ${modeZh(key.mode)} 调性感，再点击「播放题目」听辨音程大小。`;
}

function buildIntervalExplanation(
  key: MusicalKey,
  target: DiatonicIntervalSpec,
  pair: Pick<
    DiatonicIntervalPair,
    "lowName" | "highName" | "lowDegree" | "highDegree" | "tritoneSpelling"
  >,
  presentation: ConcreteIntervalPresentation
): string {
  const noteOrderText =
    presentation === "melodic_desc"
      ? `${pair.highName}（第 ${pair.highDegree} 级）→ ${pair.lowName}（第 ${pair.lowDegree} 级）`
      : `${pair.lowName}（第 ${pair.lowDegree} 级）${
          presentation === "harmonic" ? "与" : "→"
        } ${pair.highName}（第 ${pair.highDegree} 级）`;

  const tritoneDetail = pair.tritoneSpelling ? `，在调内为 ${pair.tritoneSpelling}` : "";

  return `正确答案为 ${target.label}（${target.semitones} 个半音${tritoneDetail}）。在 ${key.tonic} ${modeZh(key.mode)} 中，本题音高为 ${noteOrderText}。`;
}

function buildChoicePreviewNotes(
  lowMidi: number,
  highMidi: number,
  semitones: number,
  presentation: ConcreteIntervalPresentation
): ScheduledNote[] {
  if (presentation === "melodic_desc") {
    return buildIntervalNotes(highMidi - semitones, highMidi, "melodic_desc");
  }
  return buildIntervalNotes(lowMidi, lowMidi + semitones, presentation);
}

export function generateIntervalExercise(
  key: MusicalKey,
  difficulty: number,
  intervalMode: IntervalPresentationMode = "mixed"
): EarExercise {
  const available = DIATONIC_INTERVALS.filter((spec) => spec.minDiff <= difficulty);
  const target = pick(available);
  const presentation = resolvePresentation(intervalMode);

  const pairs = findDiatonicIntervalPairs(key, target.semitones);
  const rootPairs = difficulty <= 1 ? pairs.filter((p) => p.lowDegIdx === 0) : [];
  const pair = pick(rootPairs.length > 0 ? rootPairs : pairs);

  const notes = buildIntervalNotes(pair.lowMidi, pair.highMidi, presentation);
  const cadence = buildKeyEstablishmentCadence(key, 0.88);
  const droneMidi = getTonicMidi(key.tonic, 2);

  const choices: EarChoice[] = available.map((spec) => ({
    id: spec.id,
    label: spec.label,
    sublabel: spec.sublabel,
    isCorrect: spec.id === target.id,
    previewNotes: buildChoicePreviewNotes(
      pair.lowMidi,
      pair.highMidi,
      spec.semitones,
      presentation
    ),
    previewLabel: "试听",
  }));

  const comparisonClips: EarComparisonClip[] =
    target.semitones === 0
      ? [
          {
            label: "和声播放（同音）",
            notes: buildIntervalNotes(pair.lowMidi, pair.highMidi, "harmonic"),
          },
          {
            label: "旋律播放（同音重复）",
            notes: buildIntervalNotes(pair.lowMidi, pair.highMidi, "melodic_asc"),
          },
        ]
      : [
          {
            label: "和声播放",
            notes: buildIntervalNotes(pair.lowMidi, pair.highMidi, "harmonic"),
          },
          {
            label: "上行旋律播放",
            notes: buildIntervalNotes(pair.lowMidi, pair.highMidi, "melodic_asc"),
          },
          {
            label: "下行旋律播放",
            notes: buildIntervalNotes(pair.lowMidi, pair.highMidi, "melodic_desc"),
          },
        ];

  return {
    id: nextIntervalId(),
    kind: "interval",
    category: "tonality",
    title: "调内音程听辨（和声 / 旋律）",
    prompt: buildIntervalPrompt(key, presentation),
    key,
    difficulty,
    inputMode: "choice",
    notes,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    droneNotes: [droneMidi],
    choices,
    answerChoiceId: target.id,
    comparisonClips,
    explanation: buildIntervalExplanation(key, target, pair, presentation),
    metadata: {
      presentation,
      semitones: target.semitones,
      intervalId: target.id,
      lowMidi: pair.lowMidi,
      highMidi: pair.highMidi,
      lowDegree: pair.lowDegree,
      highDegree: pair.highDegree,
      lowName: pair.lowName,
      highName: pair.highName,
      tritoneSpelling: pair.tritoneSpelling,
    },
  };
}

export function updateIntervalExercisePresentation(
  exercise: EarExercise,
  intervalMode: IntervalPresentationMode
): EarExercise {
  if (exercise.kind !== "interval" || !exercise.metadata) {
    return exercise;
  }

  const meta = exercise.metadata;
  const lowMidi = meta.lowMidi;
  const highMidi = meta.highMidi;
  const intervalId = meta.intervalId;
  if (
    typeof lowMidi !== "number" ||
    typeof highMidi !== "number" ||
    typeof intervalId !== "string"
  ) {
    return exercise;
  }

  const target = DIATONIC_INTERVALS.find((spec) => spec.id === intervalId);
  if (!target) {
    return exercise;
  }

  const presentation = resolvePresentation(intervalMode);
  const lowDegree = typeof meta.lowDegree === "string" ? meta.lowDegree : "1";
  const highDegree = typeof meta.highDegree === "string" ? meta.highDegree : "1";
  const lowName =
    typeof meta.lowName === "string"
      ? meta.lowName
      : Tonal.Note.fromMidi(lowMidi) ?? String(lowMidi);
  const highName =
    typeof meta.highName === "string"
      ? meta.highName
      : Tonal.Note.fromMidi(highMidi) ?? String(highMidi);
  const tritoneSpelling =
    typeof meta.tritoneSpelling === "string" ? meta.tritoneSpelling : undefined;

  const choices = exercise.choices?.map((choice) => {
    const spec = DIATONIC_INTERVALS.find((s) => s.id === choice.id);
    if (!spec) return choice;
    return {
      ...choice,
      previewNotes: buildChoicePreviewNotes(
        lowMidi,
        highMidi,
        spec.semitones,
        presentation
      ),
    };
  });

  return {
    ...exercise,
    prompt: buildIntervalPrompt(exercise.key, presentation),
    notes: buildIntervalNotes(lowMidi, highMidi, presentation),
    choices,
    explanation: buildIntervalExplanation(
      exercise.key,
      target,
      { lowName, highName, lowDegree, highDegree, tritoneSpelling },
      presentation
    ),
    metadata: {
      ...meta,
      presentation,
    },
  };
}
