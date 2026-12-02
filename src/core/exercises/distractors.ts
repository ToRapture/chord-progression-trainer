import {
  RomanNumeralSymbol,
} from "../harmony/types";
import { COMMON_CONFUSION_PAIRS, getFunctionGroup } from "../harmony/functionGroups";
import { ProgressionTemplate } from "../progressions/types";
import { getProgressionsByAllowedRomans } from "../progressions/index";
import { ExerciseChoice } from "./types";

function shuffleArray<T>(arr: T[]): T[] {
  const shuffled = [...arr];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j]!, shuffled[i]!];
  }
  return shuffled;
}

export function generateDistractorProgressions(
  answer: ProgressionTemplate,
  count: number,
  mode: "major" | "minor",
  allowedRomans: RomanNumeralSymbol[],
  difficultyRange: [number, number]
): ProgressionTemplate[] {
  const candidates = getProgressionsByAllowedRomans(allowedRomans, mode);
  const others = candidates.filter(
    (p) =>
      p.id !== answer.id &&
      p.roman.length === answer.roman.length &&
      p.roman.join(" → ") !== answer.roman.join(" → ") &&
      p.difficulty >= difficultyRange[0] &&
      p.difficulty <= difficultyRange[1]
  );

  const preferSameLength = others.filter((p) => p.roman.length === answer.roman.length);
  const raw = preferSameLength.length >= count * 3 ? preferSameLength : others;

  const seen = new Map<string, ProgressionTemplate>();
  for (const p of raw) {
    const label = p.roman.join(" → ");
    if (!seen.has(label)) {
      seen.set(label, p);
    }
  }
  const pool = Array.from(seen.values());

  return shuffleArray(pool).slice(0, count);
}

function toSeventhVariant(roman: string, mode: "major" | "minor"): string {
  if (/7|ø7|°7|maj7|m7/.test(roman)) return roman;
  if (mode === "major") {
    const map: Record<string, string> = {
      I: "Imaj7",
      ii: "iim7",
      iii: "iiim7",
      IV: "IVmaj7",
      V: "V7",
      vi: "vim7",
      "vii°": "viiø7",
    };
    return map[roman] ?? roman;
  }
  const map: Record<string, string> = {
    i: "im7",
    "ii°": "iiø7",
    III: "IIImaj7",
    iv: "ivm7",
    v: "vm7",
    V: "V7",
    VI: "VImaj7",
    VII: "VII7",
    "vii°": "viiø7",
  };
  return map[roman] ?? roman;
}

export function generateFillInDistractorChoices(
  correctRoman: RomanNumeralSymbol,
  mode: "major" | "minor",
  count: number
): RomanNumeralSymbol[] {
  const correctBase = correctRoman.replace(/7|maj7|m7|°|ø|m/g, "");
  const correctFunction = getFunctionGroup(correctRoman, mode);
  const isSeventh = /7|ø7|°7|maj7|m7/.test(correctRoman);

  const diatonicRomans: RomanNumeralSymbol[] =
    mode === "major"
      ? ["I", "ii", "iii", "IV", "V", "vi", "vii°"]
      : ["i", "ii°", "III", "iv", "v", "V", "VI", "VII", "vii°"];

  const diatonicSet = new Set(diatonicRomans.map((r) => r.replace(/7|maj7|m7|°|ø|m/g, "")));

  const sameFunctionRomans: RomanNumeralSymbol[] = [];
  const otherDiatonicRomans: RomanNumeralSymbol[] = [];

  for (const r of diatonicRomans) {
    const base = r.replace(/7|maj7|m7|°|ø|m/g, "");
    if (base === correctBase) continue;
    const candidate = isSeventh ? toSeventhVariant(r, mode) : r;
    if (getFunctionGroup(r, mode) === correctFunction) {
      sameFunctionRomans.push(candidate);
    } else {
      otherDiatonicRomans.push(candidate);
    }
  }

  const confusionRomans: RomanNumeralSymbol[] = [];
  for (const [a, b] of COMMON_CONFUSION_PAIRS) {
    const aBase = a.replace(/7|maj7|m7|°|ø|m/g, "");
    const bBase = b.replace(/7|maj7|m7|°|ø|m/g, "");
    if (aBase === correctBase && diatonicSet.has(bBase)) {
      confusionRomans.push(isSeventh ? toSeventhVariant(b, mode) : b);
    } else if (bBase === correctBase && diatonicSet.has(aBase)) {
      confusionRomans.push(isSeventh ? toSeventhVariant(a, mode) : a);
    }
  }

  const prioritized = Array.from(
    new Set([...sameFunctionRomans, ...confusionRomans])
  ).filter((r) => r !== correctRoman && r.replace(/7|maj7|m7|°|ø|m/g, "") !== correctBase);

  const padded = Array.from(
    new Set([...shuffleArray(prioritized), ...shuffleArray(otherDiatonicRomans)])
  ).filter((r) => r !== correctRoman && r.replace(/7|maj7|m7|°|ø|m/g, "") !== correctBase);

  return padded.slice(0, count);
}

export function createChoiceFromRoman(
  id: string,
  roman: RomanNumeralSymbol,
  isCorrect: boolean,
  mode: "major" | "minor",
  substitutedRoman?: RomanNumeralSymbol[]
): ExerciseChoice {
  return {
    id,
    label: roman,
    roman: [roman],
    substitutedRoman,
    functions: [getFunctionGroup(roman, mode)],
    isCorrect,
  };
}

export function createProgressionChoice(
  id: string,
  progression: ProgressionTemplate,
  isCorrect: boolean
): ExerciseChoice {
  return {
    id,
    label: progression.roman.join(" → "),
    roman: progression.roman,
    functions: progression.functions,
    isCorrect,
  };
}
