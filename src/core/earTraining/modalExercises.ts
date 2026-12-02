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
  // Scale semitones from tonic [1, 2, 3, 4, 5, 6, 7]
  scale: [number, number, number, number, number, number, number];
  // 2-chord signature vamp defined as [degreeIndex(0-6), chordIntervalsFromDegree]
  vamp: { degreeIdx: number; intervals: number[] }[];
  // 6-note melodic contour (scale degree indices 0-6, with octave offset)
  melodyContour: [number, number][];
}

const MODE_SPECS: ModeSpec[] = [
  {
    id: "ionian",
    label: "Ionian (Major)",
    minDiff: 1,
    formula: "1 2 3 4 5 6 7",
    characteristic: "Natural 3, 6, 7 — bright, stable major center",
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
    label: "Aeolian (Natural Minor)",
    minDiff: 1,
    formula: "1 2 b3 4 5 b6 b7",
    characteristic: "b3, b6, b7 — classic melancholic natural minor",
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
    label: "Dorian",
    minDiff: 2,
    formula: "1 2 b3 4 5 ♮6 b7",
    characteristic: "♮6 over a minor tonic (i → IV) — soulful, jazzy minor",
    scale: [0, 2, 3, 5, 7, 9, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 3, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [5, 0], // characteristic natural 6!
      [6, 0],
      [4, 0],
    ],
  },
  {
    id: "mixolydian",
    label: "Mixolydian",
    minDiff: 2,
    formula: "1 2 3 4 5 6 b7",
    characteristic: "b7 over a major tonic (I → bVII) — bluesy, rock major",
    scale: [0, 2, 4, 5, 7, 9, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 4, 7] },
      { degreeIdx: 6, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0],
      [6, 0], // characteristic b7!
      [5, 0],
      [4, 0],
    ],
  },
  {
    id: "lydian",
    label: "Lydian",
    minDiff: 3,
    formula: "1 2 3 #4 5 6 7",
    characteristic: "#4 over a major tonic (I → II) — dreamy, floating, film-score",
    scale: [0, 2, 4, 6, 7, 9, 11],
    vamp: [
      { degreeIdx: 0, intervals: [0, 4, 7] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [3, 0], // characteristic #4!
      [4, 0],
      [6, 0],
      [4, 0],
    ],
  },
  {
    id: "phrygian",
    label: "Phrygian",
    minDiff: 3,
    formula: "1 b2 b3 4 5 b6 b7",
    characteristic: "b2 half-step above tonic (i → bII) — Spanish / dark tension",
    scale: [0, 1, 3, 5, 7, 8, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 7] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [3, 0],
      [1, 0], // characteristic b2!
      [0, 0],
      [4, 0],
    ],
  },
  {
    id: "locrian",
    label: "Locrian",
    minDiff: 4,
    formula: "1 b2 b3 4 b5 b6 b7",
    characteristic: "b2 and b5 diminished tonic — unstable, tense",
    scale: [0, 1, 3, 5, 6, 8, 10],
    vamp: [
      { degreeIdx: 0, intervals: [0, 3, 6] },
      { degreeIdx: 1, intervals: [0, 4, 7] },
    ],
    melodyContour: [
      [0, 0],
      [2, 0],
      [4, 0], // characteristic b5!
      [1, 0], // characteristic b2!
      [0, 0],
      [2, 0],
    ],
  },
  {
    id: "harmonic_minor",
    label: "Harmonic Minor",
    minDiff: 4,
    formula: "1 2 b3 4 5 b6 ♮7",
    characteristic: "b6 to ♮7 augmented 2nd leap — classical / dramatic minor",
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
      [6, 0], // characteristic ♮7!
      [0, 1],
    ],
  },
];

function buildModalPhrase(spec: ModeSpec, tonic: string): ScheduledNote[] {
  const chordBase = getTonicMidi(tonic, 3);
  const melBase = getTonicMidi(tonic, 4);
  const notes: ScheduledNote[] = [];

  // Two-bar vamp (2 chords, 1.3s each)
  spec.vamp.forEach((chord, cIdx) => {
    const t = cIdx * 1.35;
    const rootMidi = chordBase + spec.scale[chord.degreeIdx]!;
    for (const interval of chord.intervals) {
      notes.push({
        midi: rootMidi + interval,
        time: t,
        duration: 1.25,
        velocity: 0.52,
        track: "chords",
      });
    }
  });

  // Melody contour played over the vamp
  spec.melodyContour.forEach(([degIdx, octOffset], mIdx) => {
    const midi = melBase + spec.scale[degIdx]! + octOffset * 12;
    const t = 0.1 + mIdx * 0.42;
    const isLast = mIdx === spec.melodyContour.length - 1;
    notes.push({
      midi,
      time: t,
      duration: isLast ? 0.95 : 0.38,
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
    time: mIdx * 0.42,
    duration: mIdx === contour.length - 1 ? 0.95 : 0.38,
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
    previewLabel: `Hear ${m.label.split(" ")[0]}`,
  }));

  return {
    id: nextModalId(),
    kind: "modal_ear",
    category: "modes",
    title: "Parallel Mode Recognition (with Drone)",
    prompt: `Listen to the modal phrase over the ${key.tonic} tonic drone and identify the mode.`,
    key,
    difficulty,
    inputMode: "choice",
    notes,
    droneNotes: [droneMidi],
    choices,
    answerChoiceId: target.id,
    comparisonClips: [
      {
        label: `Compare: Parallel Major (Ionian)`,
        notes: buildContourInMode(target.melodyContour, ionian, key.tonic),
        droneNotes: [droneMidi],
      },
      {
        label: `Compare: Parallel Minor (Aeolian)`,
        notes: buildContourInMode(target.melodyContour, aeolian, key.tonic),
        droneNotes: [droneMidi],
      },
    ],
    explanation: `${target.label} (${target.formula}): ${target.characteristic}.`,
  };
}
