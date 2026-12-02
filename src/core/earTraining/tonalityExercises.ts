import * as Tonal from "tonal";
import { MusicalKey } from "../harmony/types";
import { SUPPORTED_KEYS } from "../harmony/keys";
import { romanToChordSymbol } from "../harmony/roman";
import { voiceProgression } from "../voicing/chooseBestVoicing";
import { getPreset } from "../voicing/presets";
import { ScheduledNote } from "../playback/synthEngine";
import { EarChoice, EarExercise } from "./types";

let counter = 0;
function nextId(prefix: string): string {
  counter++;
  return `${prefix}_${Date.now()}_${counter}`;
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

export function getTonicMidi(tonic: string, octave: number): number {
  const chroma = Tonal.Note.chroma(tonic) ?? 0;
  return (octave + 1) * 12 + chroma;
}

const MAJOR_OFFSETS: Record<string, number> = {
  "1": 0,
  "2": 2,
  b3: 3,
  "3": 4,
  "4": 5,
  "#4": 6,
  "5": 7,
  b6: 8,
  "6": 9,
  b7: 10,
  "7": 11,
};

const MINOR_OFFSETS: Record<string, number> = {
  "1": 0,
  "2": 2,
  "3": 3, // b3 in natural minor
  "#3": 4,
  "4": 5,
  "#4": 6,
  "5": 7,
  "6": 8, // b6 in natural minor
  "#6": 9,
  "7": 10, // b7 in natural minor
  "#7": 11, // harmonic minor leading tone
};

export function degreeToMidi(degree: string, key: MusicalKey, octave = 4): number {
  const base = getTonicMidi(key.tonic, octave);
  const map = key.mode === "major" ? MAJOR_OFFSETS : MINOR_OFFSETS;
  const semitones = map[degree] ?? 0;
  return base + semitones;
}

export function buildKeyEstablishmentCadence(
  key: MusicalKey,
  stepSec = 0.52
): { notes: ScheduledNote[]; endTime: number } {
  const romans = key.mode === "major" ? ["I", "IV", "V", "I"] : ["i", "iv", "V", "i"];
  const symbols = romans.map((r) => romanToChordSymbol(r, key));
  const voiced = voiceProgression(symbols, romans, getPreset("piano", false));
  const notes: ScheduledNote[] = [];

  voiced.forEach((vc, idx) => {
    const t = idx * stepSec;
    const dur = idx === voiced.length - 1 ? stepSec * 1.4 : stepSec * 0.92;
    notes.push({ midi: vc.bass, time: t, duration: dur, velocity: 0.65, track: "bass" });
    for (const u of vc.upperVoices) {
      notes.push({ midi: u, time: t, duration: dur, velocity: 0.56, track: "chords" });
    }
  });

  return { notes, endTime: (voiced.length - 1) * stepSec + stepSec * 1.5 };
}

function progressionToScheduled(
  romans: string[],
  key: MusicalKey,
  startTime: number,
  stepSec: number,
  melodyDegrees?: string[]
): { notes: ScheduledNote[]; endTime: number } {
  const symbols = romans.map((r) => romanToChordSymbol(r, key));
  const voiced = voiceProgression(symbols, romans, getPreset("piano", false));
  const notes: ScheduledNote[] = [];

  voiced.forEach((vc, idx) => {
    const t = startTime + idx * stepSec;
    const isLast = idx === voiced.length - 1;
    const dur = isLast ? stepSec * 1.65 : stepSec * 0.94;
    notes.push({ midi: vc.bass, time: t, duration: dur, velocity: 0.7, track: "bass" });
    for (const u of vc.upperVoices) {
      notes.push({ midi: u, time: t, duration: dur, velocity: 0.58, track: "chords" });
    }
    if (melodyDegrees && melodyDegrees[idx]) {
      const mMidi = degreeToMidi(melodyDegrees[idx]!, key, 5);
      notes.push({ midi: mMidi, time: t, duration: dur, velocity: 0.82, track: "melody" });
    }
  });

  return {
    notes,
    endTime: startTime + (voiced.length - 1) * stepSec + stepSec * 1.7,
  };
}

export function generateScaleDegreeExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const diatonic = ["1", "2", "3", "4", "5", "6", "7"];
  const chromaticMajor = ["b3", "#4", "b6", "b7"];
  const chromaticMinor = ["#4", "#6", "#7"];

  let pool: string[];
  let availableDegrees: string[];
  let count = 1;

  if (difficulty <= 1) {
    pool = ["1", "2", "3", "5", "6"];
    availableDegrees = diatonic;
  } else if (difficulty === 2) {
    pool = diatonic;
    availableDegrees = diatonic;
  } else if (difficulty === 3) {
    pool = diatonic;
    availableDegrees = diatonic;
    count = 2;
  } else if (difficulty === 4) {
    availableDegrees = [
      ...diatonic,
      ...(key.mode === "major" ? chromaticMajor : chromaticMinor),
    ];
    pool = availableDegrees;
  } else {
    availableDegrees = [
      ...diatonic,
      ...(key.mode === "major" ? chromaticMajor : chromaticMinor),
    ];
    pool = availableDegrees;
    count = 2;
  }

  const answerDegrees: string[] = [];
  for (let i = 0; i < count; i++) {
    let deg = pick(pool);
    if (i > 0 && deg === answerDegrees[i - 1]) {
      deg = pick(pool.filter((d) => d !== deg));
    }
    answerDegrees.push(deg);
  }

  const cadence = buildKeyEstablishmentCadence(key, 0.48);
  const gap = 0.45;
  const targetStart = cadence.endTime + gap;

  const targetNotes: ScheduledNote[] = answerDegrees.map((deg, idx) => ({
    midi: degreeToMidi(deg, key, 4),
    time: targetStart + idx * 0.65,
    duration: idx === answerDegrees.length - 1 ? 1.2 : 0.58,
    velocity: 0.88,
    track: "melody",
  }));

  const droneMidi = getTonicMidi(key.tonic, 2);

  return {
    id: nextId("ear_deg"),
    kind: "scale_degree",
    category: "tonality",
    title: "Scale Degree in Context",
    prompt:
      count === 1
        ? `Listen to the establishing cadence in ${key.tonic} ${key.mode}, then identify the target scale degree.`
        : `Listen to the establishing cadence in ${key.tonic} ${key.mode}, then identify the 2-note scale degree motif.`,
    key,
    difficulty,
    inputMode: count === 1 ? "solfege_single" : "solfege_sequence",
    notes: [...cadence.notes, ...targetNotes],
    referenceNotes: cadence.notes,
    droneNotes: [droneMidi],
    answerDegrees,
    availableDegrees,
    explanation: `In ${key.tonic} ${key.mode}, the target degree${count > 1 ? "s were" : " was"} ${answerDegrees.join(" → ")}. Hearing each note's pull toward tonic (1) or mediant (3) is the core of movable-Do transcription.`,
  };
}

