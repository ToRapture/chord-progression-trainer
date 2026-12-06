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

function modeZh(mode: "major" | "minor"): string {
  return mode === "major" ? "大调" : "小调";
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

  const stepSec = 1.85;
  const notes: ScheduledNote[] = [];

  voiced.forEach((vc, idx) => {
    const t = idx * stepSec;
    const bassDeg = chosen.bassDegrees[idx]!;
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

  const cadence = buildKeyEstablishmentCadence(key, 0.82);
  const availableDegrees =
    key.mode === "major"
      ? ["1", "2", "3", "4", "5", "6", "7"]
      : ["1", "2", "3", "4", "5", "6", "7", "#7"];

  return {
    id: nextHarmId("ear_bass"),
    kind: "bass_line",
    category: "harmony",
    title: "低音线与转位和弦听写",
    prompt: `听 ${key.tonic} ${modeZh(key.mode)} 的和弦进行，写出底层 ${chosen.bassDegrees.length} 个低音 (Bass) 的首调音级（高难度含转位斜杠低音）。`,
    key,
    difficulty,
    inputMode: "solfege_sequence",
    notes,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    answerDegrees: chosen.bassDegrees,
    availableDegrees,
    supportsStems: true,
    explanation: `实际和声进行：${chosen.label}（${symbols.join(" → ")}）。低音线首调音级为：${chosen.bassDegrees.join(" → ")}。`,
  };
}

export function generateReharmonizationExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const melDegree = difficulty >= 3 && Math.random() < 0.5 ? "5" : "3";
  const melMidi = degreeToMidi(melDegree, key, 5);
  const melChroma = melMidi % 12;

  const candidateRomans =
    key.mode === "major"
      ? ["I", "vi", "iii", "IVmaj7", "ii", "V", "VI7", "bVI"]
      : ["i", "III", "VI", "iv", "v", "V", "iiø7"];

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

  const buildReharmClip = (entry: {
    roman: string;
    symbol: string;
    notes: number[];
  }): ScheduledNote[] => {
    const out: ScheduledNote[] = entry.notes.map((m, idx) => ({
      midi: m,
      time: 0,
      duration: 2.1,
      velocity: idx === 0 ? 0.72 : 0.56,
      track: "chords",
    }));
    out.push({
      midi: melMidi,
      time: 0,
      duration: 2.2,
      velocity: 0.9,
      track: "melody",
    });
    return out;
  };

  const cadence = buildKeyEstablishmentCadence(key, 0.85);
  const targetClip = buildReharmClip(target);

  const choices: EarChoice[] = shuffle(
    pool.map((entry, i) => ({
      id: entry.roman === target.roman ? "correct" : `dist_${i}`,
      label: `${entry.roman} (${entry.symbol})`,
      sublabel: "下方配该和弦时的色彩对比",
      isCorrect: entry.roman === target.roman,
      previewNotes: buildReharmClip(entry),
      previewLabel: `试听 ${entry.roman}`,
    }))
  );

  const melNoteName = Tonal.Note.fromMidi(melMidi) ?? `第 ${melDegree} 级`;

  return {
    id: nextHarmId("ear_reharm"),
    kind: "reharmonization",
    category: "harmony",
    title: "同旋律不同配和声对比",
    prompt: `顶层旋律音固定为 ${melNoteName}（${key.tonic} ${modeZh(key.mode)} 的第 ${melDegree} 级），请听出下方配的是哪个和弦。`,
    key,
    difficulty,
    inputMode: "choice",
    notes: targetClip,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    choices,
    answerChoiceId: "correct",
    explanation: `固定旋律音 ${melNoteName}（第 ${melDegree} 级）下方配的和弦是 ${target.roman}（${target.symbol}）。提交后可点击下方每个选项，对比同一旋律音配不同和弦时的情绪变化！`,
  };
}

interface ChordQualitySpec {
  id: string;
  label: string;
  sublabel: string;
  symbolSuffix: string;
  intervals: number[];
  minDiff: number;
}

const CHORD_QUALITIES: ChordQualitySpec[] = [
  { id: "maj", label: "大三和弦 (Major)", sublabel: "1 - 3 - 5", symbolSuffix: "", intervals: [0, 4, 7], minDiff: 1 },
  { id: "min", label: "小三和弦 (Minor)", sublabel: "1 - b3 - 5", symbolSuffix: "m", intervals: [0, 3, 7], minDiff: 1 },
  { id: "dim", label: "减三和弦 (Dim)", sublabel: "1 - b3 - b5", symbolSuffix: "dim", intervals: [0, 3, 6], minDiff: 2 },
  { id: "aug", label: "增三和弦 (Aug)", sublabel: "1 - 3 - #5", symbolSuffix: "aug", intervals: [0, 4, 8], minDiff: 2 },
  { id: "sus2", label: "挂二和弦 (sus2)", sublabel: "1 - 2 - 5", symbolSuffix: "sus2", intervals: [0, 2, 7], minDiff: 2 },
  { id: "sus4", label: "挂四和弦 (sus4)", sublabel: "1 - 4 - 5", symbolSuffix: "sus4", intervals: [0, 5, 7], minDiff: 2 },
  { id: "maj7", label: "大七和弦 (maj7)", sublabel: "1 - 3 - 5 - 7", symbolSuffix: "maj7", intervals: [0, 4, 7, 11], minDiff: 3 },
  { id: "min7", label: "小七和弦 (m7)", sublabel: "1 - b3 - 5 - b7", symbolSuffix: "m7", intervals: [0, 3, 7, 10], minDiff: 3 },
  { id: "dom7", label: "属七和弦 (7)", sublabel: "1 - 3 - 5 - b7", symbolSuffix: "7", intervals: [0, 4, 7, 10], minDiff: 3 },
  { id: "m7b5", label: "半减七和弦 (m7b5)", sublabel: "1 - b3 - b5 - b7", symbolSuffix: "m7b5", intervals: [0, 3, 6, 10], minDiff: 4 },
  { id: "dim7", label: "减七和弦 (dim7)", sublabel: "1 - b3 - b5 - bb7", symbolSuffix: "dim7", intervals: [0, 3, 6, 9], minDiff: 4 },
  { id: "add9", label: "加九和弦 (add9)", sublabel: "1 - 3 - 5 - 9", symbolSuffix: "add9", intervals: [0, 4, 7, 14], minDiff: 4 },
  { id: "mMaj7", label: "小大七和弦 (mMaj7)", sublabel: "1 - b3 - 5 - 7", symbolSuffix: "mMaj7", intervals: [0, 3, 7, 11], minDiff: 5 },
  { id: "7sus4", label: "属七挂四 (7sus4)", sublabel: "1 - 4 - 5 - b7", symbolSuffix: "7sus4", intervals: [0, 5, 7, 10], minDiff: 5 },
  { id: "maj9", label: "大九和弦 (maj9)", sublabel: "1 - 3 - 5 - 7 - 9", symbolSuffix: "maj9", intervals: [0, 4, 7, 11, 14], minDiff: 5 },
];

interface InKeyChordPlacement {
  degree: string;
  roman: string;
  isDiatonic: boolean;
  contextNote?: string;
}

const MAJOR_KEY_CHORD_PLACEMENTS: Record<string, InKeyChordPlacement[]> = {
  maj: [
    { degree: "1", roman: "I", isDiatonic: true },
    { degree: "4", roman: "IV", isDiatonic: true },
    { degree: "5", roman: "V", isDiatonic: true },
  ],
  min: [
    { degree: "2", roman: "ii", isDiatonic: true },
    { degree: "3", roman: "iii", isDiatonic: true },
    { degree: "6", roman: "vi", isDiatonic: true },
  ],
  dim: [{ degree: "7", roman: "vii°", isDiatonic: true }],
  aug: [
    { degree: "1", roman: "I+", isDiatonic: false, contextNote: "主和弦升五音 (#5) 过渡色彩" },
    { degree: "5", roman: "V+", isDiatonic: false, contextNote: "属和弦升五音 (#5) 增张力色彩" },
  ],
  sus2: [
    { degree: "1", roman: "Isus2", isDiatonic: true },
    { degree: "2", roman: "iisus2", isDiatonic: true },
    { degree: "4", roman: "IVsus2", isDiatonic: true },
    { degree: "5", roman: "Vsus2", isDiatonic: true },
    { degree: "6", roman: "visus2", isDiatonic: true },
  ],
  sus4: [
    { degree: "1", roman: "Isus4", isDiatonic: true },
    { degree: "2", roman: "iisus4", isDiatonic: true },
    { degree: "3", roman: "iiisus4", isDiatonic: true },
    { degree: "5", roman: "Vsus4", isDiatonic: true },
    { degree: "6", roman: "visus4", isDiatonic: true },
  ],
  maj7: [
    { degree: "1", roman: "Imaj7", isDiatonic: true },
    { degree: "4", roman: "IVmaj7", isDiatonic: true },
  ],
  min7: [
    { degree: "2", roman: "ii7", isDiatonic: true },
    { degree: "3", roman: "iii7", isDiatonic: true },
    { degree: "6", roman: "vi7", isDiatonic: true },
  ],
  dom7: [{ degree: "5", roman: "V7", isDiatonic: true }],
  m7b5: [{ degree: "7", roman: "viiø7", isDiatonic: true }],
  dim7: [
    {
      degree: "7",
      roman: "vii°7",
      isDiatonic: false,
      contextNote: "借自同主音和声小调的导减七和弦（含 b6 色彩音）",
    },
  ],
  add9: [
    { degree: "1", roman: "Iadd9", isDiatonic: true },
    { degree: "4", roman: "IVadd9", isDiatonic: true },
    { degree: "5", roman: "Vadd9", isDiatonic: true },
  ],
  mMaj7: [
    {
      degree: "4",
      roman: "iv(maj7)",
      isDiatonic: false,
      contextNote: "借自同主音小调的小下属大七色彩（含 b6 色彩音）",
    },
    {
      degree: "1",
      roman: "i(maj7)",
      isDiatonic: false,
      contextNote: "同主音小主大七色彩（含 b3 色彩音）",
    },
  ],
  "7sus4": [{ degree: "5", roman: "V7sus4", isDiatonic: true }],
  maj9: [
    { degree: "1", roman: "Imaj9", isDiatonic: true },
    { degree: "4", roman: "IVmaj9", isDiatonic: true },
  ],
};

const MINOR_KEY_CHORD_PLACEMENTS: Record<string, InKeyChordPlacement[]> = {
  min: [
    { degree: "1", roman: "i", isDiatonic: true },
    { degree: "4", roman: "iv", isDiatonic: true },
    { degree: "5", roman: "v", isDiatonic: true },
  ],
  maj: [
    { degree: "3", roman: "III", isDiatonic: true },
    { degree: "6", roman: "VI", isDiatonic: true },
    { degree: "7", roman: "VII", isDiatonic: true },
    {
      degree: "5",
      roman: "V",
      isDiatonic: false,
      contextNote: "和声小调属大三和弦（含升高导音 #7）",
    },
  ],
  dim: [{ degree: "2", roman: "ii°", isDiatonic: true }],
  aug: [
    {
      degree: "3",
      roman: "III+",
      isDiatonic: false,
      contextNote: "和声小调三级增三和弦（含升高导音 #7）",
    },
    {
      degree: "5",
      roman: "V+",
      isDiatonic: false,
      contextNote: "和声小调属和弦增五音色彩",
    },
  ],
  sus2: [
    { degree: "1", roman: "isus2", isDiatonic: true },
    { degree: "3", roman: "IIIsus2", isDiatonic: true },
    { degree: "4", roman: "ivsus2", isDiatonic: true },
    { degree: "6", roman: "VIsus2", isDiatonic: true },
    { degree: "7", roman: "VIIsus2", isDiatonic: true },
  ],
  sus4: [
    { degree: "1", roman: "isus4", isDiatonic: true },
    { degree: "3", roman: "IIIsus4", isDiatonic: true },
    { degree: "4", roman: "ivsus4", isDiatonic: true },
    { degree: "5", roman: "vsus4", isDiatonic: true },
    { degree: "7", roman: "VIIsus4", isDiatonic: true },
  ],
  maj7: [
    { degree: "3", roman: "IIImaj7", isDiatonic: true },
    { degree: "6", roman: "VImaj7", isDiatonic: true },
  ],
  min7: [
    { degree: "1", roman: "i7", isDiatonic: true },
    { degree: "4", roman: "iv7", isDiatonic: true },
    { degree: "5", roman: "v7", isDiatonic: true },
  ],
  dom7: [
    { degree: "7", roman: "VII7", isDiatonic: true },
    {
      degree: "5",
      roman: "V7",
      isDiatonic: false,
      contextNote: "和声小调属七和弦（含升高导音 #7）",
    },
  ],
  m7b5: [{ degree: "2", roman: "iiø7", isDiatonic: true }],
  dim7: [
    {
      degree: "#7",
      roman: "vii°7",
      isDiatonic: false,
      contextNote: "和声小调导减七和弦（含升高导音 #7）",
    },
  ],
  add9: [
    { degree: "3", roman: "IIIadd9", isDiatonic: true },
    { degree: "6", roman: "VIadd9", isDiatonic: true },
    { degree: "7", roman: "VIIadd9", isDiatonic: true },
  ],
  mMaj7: [
    {
      degree: "1",
      roman: "i(maj7)",
      isDiatonic: false,
      contextNote: "和声/旋律小调小主大七和弦（含升高导音 #7）",
    },
  ],
  "7sus4": [
    { degree: "7", roman: "VII7sus4", isDiatonic: true },
    { degree: "5", roman: "V7sus4", isDiatonic: true },
  ],
  maj9: [
    { degree: "3", roman: "IIImaj9", isDiatonic: true },
    { degree: "6", roman: "VImaj9", isDiatonic: true },
  ],
};

function fitChordRootMidi(chroma: number): number {
  let midi = 48 + (((chroma % 12) + 12) % 12);
  if (midi < 53) midi += 12;
  return midi;
}

function getDegreeNoteName(key: MusicalKey, degree: string): string {
  let note: string;
  if (key.mode === "major") {
    const scale = Tonal.Key.majorKey(key.tonic).scale as readonly string[];
    const idx = Math.max(0, Math.min(6, Number(degree) - 1));
    note = scale[idx] ?? key.tonic;
  } else if (degree === "#7") {
    const harmScale = Tonal.Key.minorKey(key.tonic).harmonic.scale as readonly string[];
    note = harmScale[6] ?? key.tonic;
  } else {
    const natScale = Tonal.Key.minorKey(key.tonic).natural.scale as readonly string[];
    const idx = Math.max(0, Math.min(6, Number(degree) - 1));
    note = natScale[idx] ?? key.tonic;
  }

  const parsed = Tonal.Note.get(note);
  if (parsed && Math.abs(parsed.alt ?? 0) > 1) {
    return Tonal.Note.simplify(note) || note;
  }
  return note;
}

function buildTonicTriadNotes(key: MusicalKey, time: number, duration: number, velocity = 0.62): ScheduledNote[] {
  const tonicChroma = Tonal.Note.chroma(key.tonic) ?? 0;
  const tonicRootMidi = fitChordRootMidi(tonicChroma);
  const intervals = key.mode === "major" ? [0, 4, 7] : [0, 3, 7];
  return intervals.map((iv) => ({
    midi: tonicRootMidi + iv,
    time,
    duration,
    velocity,
    track: "chords",
  }));
}

export function prependTonicChordAnchor(
  key: MusicalKey,
  targetNotes: ScheduledNote[]
): ScheduledNote[] {
  const anchor = buildTonicTriadNotes(key, 0, 1.0, 0.62);
  const shiftedTarget = targetNotes.map((n) => ({
    ...n,
    time: n.time + 1.2,
  }));
  return [...anchor, ...shiftedTarget];
}

function buildTonalContextFrame(
  key: MusicalKey,
  targetNotes: ScheduledNote[]
): ScheduledNote[] {
  const openingTonic = buildTonicTriadNotes(key, 0, 1.0, 0.62);
  const shiftedTarget = targetNotes.map((n) => ({
    ...n,
    time: n.time + 1.2,
  }));
  const closingTonic = buildTonicTriadNotes(key, 3.4, 1.4, 0.62);
  return [...openingTonic, ...shiftedTarget, ...closingTonic];
}

export function generateChordQualityExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const pool = CHORD_QUALITIES.filter((q) => q.minDiff <= difficulty);
  const target = pick(pool);

  const placementMap =
    key.mode === "major" ? MAJOR_KEY_CHORD_PLACEMENTS : MINOR_KEY_CHORD_PLACEMENTS;
  const placement = pick(placementMap[target.id] ?? [{ degree: "1", roman: "I", isDiatonic: true }]);

  const rootChroma = degreeToMidi(placement.degree, key, 4) % 12;
  const rootMidi = fitChordRootMidi(rootChroma);
  const rootName = getDegreeNoteName(key, placement.degree);
  const chordSymbol = `${rootName}${target.symbolSuffix}`;

  const toBlock = (spec: ChordQualitySpec): ScheduledNote[] =>
    spec.intervals.map((iv) => ({
      midi: rootMidi + iv,
      time: 0,
      duration: 2.0,
      velocity: 0.72,
      track: "chords",
    }));

  const toArp = (spec: ChordQualitySpec): ScheduledNote[] =>
    spec.intervals.map((iv, idx) => ({
      midi: rootMidi + iv,
      time: idx * 0.3,
      duration: 2.2 - idx * 0.16,
      velocity: idx === 0 ? 0.78 : 0.68,
      track: "chords",
    }));

  const blockNotes = toBlock(target);
  const arpeggioNotes = toArp(target);

  const distractorPool = shuffle(pool.filter((q) => q.id !== target.id)).slice(0, 5);
  const choiceSpecs = shuffle([target, ...distractorPool]);

  const choices: EarChoice[] = choiceSpecs.map((q) => ({
    id: q.id,
    label: q.label,
    sublabel: q.sublabel,
    isCorrect: q.id === target.id,
    previewNotes: toBlock(q),
    previewBlockNotes: toBlock(q),
    previewArpeggioNotes: toArp(q),
    previewLabel: `试听 ${rootName}${q.symbolSuffix}`,
  }));

  const cadence = buildKeyEstablishmentCadence(key, 0.85);
  const droneMidi = getTonicMidi(key.tonic, 2);
  const tonicRoman = key.mode === "major" ? "I" : "i";
  const contextLabel = placement.isDiatonic
    ? `${key.tonic} ${modeZh(key.mode)} 调内第 ${placement.degree} 级和弦`
    : `${key.tonic} ${modeZh(key.mode)} 调式色彩/借用和弦（${placement.contextNote}）`;

  return {
    id: nextHarmId("ear_qual"),
    kind: "chord_quality",
    category: "harmony",
    title: "和弦性质与色彩音盲听（调内语境）",
    prompt: `在 ${key.tonic} ${modeZh(key.mode)} 调性语境中听辨该和弦的性质或延伸色彩音（题目均为调内和弦或基于本调的离调/借用色彩和弦；可先听定调参考或开启主和弦前置锚定）。`,
    key,
    difficulty,
    inputMode: "choice",
    notes: blockNotes,
    blockNotes,
    arpeggioNotes,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    droneNotes: [droneMidi],
    choices,
    answerChoiceId: target.id,
    supportsArpeggio: true,
    comparisonClips: [
      {
        label: `调内语境完整听辨（${tonicRoman} → ${placement.roman} → ${tonicRoman}）`,
        notes: buildTonalContextFrame(key, blockNotes),
      },
    ],
    explanation: `在 ${key.tonic} ${modeZh(key.mode)} 中，本题为 ${placement.roman} 级和弦（${chordSymbol}，根音为第 ${placement.degree} 级 ${rootName}，属于${contextLabel}），性质为：${target.label}（音程结构 ${target.sublabel}）。可切换「柱式和弦 / 分解琶音」或点击下方「调内语境完整听辨」仔细对比。`,
    metadata: {
      qualityId: target.id,
      roman: placement.roman,
      degree: placement.degree,
      rootName,
      rootMidi,
      chordSymbol,
      isDiatonic: placement.isDiatonic,
      contextNote: placement.contextNote,
    },
  };
}
