import { MusicalKey } from "../harmony/types";
import { ScheduledNote } from "../playback/synthEngine";

export type EarExerciseCategory = "tonality" | "modes" | "melody" | "harmony";

export type EarExerciseKind =
  | "scale_degree"
  | "interval"
  | "tonic_cadence"
  | "modulation"
  | "modal_ear"
  | "melodic_dictation"
  | "melody_over_chords"
  | "bass_line"
  | "reharmonization"
  | "chord_quality";

export type IntervalPresentationMode =
  | "mixed"
  | "harmonic"
  | "melodic"
  | "melodic_asc"
  | "melodic_desc";

export type EarAnswerInputMode =
  | "choice"
  | "solfege_single"
  | "solfege_sequence"
  | "piano_key";

export interface EarChoice {
  id: string;
  label: string;
  sublabel?: string;
  isCorrect: boolean;
  previewNotes?: ScheduledNote[];
  previewBlockNotes?: ScheduledNote[];
  previewArpeggioNotes?: ScheduledNote[];
  previewLabel?: string;
}

export interface EarComparisonClip {
  label: string;
  notes: ScheduledNote[];
  droneNotes?: number[];
}

export interface EarExercise {
  id: string;
  kind: EarExerciseKind;
  category: EarExerciseCategory;
  title: string;
  prompt: string;
  key: MusicalKey;
  difficulty: number;
  inputMode: EarAnswerInputMode;
  notes: ScheduledNote[];
  referenceNotes?: ScheduledNote[];
  referenceLabel?: string;
  droneNotes?: number[];
  choices?: EarChoice[];
  answerChoiceId?: string;
  answerDegrees?: string[];
  answerPitchClass?: string;
  availableDegrees?: string[];
  comparisonClips?: EarComparisonClip[];
  explanation: string;
  supportsStems?: boolean;
  supportsArpeggio?: boolean;
  blockNotes?: ScheduledNote[];
  arpeggioNotes?: ScheduledNote[];
  metadata?: Record<string, unknown>;
}

export interface EarExerciseOptions {
  key: MusicalKey;
  difficulty: number;
  submode?: "mixed" | "find_tonic" | "cadence";
  intervalMode?: IntervalPresentationMode;
}