export function generateTonicCadenceExercise(
  key: MusicalKey,
  difficulty: number,
  submode: "mixed" | "find_tonic" | "cadence" = "mixed"
): EarExercise {
  const modeToRun =
    submode === "mixed"
      ? Math.random() < 0.5
        ? "find_tonic"
        : "cadence"
      : submode;

  if (modeToRun === "find_tonic") {
    // Pick a random key so the user truly finds the tonic by ear!
    const randomKey = pick(SUPPORTED_KEYS);
    const romans =
      randomKey.mode === "major"
        ? pick([
            ["I", "IV", "V", "I"],
            ["I", "vi", "IV", "V", "I"],
            ["ii", "V", "I"],
          ])
        : pick([
            ["i", "iv", "V", "i"],
            ["i", "VI", "VII", "i"],
            ["i", "iv", "i"],
          ]);

    const mel = romans.map((r) => {
      if (r === "I" || r === "i") return "1";
      if (r === "V" || r === "V7") return "5";
      if (r === "IV" || r === "iv") return "4";
      if (r === "vi" || r === "VI") return "6";
      return "2";
    });
    mel[mel.length - 1] = "1";

    const phrase = progressionToScheduled(romans, randomKey, 0, 0.68, mel);
    const tonicName = Tonal.Note.fromMidi(getTonicMidi(randomKey.tonic, 4))?.replace(/\d/g, "") ?? randomKey.tonic;

    return {
      id: nextId("ear_tonic"),
      kind: "tonic_cadence",
      category: "tonality",
      title: "Find the Tonic (Do)",
      prompt:
        "Listen to the unlabelled harmonic phrase and click the Tonic (1 / Do) note on the keyboard.",
      key: randomKey,
      difficulty,
      inputMode: "piano_key",
      notes: phrase.notes,
      answerPitchClass: tonicName,
      explanation: `The tonal center (Do / 1) was ${randomKey.tonic} (${randomKey.tonic} ${randomKey.mode}), established by ${romans.join(" → ")}.`,
    };
  }

  // Cadence Type recognition
  const cadenceTypes: {
    id: string;
    label: string;
    sublabel: string;
    romans: string[];
    mel: string[];
    desc: string;
  }[] =
    key.mode === "major"
      ? [
          {
            id: "authentic",
            label: "Authentic Cadence (PAC)",
            sublabel: "V → I (Complete resolution)",
            romans: ["I", "IV", "V", "I"],
            mel: ["3", "4", "7", "1"],
            desc: "Dominant V resolves decisively to tonic I with leading tone 7 → 1.",
          },
          {
            id: "half",
            label: "Half Cadence (HC)",
            sublabel: "… → V (Open, unresolved)",
            romans: ["I", "vi", "IV", "V"],
            mel: ["3", "3", "4", "2"],
            desc: "Ends on Dominant V, creating an expectant, unfinished question feel.",
          },
          {
            id: "deceptive",
            label: "Deceptive Cadence (DC)",
            sublabel: "V → vi (Surprise turn)",
            romans: ["I", "IV", "V", "vi"],
            mel: ["3", "4", "7", "1"],
            desc: "V sets up a resolution to I, but surprises the ear by landing on vi.",
          },
          {
            id: "plagal",
            label: "Plagal Cadence (PC)",
            sublabel: "IV → I (Warm Amen resolution)",
            romans: ["I", "V", "IV", "I"],
            mel: ["5", "5", "4", "3"],
            desc: "Subdominant IV settles warmly into tonic I without the leading-tone tension of V.",
          },
        ]
      : [
          {
            id: "authentic",
            label: "Authentic Cadence (PAC)",
            sublabel: "V → i (Complete minor resolution)",
            romans: ["i", "iv", "V", "i"],
            mel: ["3", "4", "#7", "1"],
            desc: "Raised leading tone in V resolves firmly into minor tonic i.",
          },
          {
            id: "half",
            label: "Half Cadence (HC)",
            sublabel: "… → V (Open, unresolved)",
            romans: ["i", "VI", "iv", "V"],
            mel: ["3", "3", "4", "2"],
            desc: "Stops on dominant V, leaving strong harmonic tension.",
          },
          {
            id: "deceptive",
            label: "Deceptive Cadence (DC)",
            sublabel: "V → VI (Major surprise)",
            romans: ["i", "iv", "V", "VI"],
            mel: ["3", "4", "#7", "1"],
            desc: "Dominant V resolves unexpectedly to the major VI chord.",
          },
          {
            id: "plagal",
            label: "Plagal Cadence (PC)",
            sublabel: "iv → i (Dark Amen resolution)",
            romans: ["i", "VII", "iv", "i"],
            mel: ["5", "5", "4", "3"],
            desc: "Minor subdominant iv settles directly back into tonic i.",
          },
        ];

  const target = pick(cadenceTypes);
  const phrase = progressionToScheduled(target.romans, key, 0, 0.7, target.mel);

  const choices: EarChoice[] = cadenceTypes.map((c) => {
    const preview = progressionToScheduled(c.romans, key, 0, 0.55, c.mel);
    return {
      id: c.id,
      label: c.label,
      sublabel: c.sublabel,
      isCorrect: c.id === target.id,
      previewNotes: preview.notes,
      previewLabel: `Hear ${c.label.split(" ")[0]}`,
    };
  });

  return {
    id: nextId("ear_cadence"),
    kind: "tonic_cadence",
    category: "tonality",
    title: "Cadence Type Recognition",
    prompt: `Listen to the phrase in ${key.tonic} ${key.mode} and identify how the cadence resolves.`,
    key,
    difficulty,
    inputMode: "choice",
    notes: phrase.notes,
    choices,
    answerChoiceId: target.id,
    explanation: `${target.label} (${target.romans.join(" → ")}): ${target.desc}`,
  };
}

