import { MusicalKey } from "../harmony/types";
import { ScheduledNote } from "../playback/synthEngine";
import { EarChoice, EarExercise } from "./types";
import { getTonicMidi } from "./tonalityExercises";

let modalCounter = 0;
function nextModalId(): string {
  modalCounter++;
  return `ear_mode_${Date.now()}_${modalCounter}`;
}

interface ModeSpec {
  id: string;
  label: string;
  minDiff: number;
  formula: string;
  characteristic: string;
  scale: [number, number, number, number, number, number, number];
  vamp: { degreeIdx: number; intervals: number[] }[];
  melodyContour: [number, number][];
}

const MODE_SPECS: ModeSpec[] = [
  {
    id: "ionian",
    label: "Ionian 自然大调",
    minDiff: 1,
    formula: "1 2 3 4 5 6 7",
    characteristic: "自然大三度与大七度 —— 明亮、稳定的标准大调色彩",
    scale: [0, 2, 4, 5, 7, 9, 11],
    vamp: [
      { degreeIdx: 0, intervals: [0, 4, 7] },
      { degreeIdx: 3, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [3, 0],
      [4, 0],
      [6, 0],
      [0, 1],
    ],
  },
  {
    id: "aeolian",
    label: "Aeolian 自然小调",
    minDiff: 1,
    formula: "1 2 b3 4 5 b6 b7",
    characteristic: "特征为 b3、b6、b7 —— 经典忧郁的自然小调色彩",
    scale: [0, 2, 3, 5, 7, 8, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 5, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [5, 0],
      [6, 0],
      [4, 0],
    ],
  },
  {
    id: "dorian",
    label: "Dorian 多利亚调式",
    minDiff: 2,
    formula: "1 2 b3 4 5 ♮6 b7",
    characteristic: "小调底色中的明亮 ♮6 音（i → IV）—— 爵士、放克与灵魂乐常用",
    scale: [0, 2, 3, 5, 7, 9, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 3, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [5, 0],
      [6, 0],
      [4, 0],
    ],
  },
  {
    id: "mixolydian",
    label: "Mixolydian 混合利底亚调式",
    minDiff: 2,
    formula: "1 2 3 4 5 6 b7",
    characteristic: "大调底色中的 b7 音（I → bVII）—— 布鲁斯、摇滚与民谣感",
    scale: [0, 2, 4, 5, 7, 9, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 4, 7] },
      { degreeIdx: 6, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [6, 0],
      [5, 0],
      [4, 0],
    ],
  },
  {
    id: "lydian",
    label: "Lydian 利底亚调式",
    minDiff: 3,
    formula: "1 2 3 #4 5 6 7",
    characteristic: "大调底色中的 #4 音（I → II）—— 梦幻、漂浮、电影配乐感",
    scale: [0, 2, 4, 6, 7, 9, 11],
    vamp: [
      { degreeIdx: 0, intervals: [0, 4, 7] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [3, 0],
      [4, 0],
      [6, 0],
      [4, 0],
    ],
  },
  {
    id: "phrygian",
    label: "Phrygian 弗里吉亚调式",
    minDiff: 3,
    formula: "1 b2 b3 4 5 b6 b7",
    characteristic: "主音上方半音 b2（i → bII）—— 弗拉明戈、西班牙与暗黑张力",
    scale: [0, 1, 3, 5, 7, 8, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [3, 0],
      [1, 0],
      [0, 0],
      [4, 0],
    ],
  },
  {
    id: "locrian",
    label: "Locrian 洛克里亚调式",
    minDiff: 4,
    formula: "1 b2 b3 4 b5 b6 b7",
    characteristic: "b2 与减五度 b5 构成极其不稳定的半减七色彩",
    scale: [0, 1, 3, 5, 6, 8, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 6] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [1, 0],
      [0, 0],
      [2, 0],
    ],
  },
  {
    id: "harmonic_minor",
    label: "Harmonic Minor 和声小调",
    minDiff: 4,
    formula: "1 2 b3 4 5 b6 ♮7",
    characteristic: "b6 到 ♮7 之间的增二度色彩 —— 古典、戏剧化小调",
    scale: [0, 2, 3, 5, 7, 8, 11],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 4, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [5, 0],
      [6, 0],
      [0, 1],
    ],
  },
];

