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

function modeZh(mode: "major" | "minor"): string {
  return mode === "major" ? "大调" : "小调";
}

export function getTonicMidi(tonic: string, octave: number): number {
  const chroma = Tonal.Note.chroma(tonic) ?? 0;
  return (octave + 1) * 12 + chroma;
}

export function buildScaleReferenceNotes(key: MusicalKey): ScheduledNote[] {
  const chroma = Tonal.Note.chroma(key.tonic) ?? 0;
  // Keep 1-octave scale comfortably within G3 (55) .. F#5 (78)
  const rootMidi = chroma >= 7 ? 48 + chroma : 60 + chroma;
  const intervals =
    key.mode === "major"
      ? [0, 2, 4, 5, 7, 9, 11, 12]
      : [0, 2, 3, 5, 7, 8, 10, 12];
  const step = 0.42;

  return intervals.map((semitones, idx) => ({
    midi: rootMidi + semitones,
    time: idx * step,
    duration: idx === intervals.length - 1 ? 0.85 : 0.4,
    velocity: idx === 0 || idx === intervals.length - 1 ? 0.78 : 0.7,
    track: "melody",
  }));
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
  "3": 3,
  "#3": 4,
  "4": 5,
  "#4": 6,
  "5": 7,
  "6": 8,
  "#6": 9,
  "7": 10,
  "#7": 11,
};

export function degreeToMidi(degree: string, key: MusicalKey, octave = 4): number {
  const base = getTonicMidi(key.tonic, octave);
  const map = key.mode === "major" ? MAJOR_OFFSETS : MINOR_OFFSETS;
  const semitones = map[degree] ?? 0;
  return base + semitones;
}

export function buildTonicReferenceNotes(
  key: MusicalKey,
  octave = 4
): ScheduledNote[] {
  return [
    {
      midi: degreeToMidi("1", key, octave),
      time: 0,
      duration: 1.35,
      velocity: 0.82,
      track: "melody",
    },
  ];
}

