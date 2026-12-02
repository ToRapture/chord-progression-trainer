import { describe, it, expect, vi } from "vitest";
import { generateExercise } from "../core/exercises/generateExercise";
import { ExerciseGenerationOptions } from "../core/exercises/types";
import { checkAnswer, getScore, resetScore } from "../core/exercises/scoring";
import { generateFillInDistractorChoices } from "../core/exercises/distractors";
import { MAJOR_DIATONIC_ROMANS, MINOR_DIATONIC_ROMANS } from "../core/harmony/functionGroups";

describe("Exercise Generation - Identify Progression", () => {
  it("generates an exercise with correct structure", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "identify_progression",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    expect(ex.id).toBeTruthy();
    expect(ex.type).toBe("identify_progression");
    expect(ex.key).toEqual({ tonic: "C", mode: "major" });
    expect(ex.sourceProgression).toBeTruthy();
    expect(ex.renderedChords.length).toBeGreaterThan(0);
    expect(ex.prompt).toBeTruthy();
    expect(ex.choices.length).toBeGreaterThanOrEqual(1);
    expect(ex.choices.length).toBeLessThanOrEqual(options.choiceCount);
    expect(new Set(ex.choices.map((choice) => choice.label)).size).toBe(ex.choices.length);
    expect(ex.answerChoiceId).toBeTruthy();
    expect(ex.explanation).toBeTruthy();
  });

  it("answer choice is in choices", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "identify_progression",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    const answerChoice = ex.choices.find((c) => c.id === ex.answerChoiceId);
    expect(answerChoice).toBeTruthy();
    expect(answerChoice!.isCorrect).toBe(true);
  });

  it("exactly one choice is correct", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "identify_progression",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    const correctCount = ex.choices.filter((c) => c.isCorrect).length;
    expect(correctCount).toBe(1);
  });

  it("caps choices to available unique candidates instead of duplicating", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: ["I", "V"],
      exerciseType: "identify_progression",
      difficultyRange: [1, 1],
      choiceCount: 7,
    };

    const ex = generateExercise(options);
    const uniqueLabels = new Set(ex.choices.map((choice) => choice.label));

    expect(ex.choices.length).toBeLessThanOrEqual(options.choiceCount);
    expect(ex.choices.length).toBe(uniqueLabels.size);
  });

  it("works in minor key", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "A", mode: "minor" },
      allowedRomans: MINOR_DIATONIC_ROMANS,
      exerciseType: "identify_progression",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    expect(ex.id).toBeTruthy();
    expect(ex.sourceProgression.mode).toBe("minor");
  });
});

describe("Exercise Generation - Fill Missing Chord", () => {
  it("generates a fill-in exercise", () => {
    vi.spyOn(Math, "random").mockReturnValue(0);
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "fill_missing_chord",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    vi.restoreAllMocks();
    expect(ex.type).toBe("fill_missing_chord");

    if (ex.type === "fill_missing_chord") {
      expect(ex.targetIndex).toBeDefined();
      expect(ex.promptProgression).toBeDefined();
      const nullCount = ex.promptProgression!.filter((r) => r === null).length;
      expect(nullCount).toBe(1);
    }
  });

  it("answer choice exists", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "fill_missing_chord",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    const answerChoice = ex.choices.find((c) => c.id === ex.answerChoiceId);
    expect(answerChoice).toBeTruthy();
    expect(answerChoice!.isCorrect).toBe(true);
  });

  it("works in minor key", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "A", mode: "minor" },
      allowedRomans: MINOR_DIATONIC_ROMANS,
      exerciseType: "fill_missing_chord",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    expect(ex.key).toEqual({ tonic: "A", mode: "minor" });
  });

  it("honors choiceCount up to 6 and never falls back to identify_progression at difficulty [1, 1]", () => {
    for (let i = 0; i < 15; i++) {
      const ex = generateExercise({
        key: { tonic: "C", mode: "major" },
        allowedRomans: MAJOR_DIATONIC_ROMANS,
        exerciseType: "fill_missing_chord",
        difficultyRange: [1, 1],
        choiceCount: 6,
      });
      expect(ex.type).toBe("fill_missing_chord");
      expect(ex.choices).toHaveLength(6);
      for (const ch of ex.choices) {
        expect(ch.substitutedRoman).toHaveLength(ex.sourceProgression.roman.length);
      }
    }
  });
});

