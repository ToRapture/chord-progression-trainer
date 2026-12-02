import { EarExercise, EarExerciseCategory, EarExerciseKind, EarExerciseOptions } from "./types";
import {
  generateScaleDegreeExercise,
  generateTonicCadenceExercise,
  generateModulationExercise,
} from "./tonalityExercises";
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
export { gradeDegreeSequence } from "./melodyExercises";
export type { SequenceGradeResult } from "./melodyExercises";

export interface EarCatalogEntry {
  kind: EarExerciseKind;
  category: EarExerciseCategory;
  name: string;
  shortDesc: string;
}

export const EAR_CATEGORY_LABELS: Record<EarExerciseCategory, string> = {
  tonality: "A. Tonality & Solfege",
  modes: "B. Modal Ear (Drone)",
  melody: "C. Melody & Transcription",
  harmony: "D. Harmony & Bass",
};

export const EAR_TRAINING_CATALOG: EarCatalogEntry[] = [
  {
    kind: "scale_degree",
    category: "tonality",
    name: "1. Scale Degree in Context",
    shortDesc: "Hear Do-Re-Mi pull over a cadence (diatonic & chromatic)",
  },
  {
    kind: "tonic_cadence",
    category: "tonality",
    name: "2. Find Tonic & Cadences",
    shortDesc: "Locate Do on keyboard or identify PAC / HC / DC / PC",
  },
  {
    kind: "modulation",
    category: "tonality",
    name: "3. Modulation Detector",
    shortDesc: "Detect key changes (+1st, +2st, Dominant, Relative, Parallel)",
  },
  {
    kind: "modal_ear",
    category: "modes",
    name: "4. 7 Parallel Modes + Drone",
    shortDesc: "Ionian to Locrian & Harmonic Minor over sustained tonic drone",
  },
  {
    kind: "melodic_dictation",
    category: "melody",
    name: "5. Melodic Dictation",
    shortDesc: "Transcribe 4–8 note phrases in movable-Do with speed control",
  },
  {
    kind: "melody_over_chords",
    category: "melody",
    name: "6. Melody over Harmony",
    shortDesc: "Transcribe melody over chords with Stem Mixer (Melody/Chords/Bass)",
  },
  {
    kind: "bass_line",
    category: "harmony",
    name: "7. Bass Line & Inversions",
    shortDesc: "Hear root motion & slash-chord inversions (1-7-6-4, 1-3-4-5)",
  },
  {
    kind: "reharmonization",
    category: "harmony",
    name: "8. Reharmonization Compare",
    shortDesc: "Same fixed melody note recolored by different chords underneath",
  },
  {
    kind: "chord_quality",
    category: "harmony",
    name: "9. Chord Quality & Color",
    shortDesc: "Triads, sus, 7ths, dim7, m7b5, add9, maj9 (Block / Arpeggio)",
  },
];

export function generateEarExercise(
  kind: EarExerciseKind,
  options: EarExerciseOptions
): EarExercise {
  switch (kind) {
    case "scale_degree":
      return generateScaleDegreeExercise(options.key, options.difficulty);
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
