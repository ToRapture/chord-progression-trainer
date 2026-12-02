import { Exercise, ExerciseChoice, ExerciseGenerationOptions } from "./types";
import { ProgressionTemplate } from "../progressions/types";
import {
  getProgressionsByMode,
  getProgressionsByGroup,
} from "../progressions/index";
import { progressionToChordSymbols } from "../harmony/roman";
import { getFunctionGroup } from "../harmony/functionGroups";
import {
  generateDistractorProgressions,
  generateFillInDistractorChoices,
  createChoiceFromRoman,
  createProgressionChoice,
} from "./distractors";
import { RomanNumeralSymbol } from "../harmony/types";

let exerciseCounter = 0;

function generateId(): string {
  exerciseCounter++;
  return `ex_${Date.now()}_${exerciseCounter}`;
}

function selectProgression(
  options: ExerciseGenerationOptions,
  minLength = 2
): ProgressionTemplate {
  let pool = options.progressionGroup
    ? getProgressionsByGroup(options.progressionGroup).filter(
        (p) => p.mode === options.key.mode
      )
    : getProgressionsByMode(options.key.mode);

  if (pool.length === 0) {
    pool = getProgressionsByMode(options.key.mode);
  }

  pool = pool.filter(
    (p) =>
      p.roman.length >= minLength &&
      p.difficulty >= options.difficultyRange[0] &&
      p.difficulty <= options.difficultyRange[1]
  );

  if (options.tags && options.tags.length > 0) {
    const tagged = pool.filter((p) =>
      options.tags!.some((t) => p.tags.includes(t))
    );
    if (tagged.length > 0) pool = tagged;
  }

  const skipStrictRomanFilter =
    options.progressionGroup === "pop" || options.progressionGroup === "jazzBasic";

  if (!skipStrictRomanFilter) {
    const romanFiltered = pool.filter((p) =>
      p.roman.every((r) => {
        const base = r.replace(/7|maj7|m7|°|ø|m/g, "");
        return options.allowedRomans.some(
          (a) => a.replace(/7|maj7|m7|°|ø|m/g, "") === base || a === r
        );
      })
    );
    if (romanFiltered.length > 0) {
      pool = romanFiltered;
    }
  }

  if (pool.length === 0) {
    pool = getProgressionsByMode(options.key.mode).filter(
      (p) =>
        p.roman.length >= minLength &&
        p.difficulty >= options.difficultyRange[0] &&
        p.difficulty <= options.difficultyRange[1]
    );
  }

  if (pool.length === 0) {
    pool = getProgressionsByMode(options.key.mode).filter(
      (p) => p.roman.length >= minLength
    );
  }

  if (pool.length === 0) {
    pool = getProgressionsByMode(options.key.mode);
  }

  return pool[Math.floor(Math.random() * pool.length)]!;
}

function modeZh(mode: "major" | "minor"): string {
  return mode === "major" ? "大调" : "小调";
}

function generateIdentifyProgressionExercise(
  options: ExerciseGenerationOptions
): Exercise {
  const source = selectProgression(options, 2);
  const distractors = generateDistractorProgressions(
    source,
    options.choiceCount - 1,
    options.key.mode,
    options.allowedRomans,
    options.difficultyRange
  );

  const correctChoice = createProgressionChoice("correct", source, true);
  const distractorChoices = distractors.map((d, i) =>
    createProgressionChoice(`dist_${i}`, d, false)
  );

  const choices = shuffle([
    correctChoice,
    ...distractorChoices.slice(0, options.choiceCount - 1),
  ]);

  return {
    id: generateId(),
    type: "identify_progression",
    key: options.key,
    sourceProgression: source,
    renderedChords: progressionToChordSymbols(source.roman, options.key),
    prompt: `请听辨播放的和弦进行（当前调性：${options.key.tonic} ${modeZh(options.key.mode)}）。`,
    choices,
    answerChoiceId: correctChoice.id,
    explanation: `正确和弦进行为 ${source.roman.join(" → ")}（${progressionToChordSymbols(source.roman, options.key).join(" → ")}）。和声功能组：${source.functions.join(" → ")}。`,
  };
}

function generateFillMissingChordExercise(
  options: ExerciseGenerationOptions
): Exercise {
  const source = selectProgression(options, 3);

  // Allow any chord from index 1 through the final cadence chord
  const targetIndex = Math.floor(Math.random() * (source.roman.length - 1)) + 1;
  const correctRoman = source.roman[targetIndex]!;

  const distractorRomans = generateFillInDistractorChoices(
    correctRoman,
    options.key.mode,
    Math.max(1, options.choiceCount - 1)
  );

  const withRomanAtTarget = (r: RomanNumeralSymbol): RomanNumeralSymbol[] =>
    source.roman.map((orig, i) => (i === targetIndex ? r : orig));

  const correctChoice = createChoiceFromRoman(
    "correct",
    correctRoman,
    true,
    options.key.mode,
    withRomanAtTarget(correctRoman)
  );

  const distractorChoices = distractorRomans.map((r, i) =>
    createChoiceFromRoman(
      `dist_${i}`,
      r,
      false,
      options.key.mode,
      withRomanAtTarget(r)
    )
  );

  const choices = shuffle([
    correctChoice,
    ...distractorChoices.slice(0, options.choiceCount - 1),
  ]);

  const promptProgression = source.roman.map((r, i) =>
    i === targetIndex ? null : r
  ) as (RomanNumeralSymbol | null)[];

  const renderedWithGap = progressionToChordSymbols(source.roman, options.key);
  renderedWithGap[targetIndex] = "?";

  return {
    id: generateId(),
    type: "fill_missing_chord",
    key: options.key,
    sourceProgression: source,
    renderedChords: renderedWithGap,
    prompt: `第 ${targetIndex + 1} 个位置的和弦被空出了，请听出缺失的和弦（${options.key.tonic} ${modeZh(options.key.mode)}）。`,
    promptProgression,
    targetIndex,
    choices,
    answerChoiceId: correctChoice.id,
    explanation: `空缺和弦为 ${correctRoman}（功能：${getFunctionGroup(correctRoman, options.key.mode)}）。完整进行：${source.roman.join(" → ")}（${progressionToChordSymbols(source.roman, options.key).join(" → ")}）。`,
  };
}