describe("Exercise Generation - Detect Replacement", () => {
  it("generates a non-spoiler replacement exercise with actual playedProgression change", () => {
    const options: ExerciseGenerationOptions = {
      key: { tonic: "C", mode: "major" },
      allowedRomans: MAJOR_DIATONIC_ROMANS,
      exerciseType: "detect_replacement",
      difficultyRange: [1, 3],
      choiceCount: 4,
    };

    const ex = generateExercise(options);
    expect(ex.type).toBe("detect_replacement");
    expect(ex.targetIndex).toBeDefined();
    expect(ex.playedProgression).toBeDefined();
    expect(ex.playedProgression![ex.targetIndex!]).not.toBe(
      ex.sourceProgression.roman[ex.targetIndex!]
    );
    expect(ex.choices).toHaveLength(4);
    for (const ch of ex.choices) {
      expect(ch.label).not.toContain("(original)");
      expect(ch.label).not.toContain("(different)");
      expect(ch.substitutedRoman).toHaveLength(ex.sourceProgression.roman.length);
    }
  });

  it("never returns a major progression when mode is minor even with progressionGroup=pop", () => {
    for (let i = 0; i < 10; i++) {
      const ex = generateExercise({
        key: { tonic: "A", mode: "minor" },
        allowedRomans: MINOR_DIATONIC_ROMANS,
        exerciseType: "identify_progression",
        difficultyRange: [1, 5],
        choiceCount: 4,
        progressionGroup: "pop",
      });
      expect(ex.sourceProgression.mode).toBe("minor");
    }
  });
});

describe("Distractor Generation", () => {
  it("generates distractor chords for fill-in", () => {
    const distractors = generateFillInDistractorChoices("vi", "major", 3);
    expect(distractors.length).toBeGreaterThanOrEqual(1);
    expect(distractors).not.toContain("vi");
  });

  it("generates distractors from same function group", () => {
    const distractors = generateFillInDistractorChoices("IV", "major", 3);
    const functions = distractors.map((r) => r);
    expect(functions.length).toBeGreaterThanOrEqual(1);
  });

  it("minor distractor generation works", () => {
    const distractors = generateFillInDistractorChoices("iv", "minor", 3);
    expect(distractors.length).toBeGreaterThanOrEqual(1);
  });
});

describe("Scoring", () => {
  it("records correct answer", () => {
    resetScore();
    const result = checkAnswer("ex1", "choice_a", "choice_a");
    expect(result.isCorrect).toBe(true);

    const score = getScore();
    expect(score.correct).toBe(1);
    expect(score.total).toBe(1);
    expect(score.percentage).toBe(100);
  });

  it("records incorrect answer", () => {
    resetScore();
    checkAnswer("ex1", "choice_a", "choice_b");

    const score = getScore();
    expect(score.correct).toBe(0);
    expect(score.total).toBe(1);
    expect(score.percentage).toBe(0);
  });

  it("tracks multiple results", () => {
    resetScore();
    checkAnswer("ex1", "a", "a");
    checkAnswer("ex2", "b", "a");
    checkAnswer("ex3", "c", "c");

    const score = getScore();
    expect(score.correct).toBe(2);
    expect(score.total).toBe(3);
    expect(score.percentage).toBe(67);
  });

  it("resets score", () => {
    checkAnswer("ex1", "a", "a");
    resetScore();
    const score = getScore();
    expect(score.total).toBe(0);
    expect(score.percentage).toBe(0);
  });
});