function buildModalPhrase(spec: ModeSpec, tonic: string): ScheduledNote[] {
  const chordBase = getTonicMidi(tonic, 3);
  const melBase = getTonicMidi(tonic, 4);
  const notes: ScheduledNote[] = [];

  // Relaxed 2-chord modal vamp: 2.0s per chord
  spec.vamp.forEach((chord, cIdx) => {
    const t = cIdx * 2.0;
    const rootMidi = chordBase + spec.scale[chord.degreeIdx]!;
    for (const interval of chord.intervals) {
      notes.push({
        midi: rootMidi + interval,
        time: t,
        duration: 1.9,
        velocity: 0.52,
        track: "chords",
      });
    }
  });

  // Melody contour spaced comfortably at 0.62s
  spec.melodyContour.forEach(([degIdx, octOffset], mIdx) => {
    const midi = melBase + spec.scale[degIdx]! + octOffset * 12;
    const t = 0.15 + mIdx * 0.62;
    const isLast = mIdx === spec.melodyContour.length - 1;
    notes.push({
      midi,
      time: t,
      duration: isLast ? 1.3 : 0.56,
      velocity: 0.85,
      track: "melody",
    });
  });

  return notes;
}

function buildContourInMode(
  contour: [number, number][],
  targetSpec: ModeSpec,
  tonic: string
): ScheduledNote[] {
  const melBase = getTonicMidi(tonic, 4);
  return contour.map(([degIdx, octOffset], mIdx) => ({
    midi: melBase + targetSpec.scale[degIdx]! + octOffset * 12,
    time: mIdx * 0.62,
    duration: mIdx === contour.length - 1 ? 1.3 : 0.56,
    velocity: 0.85,
    track: "melody",
  }));
}

export function generateModalEarExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const pool = MODE_SPECS.filter((m) => m.minDiff <= difficulty);
  const target = pool[Math.floor(Math.random() * pool.length)]!;

  const notes = buildModalPhrase(target, key.tonic);
  const droneMidi = getTonicMidi(key.tonic, 2);

  const ionian = MODE_SPECS.find((m) => m.id === "ionian")!;
  const aeolian = MODE_SPECS.find((m) => m.id === "aeolian")!;

  const choices: EarChoice[] = pool.map((m) => ({
    id: m.id,
    label: m.label,
    sublabel: m.formula,
    isCorrect: m.id === target.id,
    previewNotes: buildModalPhrase(m, key.tonic),
    previewLabel: `试听 ${m.label.split(" ")[0]}`,
  }));

  return {
    id: nextModalId(),
    kind: "modal_ear",
    category: "modes",
    title: "同主音调式听辨（含持续主音）",
    prompt: `在 ${key.tonic} 持续主音 (Drone) 的铺垫下听辨该调式乐句，判断它属于哪种调式。`,
    key,
    difficulty,
    inputMode: "choice",
    notes,
    droneNotes: [droneMidi],
    choices,
    answerChoiceId: target.id,
    comparisonClips: [
      {
        label: "对比试听：平行自然大调 (Ionian)",
        notes: buildContourInMode(target.melodyContour, ionian, key.tonic),
        droneNotes: [droneMidi],
      },
      {
        label: "对比试听：平行自然小调 (Aeolian)",
        notes: buildContourInMode(target.melodyContour, aeolian, key.tonic),
        droneNotes: [droneMidi],
      },
    ],
    explanation: `${target.label}（音阶结构 ${target.formula}）：${target.characteristic}。`,
  };
}