function generateDetectReplacementExercise(
  options: ExerciseGenerationOptions
): Exercise {
  const source = selectProgression(options, 3);

  const targetIndex = Math.floor(Math.random() * source.roman.length);
  const original = source.roman[targetIndex]!;

  const candidateReplacements = generateFillInDistractorChoices(
    original,
    options.key.mode,
    4
  );
  const replacement =
    candidateReplacements[0] ?? (options.key.mode === "major" ? "IV" : "iv");

  const playedProgression = source.roman.map((r, i) =>
    i === targetIndex ? replacement : r
  );

  const correctLabel = `第 ${targetIndex + 1} 个和弦：${original} → ${replacement}`;
  const correctChoice: ExerciseChoice = {
    id: "correct",
    label: correctLabel,
    roman: [replacement],
    substitutedRoman: playedProgression,
    functions: [getFunctionGroup(replacement, options.key.mode)],
    isCorrect: true,
  };

  const distractorChoices: ExerciseChoice[] = [];
  const usedLabels = new Set<string>([correctLabel]);

  // 1) Wrong replacement chords at the same target position
  for (const altRep of candidateReplacements.slice(1)) {
    const label = `第 ${targetIndex + 1} 个和弦：${original} → ${altRep}`;
    if (usedLabels.has(label)) continue;
    usedLabels.add(label);
    distractorChoices.push({
      id: `dist_${distractorChoices.length}`,
      label,
      roman: [altRep],
      substitutedRoman: source.roman.map((r, i) =>
        i === targetIndex ? altRep : r
      ),
      functions: [getFunctionGroup(altRep, options.key.mode)],
      isCorrect: false,
    });
  }

  // 2) Plausible replacements at other positions in the progression
  for (let idx = 0; idx < source.roman.length; idx++) {
    if (idx === targetIndex) continue;
    const origAtIdx = source.roman[idx]!;
    const alts = generateFillInDistractorChoices(origAtIdx, options.key.mode, 2);
    for (const alt of alts) {
      const label = `第 ${idx + 1} 个和弦：${origAtIdx} → ${alt}`;
      if (usedLabels.has(label)) continue;
      usedLabels.add(label);
      distractorChoices.push({
        id: `dist_${distractorChoices.length}`,
        label,
        roman: [alt],
        substitutedRoman: source.roman.map((r, i) => (i === idx ? alt : r)),
        functions: [getFunctionGroup(alt, options.key.mode)],
        isCorrect: false,
      });
    }
  }

  const choices = shuffle([
    correctChoice,
    ...shuffle(distractorChoices).slice(0, Math.max(1, options.choiceCount - 1)),
  ]);

  const originalSymbols = progressionToChordSymbols(source.roman, options.key);
  const playedSymbols = progressionToChordSymbols(playedProgression, options.key);

  return {
    id: generateId(),
    type: "detect_replacement",
    key: options.key,
    sourceProgression: source,
    playedProgression,
    replacementRoman: replacement,
    renderedChords: originalSymbols,
    prompt: `下方展示的是原进行，但实际音频中有 1 个和弦被替换了。请听出哪一处被替换成了什么（${options.key.tonic} ${modeZh(options.key.mode)}）。`,
    promptProgression: source.roman,
    targetIndex,
    choices,
    answerChoiceId: correctChoice.id,
    explanation: `第 ${targetIndex + 1} 个和弦被替换：原 ${original}（${getFunctionGroup(original, options.key.mode)}）→ 替换为 ${replacement}（${getFunctionGroup(replacement, options.key.mode)}）。实际播放：${playedProgression.join(" → ")}（${playedSymbols.join(" → ")}）。`,
  };
}

function shuffle<T>(arr: T[]): T[] {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}

export function generateExercise(
  options: ExerciseGenerationOptions
): Exercise {
  switch (options.exerciseType) {
    case "identify_progression":
      return generateIdentifyProgressionExercise(options);
    case "fill_missing_chord":
      return generateFillMissingChordExercise(options);
    case "detect_replacement":
      return generateDetectReplacementExercise(options);
    default:
      return generateIdentifyProgressionExercise(options);
  }
}

export function generateMultipleExercises(
  options: ExerciseGenerationOptions,
  count: number
): Exercise[] {
  const exercises: Exercise[] = [];
  for (let i = 0; i < count; i++) {
    exercises.push(generateExercise(options));
  }
  return exercises;
}