export function generateModulationExercise(
  key: MusicalKey,
  difficulty: number
): EarExercise {
  const transposeTonic = (tonic: string, interval: string): string => {
    const transposed = Tonal.Note.transpose(tonic, interval);
    const parsed = Tonal.Note.get(transposed);
    if (parsed && Math.abs(parsed.alt ?? 0) > 1) {
      return Tonal.Note.simplify(transposed) || transposed;
    }
    return transposed;
  };

  const targets: {
    id: string;
    label: string;
    sublabel: string;
    getKeyB: (k: MusicalKey) => MusicalKey;
    minDiff: number;
  }[] = [
    {
      id: "none",
      label: "No Modulation (Same Key)",
      sublabel: "Remains in original tonal center",
      getKeyB: (k) => k,
      minDiff: 1,
    },
    {
      id: "half_step_up",
      label: "Up Half Step (+1 semitone)",
      sublabel: "Classic pop truck-driver key change",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "2m"), mode: k.mode }),
      minDiff: 1,
    },
    {
      id: "parallel",
      label: key.mode === "major" ? "Parallel Minor (Same Tonic)" : "Parallel Major (Same Tonic)",
      sublabel: "Tonic stays fixed, mode flips",
      getKeyB: (k) => ({ tonic: k.tonic, mode: k.mode === "major" ? "minor" : "major" }),
      minDiff: 1,
    },
    {
      id: "whole_step_up",
      label: "Up Whole Step (+2 semitones)",
      sublabel: "Bright upward modulation",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "2M"), mode: k.mode }),
      minDiff: 2,
    },
    {
      id: "dominant",
      label: "To Dominant Key (V)",
      sublabel: "Modulates up a fifth",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "5P"), mode: k.mode }),
      minDiff: 2,
    },
    {
      id: "relative",
      label: key.mode === "major" ? "Relative Minor (vi)" : "Relative Major (III)",
      sublabel: "Shares key signature, shifts tonal center",
      getKeyB: (k) => ({
        tonic:
          k.mode === "major"
            ? transposeTonic(k.tonic, "6M")
            : transposeTonic(k.tonic, "3m"),
        mode: k.mode === "major" ? "minor" : "major",
      }),
      minDiff: 3,
    },
  ];

  const available = targets.filter((t) => t.minDiff <= difficulty);
  const chosen = pick(available);
  const keyB = chosen.getKeyB(key);

  const romansA = key.mode === "major" ? ["I", "IV", "V", "I"] : ["i", "iv", "V", "i"];
  const romansB = keyB.mode === "major" ? ["I", "IV", "V", "I"] : ["i", "iv", "V", "i"];

  const secA = progressionToScheduled(romansA, key, 0, 0.56, ["1", "4", "7", "1"]);
  const secB = progressionToScheduled(romansB, keyB, secA.endTime + 0.35, 0.56, ["1", "4", "7", "1"]);

  const secBStandalone = progressionToScheduled(romansB, keyB, 0, 0.56, ["1", "4", "7", "1"]);

  const choices: EarChoice[] = shuffle(
    available.map((t) => ({
      id: t.id,
      label: t.label,
      sublabel: t.sublabel,
      isCorrect: t.id === chosen.id,
    }))
  );

  return {
    id: nextId("ear_mod"),
    kind: "modulation",
    category: "tonality",
    title: "Modulation Detector",
    prompt: `Section A establishes ${key.tonic} ${key.mode}. Listen to Section B and identify whether/how the key modulates.`,
    key,
    difficulty,
    inputMode: "choice",
    notes: [...secA.notes, ...secB.notes],
    choices,
    answerChoiceId: chosen.id,
    comparisonClips: [
      { label: `Play Section A (${key.tonic} ${key.mode})`, notes: secA.notes },
      { label: `Play Section B (${keyB.tonic} ${keyB.mode})`, notes: secBStandalone.notes },
    ],
    explanation: `Section A was ${key.tonic} ${key.mode}; Section B moved to ${keyB.tonic} ${keyB.mode} (${chosen.label}).`,
  };
}
