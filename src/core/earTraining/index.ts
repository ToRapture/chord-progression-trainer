import { EarExercise, EarExerciseCategory, EarExerciseKind, EarExerciseOptions } from "./types";
import {
  generateScaleDegreeExercise,
  generateTonicCadenceExercise,
  generateModulationExercise,
} from "./tonalityExercises";
import { generateIntervalExercise } from "./intervalExercises";
import { generateModalEarExercise } from "./modalExercises";
import {
  generateMelodicDictationExercise,
  generateMelodyOverChordsExercise,
  gradeDegreeSequence,
} from "./melodyExercises";
import {
  generateBassLineExercise,
  generateReharmonizationExercise,
  generateChordQualityExercise,
} from "./harmonyExercises";

export * from "./types";
export {
  buildScaleReferenceNotes,
  buildTonicReferenceNotes,
  degreeToMidi,
} from "./tonalityExercises";
export {
  DIATONIC_INTERVALS,
  findDiatonicIntervalPairs,
  buildIntervalNotes,
  generateIntervalExercise,
  updateIntervalExercisePresentation,
} from "./intervalExercises";
export { gradeDegreeSequence } from "./melodyExercises";
export type { SequenceGradeResult } from "./melodyExercises";
export { prependTonicChordAnchor } from "./harmonyExercises";

export interface EarCatalogEntry {
  kind: EarExerciseKind;
  category: EarExerciseCategory;
  name: string;
  shortDesc: string;
}

export const EAR_CATEGORY_LABELS: Record<EarExerciseCategory, string> = {
  tonality: "A. 调性与首调",
  modes: "B. 调式听辨",
  melody: "C. 旋律与扒谱",
  harmony: "D. 扒和声进阶",
};

export const EAR_TRAINING_CATALOG: EarCatalogEntry[] = [
  {
    kind: "scale_degree",
    category: "tonality",
    name: "1. 调内音级听辨",
    shortDesc: "先定调再听出目标音的 Do-Re-Mi 首调位置（含变化音）",
  },
  {
    kind: "interval",
    category: "tonality",
    name: "2. 调内音程听辨",
    shortDesc: "听辨调内纯一度至纯八度音程，支持和声音程与上下行旋律音程",
  },
  {
    kind: "tonic_cadence",
    category: "tonality",
    name: "3. 找主音与终止式",
    shortDesc: "在钢琴键盘找出主音 Do，或辨别正格 / 半 / 阻碍 / 变格终止",
  },
  {
    kind: "modulation",
    category: "tonality",
    name: "4. 转调听辨",
    shortDesc: "听出是否转调及方向（升半音、升全音、属调、关系/平行大小调）",
  },
  {
    kind: "modal_ear",
    category: "modes",
    name: "5. 七种同主音调式 + Drone",
    shortDesc: "在持续主音上分辨 Ionian 至 Locrian 及和声小调色彩",
  },
  {
    kind: "melodic_dictation",
    category: "melody",
    name: "6. 首调旋律听写",
    shortDesc: "听写 4–8 音短旋律（支持五声音阶到完整自然音阶与变速）",
  },
  {
    kind: "melody_over_chords",
    category: "melody",
    name: "7. 和声背景下的旋律扒谱",
    shortDesc: "带伴奏和弦听主旋律，支持旋律 / 和弦 / 低音分轨开关",
  },
  {
    kind: "bass_line",
    category: "harmony",
    name: "8. 低音线与转位听写",
    shortDesc: "抓取根音走向与斜杠转位低音（如 1-7-6-4、1-3-4-5）",
  },
  {
    kind: "reharmonization",
    category: "harmony",
    name: "9. 同旋律不同配和声对比",
    shortDesc: "固定同一高音旋律，对比不同和弦与低音带来的情绪变化",
  },
  {
    kind: "chord_quality",
    category: "harmony",
    name: "10. 和弦性质与色彩音盲听",
    shortDesc: "在所选调性内辨别调内与借用色彩和弦（三和弦、sus、七和弦、dim7、m7b5、add9，支持柱式/琶音）",
  },
];

export function generateEarExercise(
  kind: EarExerciseKind,
  options: EarExerciseOptions
): EarExercise {
  switch (kind) {
    case "scale_degree":
      return generateScaleDegreeExercise(options.key, options.difficulty);
    case "interval":
      return generateIntervalExercise(options.key, options.difficulty, options.intervalMode);
    case "tonic_cadence":
      return generateTonicCadenceExercise(options.key, options.difficulty, options.submode);
    case "modulation":
      return generateModulationExercise(options.key, options.difficulty);
    case "modal_ear":
      return generateModalEarExercise(options.key, options.difficulty);
    case "melodic_dictation":
      return generateMelodicDictationExercise(options.key, options.difficulty);
    case "melody_over_chords":
      return generateMelodyOverChordsExercise(options.key, options.difficulty);
    case "bass_line":
      return generateBassLineExercise(options.key, options.difficulty);
    case "reharmonization":
      return generateReharmonizationExercise(options.key, options.difficulty);
    case "chord_quality":
      return generateChordQualityExercise(options.key, options.difficulty);
  }
}