export function buildKeyEstablishmentCadence(
  key: MusicalKey,
  stepSec = 0.92
): { notes: ScheduledNote[]; endTime: number; label: string } {
  const romans = key.mode === "major" ? ["I", "IV", "V", "I"] : ["i", "iv", "V", "i"];
  const symbols = romans.map((r) => romanToChordSymbol(r, key));
  const voiced = voiceProgression(symbols, romans, getPreset("piano", false));
  const notes: ScheduledNote[] = [];

  voiced.forEach((vc, idx) => {
    const t = idx * stepSec;
    const dur = idx === voiced.length - 1 ? stepSec * 1.55 : stepSec * 0.94;
    notes.push({ midi: vc.bass, time: t, duration: dur, velocity: 0.65, track: "bass" });
    for (const u of vc.upperVoices) {
      notes.push({ midi: u, time: t, duration: dur, velocity: 0.56, track: "chords" });
    }
  });

  const label = `${romans.join(" → ")}（${symbols.join(" → ")}）`;
  return { notes, endTime: (voiced.length - 1) * stepSec + stepSec * 1.6, label };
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
    const dur = isLast ? stepSec * 1.55 : stepSec * 0.94;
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
    endTime: startTime + (voiced.length - 1) * stepSec + stepSec * 1.65,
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

  const cadence = buildKeyEstablishmentCadence(key, 0.88);

  const targetNotes: ScheduledNote[] = answerDegrees.map((deg, idx) => ({
    midi: degreeToMidi(deg, key, 4),
    time: idx * 0.95,
    duration: idx === answerDegrees.length - 1 ? 1.6 : 0.85,
    velocity: 0.88,
    track: "melody",
  }));

  const droneMidi = getTonicMidi(key.tonic, 2);

  return {
    id: nextId("ear_deg"),
    kind: "scale_degree",
    category: "tonality",
    title: "调内音级听辨（首调感）",
    prompt:
      count === 1
        ? `可先点击「播放定调参考」建立 ${key.tonic} ${modeZh(key.mode)} 调性感，再点击「播放题目」听辨目标音级。`
        : `可先点击「播放定调参考」建立 ${key.tonic} ${modeZh(key.mode)} 调性感，再点击「播放题目」听辨 2 音音级动机。`,
    key,
    difficulty,
    inputMode: count === 1 ? "solfege_single" : "solfege_sequence",
    notes: targetNotes,
    referenceNotes: cadence.notes,
    referenceLabel: cadence.label,
    droneNotes: [droneMidi],
    answerDegrees,
    availableDegrees,
    explanation: `在 ${key.tonic} ${modeZh(key.mode)} 中，目标音级为 ${answerDegrees.join(" → ")}。感受每个音级相对主音 (1 / Do) 的倾向性，是首调听音与扒旋律的核心。`,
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

    const phrase = progressionToScheduled(romans, randomKey, 0, 1.35, mel);
    const tonicName =
      Tonal.Note.fromMidi(getTonicMidi(randomKey.tonic, 4))?.replace(/\d/g, "") ??
      randomKey.tonic;

    return {
      id: nextId("ear_tonic"),
      kind: "tonic_cadence",
      category: "tonality",
      title: "寻找主音 (Find the Tonic)",
      prompt: "听这段未标明调性的乐句，在下方钢琴键盘上点出它的主音 (1 / Do)。",
      key: randomKey,
      difficulty,
      inputMode: "piano_key",
      notes: phrase.notes,
      answerPitchClass: tonicName,
      explanation: `这段乐句的调性中心（主音 Do）是 ${randomKey.tonic}（${randomKey.tonic} ${modeZh(randomKey.mode)}），和声进行为 ${romans.join(" → ")}。`,
    };
  }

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
            label: "完全正格终止 (PAC)",
            sublabel: "V → I（彻底解决、稳定落脚）",
            romans: ["I", "IV", "V", "I"],
            mel: ["3", "4", "7", "1"],
            desc: "属和弦 V 经导音 7 → 1 强烈解决回主和弦 I。",
          },
          {
            id: "half",
            label: "半终止 (HC)",
            sublabel: "… → V（开放停顿、悬而未决）",
            romans: ["I", "vi", "IV", "V"],
            mel: ["3", "3", "4", "2"],
            desc: "乐句停在属和弦 V 上，留下明显的期待感与未完成感。",
          },
          {
            id: "deceptive",
            label: "阻碍终止 (DC)",
            sublabel: "V → vi（意外转向关系小调）",
            romans: ["I", "IV", "V", "vi"],
            mel: ["3", "4", "7", "1"],
            desc: "属和弦 V 本应解决到 I，却出人意料地转向了 vi 级替代和弦。",
          },
          {
            id: "plagal",
            label: "变格终止 (PC)",
            sublabel: "IV → I（温暖舒缓的阿门终止）",
            romans: ["I", "V", "IV", "I"],
            mel: ["5", "5", "4", "3"],
            desc: "下属和弦 IV 直接柔和地回归主和弦 I，没有导音的尖锐张力。",
          },
        ]
      : [
          {
            id: "authentic",
            label: "完全正格终止 (PAC)",
            sublabel: "V → i（小调彻底解决）",
            romans: ["i", "iv", "V", "i"],
            mel: ["3", "4", "#7", "1"],
            desc: "和声小调属和弦 V 的升高导音强烈解决回小主和弦 i。",
          },
          {
            id: "half",
            label: "半终止 (HC)",
            sublabel: "… → V（开放悬停）",
            romans: ["i", "VI", "iv", "V"],
            mel: ["3", "3", "4", "2"],
            desc: "停在属和弦 V 上，保持强烈张力。",
          },
          {
            id: "deceptive",
            label: "阻碍终止 (DC)",
            sublabel: "V → VI（意外转向大六级）",
            romans: ["i", "iv", "V", "VI"],
            mel: ["3", "4", "#7", "1"],
            desc: "属和弦 V 意外解决到了明亮的 VI 级大和弦。",
          },
          {
            id: "plagal",
            label: "变格终止 (PC)",
            sublabel: "iv → i（深沉阿门终止）",
            romans: ["i", "VII", "iv", "i"],
            mel: ["5", "5", "4", "3"],
            desc: "小下属和弦 iv 柔和地落回主和弦 i。",
          },
        ];

  const target = pick(cadenceTypes);
  const phrase = progressionToScheduled(target.romans, key, 0, 1.35, target.mel);

  const choices: EarChoice[] = cadenceTypes.map((c) => {
    const preview = progressionToScheduled(c.romans, key, 0, 1.05, c.mel);
    return {
      id: c.id,
      label: c.label,
      sublabel: c.sublabel,
      isCorrect: c.id === target.id,
      previewNotes: preview.notes,
      previewLabel: `试听${c.label.split(" ")[0]}`,
    };
  });

  return {
    id: nextId("ear_cadence"),
    kind: "tonic_cadence",
    category: "tonality",
    title: "终止式类型听辨",
    prompt: `听这段 ${key.tonic} ${modeZh(key.mode)} 的乐句，判断结尾属于哪种终止式。`,
    key,
    difficulty,
    inputMode: "choice",
    notes: phrase.notes,
    choices,
    answerChoiceId: target.id,
    explanation: `正确答案为 ${target.label}（${target.romans.join(" → ")}）：${target.desc}`,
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
      label: "未转调（保持原调）",
      sublabel: "B 段与 A 段处于同一调性中心",
      getKeyB: (k) => k,
      minDiff: 1,
    },
    {
      id: "half_step_up",
      label: "上行半音 (+1 半音)",
      sublabel: "流行歌副歌常见的“升半音”转调",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "2m"), mode: k.mode }),
      minDiff: 1,
    },
    {
      id: "parallel",
      label: key.mode === "major" ? "转平行小调（同主音小调）" : "转平行大调（同主音大调）",
      sublabel: "主音不变，明暗色彩翻转",
      getKeyB: (k) => ({ tonic: k.tonic, mode: k.mode === "major" ? "minor" : "major" }),
      minDiff: 1,
    },
    {
      id: "whole_step_up",
      label: "上行全音 (+2 半音)",
      sublabel: "明亮推高一个全音",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "2M"), mode: k.mode }),
      minDiff: 2,
    },
    {
      id: "dominant",
      label: "转属调 (V 级调)",
      sublabel: "调性中心上行纯五度",
      getKeyB: (k) => ({ tonic: transposeTonic(k.tonic, "5P"), mode: k.mode }),
      minDiff: 2,
    },
    {
      id: "relative",
      label: key.mode === "major" ? "转关系小调 (vi)" : "转关系大调 (III)",
      sublabel: "共用音阶调号，主音重心转移",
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

  const secA = progressionToScheduled(romansA, key, 0, 1.15, ["1", "4", "7", "1"]);
  const secB = progressionToScheduled(
    romansB,
    keyB,
    secA.endTime + 0.85,
    1.15,
    ["1", "4", "7", "1"]
  );

  const secBStandalone = progressionToScheduled(romansB, keyB, 0, 1.15, ["1", "4", "7", "1"]);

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
    title: "转调听辨",
    prompt: `A 段确立 ${key.tonic} ${modeZh(key.mode)}，请听随后衔接的 B 段并判断是否转调以及转向何处。`,
    key,
    difficulty,
    inputMode: "choice",
    notes: [...secA.notes, ...secB.notes],
    choices,
    answerChoiceId: chosen.id,
    comparisonClips: [
      { label: `播放 A 段 (${key.tonic} ${modeZh(key.mode)})`, notes: secA.notes },
      { label: `播放 B 段 (${keyB.tonic} ${modeZh(keyB.mode)})`, notes: secBStandalone.notes },
    ],
    explanation: `A 段为 ${key.tonic} ${modeZh(key.mode)}，B 段进入 ${keyB.tonic} ${modeZh(keyB.mode)}（${chosen.label}）。`,
  };
}
