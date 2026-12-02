import * as Tonal from "tonal";
import { MusicalKey, Mode } from "../harmony/types";
import { romanToChordSymbol } from "../harmony/roman";
import { MAJOR_DIATONIC_ROMANS, MINOR_DIATONIC_ROMANS } from "../harmony/functionGroups";
import { VoicingCandidate, VoicingPolicy, VoicedChord } from "./types";
import { generateCandidates, generateCandidatesWithInversions } from "./generateCandidates";
import { scoreVoicingCandidate } from "./voiceLeading";

export interface CommonChordEntry {
  degree: string;
  triad: string;
  seventh: string;
  triadNotes: number[];
  seventhNotes: number[];
  cadenceTriadPair?: [number[], number[]];
  cadenceSeventhPair?: [number[], number[]];
}

function getSeventhRoman(roman: string, mode: Mode): string {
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

function anchorTonicBass(tonic: string): number {
  const chroma = Tonal.Note.chroma(tonic) ?? 0;
  // Place tonic bass in C2 (36) .. B2 (47)
  return 36 + chroma;
}

function ascendingBassForDegree(chordSymbol: string, tonicBass: number): number {
  const chord = Tonal.Chord.get(chordSymbol);
  const root = chord.tonic ?? chordSymbol;
  const rootChroma = Tonal.Note.chroma(root) ?? 0;
  const tonicChroma = tonicBass % 12;
  const offset = (rootChroma - tonicChroma + 12) % 12;
  return tonicBass + offset;
}

function sameNotes(a: number[], b: number[]): boolean {
  return a.length === b.length && a.every((v, i) => v === b[i]);
}

function pickCandidate(
  symbol: string,
  policy: VoicingPolicy,
  preferredBass: number,
  previous: VoicedChord | null,
  excludeNotes?: number[],
  preferHighSoprano?: boolean
): VoicingCandidate {
  const widePolicy: VoicingPolicy = {
    ...policy,
    bassRange: [Math.min(policy.bassRange[0], preferredBass), Math.max(policy.bassRange[1], preferredBass)],
    upperRange: [policy.upperRange[0], Math.max(policy.upperRange[1], 84)],
  };

  const allCands = widePolicy.allowInversions
    ? generateCandidatesWithInversions(symbol, widePolicy)
    : generateCandidates(symbol, widePolicy);

  let pool = allCands.filter((c) => c.bass === preferredBass);
  if (pool.length === 0) {
    pool = allCands;
  }
  if (excludeNotes && excludeNotes.length > 0) {
    const filtered = pool.filter((c) => !sameNotes([c.bass, ...c.upperVoices].sort((a, b) => a - b), excludeNotes));
    if (filtered.length > 0) {
      pool = filtered;
    }
  }

  if (pool.length === 0) {
    return { bass: preferredBass, upperVoices: [60, 64, 67] };
  }

  let best = pool[0]!;
  let bestScore = Infinity;

  for (const cand of pool) {
    let score = scoreVoicingCandidate(previous, cand, widePolicy, symbol);
    if (preferHighSoprano && previous) {
      const prevTop = previous.upperVoices[previous.upperVoices.length - 1] ?? 67;
      const candTop = cand.upperVoices[cand.upperVoices.length - 1] ?? 67;
      // Reward resolving upward or staying in upper register for PAC feel
      if (candTop > prevTop) {
        score -= 2.5;
      }
      // Also prefer soprano >= col 1 soprano
      if (candTop >= 70) {
        score -= 1.0;
      }
    }
    if (score < bestScore) {
      bestScore = score;
      best = cand;
    }
  }

  return best;
}

function toVoiced(symbol: string, roman: string, cand: VoicingCandidate): VoicedChord {
  return {
    chordSymbol: symbol,
    roman,
    bass: cand.bass,
    upperVoices: cand.upperVoices,
    allNotes: [cand.bass, ...cand.upperVoices].sort((a, b) => a - b),
  };
}

export function buildCommonChords(
  key: MusicalKey,
  policy: VoicingPolicy
): CommonChordEntry[] {
  const diatonicRomans = key.mode === "major" ? MAJOR_DIATONIC_ROMANS : MINOR_DIATONIC_ROMANS;
  const seen = new Set<string>();
  const entries: CommonChordEntry[] = [];

  const tonicBass = anchorTonicBass(key.tonic);
  let prevTriad: VoicedChord | null = null;
  let prevSeventh: VoicedChord | null = null;

  let dominantTriadVoiced: VoicedChord | null = null;
  let dominantSeventhVoiced: VoicedChord | null = null;

  for (const roman of diatonicRomans) {
    const baseRoman = roman.replace(/7$/, "");
    if (seen.has(baseRoman)) continue;
    // In minor, keep natural minor 7 degrees + skip duplicate harmonic V/vii° columns if v already exists,
    // OR keep V (harmonic) as the dominant reference for V->i
    if (key.mode === "minor" && (baseRoman === "V" || baseRoman === "vii°")) {
      // Still compute harmonic V for the V->i cadence reference, but don't clutter the 7-column table
      if (baseRoman === "V") {
        const vSym = romanToChordSymbol("V", key);
        const v7Sym = romanToChordSymbol("V7", key);
        const vBass = ascendingBassForDegree(vSym, tonicBass);
        const vCand = pickCandidate(vSym, policy, vBass, prevTriad);
        const v7Cand = pickCandidate(v7Sym, policy, vBass, prevSeventh);
        dominantTriadVoiced = toVoiced(vSym, "V", vCand);
        dominantSeventhVoiced = toVoiced(v7Sym, "V7", v7Cand);
      }
      continue;
    }
    seen.add(baseRoman);

    const triadSymbol = romanToChordSymbol(baseRoman, key);
    const seventhRoman = getSeventhRoman(baseRoman, key.mode);
    const seventhSymbol = romanToChordSymbol(seventhRoman, key);

    const bass = ascendingBassForDegree(triadSymbol, tonicBass);
    const triadCand = pickCandidate(triadSymbol, policy, bass, prevTriad);
    const seventhCand = pickCandidate(seventhSymbol, policy, bass, prevSeventh);

    const triadVoiced = toVoiced(triadSymbol, baseRoman, triadCand);
    const seventhVoiced = toVoiced(seventhSymbol, seventhRoman, seventhCand);

    if (baseRoman === "V") {
      dominantTriadVoiced = triadVoiced;
      dominantSeventhVoiced = seventhVoiced;
    }

    prevTriad = triadVoiced;
    prevSeventh = seventhVoiced;

    entries.push({
      degree: baseRoman,
      triad: triadSymbol,
      seventh: seventhSymbol,
      triadNotes: triadVoiced.allNotes,
      seventhNotes: seventhVoiced.allNotes,
    });
  }

  // 8th column: High-octave Tonic resolved from V -> I (or V -> i)
  const tonicRoman = key.mode === "major" ? "I" : "i";
  const tonicSeventhRoman = getSeventhRoman(tonicRoman, key.mode);
  const tonicSymbol = romanToChordSymbol(tonicRoman, key);
  const tonicSeventhSymbol = romanToChordSymbol(tonicSeventhRoman, key);

  const highTonicBass = tonicBass + 12;
  const firstTriadNotes = entries[0]?.triadNotes ?? [];
  const firstSeventhNotes = entries[0]?.seventhNotes ?? [];

  if (!dominantTriadVoiced) {
    const vSym = romanToChordSymbol("V", key);
    const vBass = ascendingBassForDegree(vSym, tonicBass);
    dominantTriadVoiced = toVoiced(vSym, "V", pickCandidate(vSym, policy, vBass, prevTriad));
  }
  if (!dominantSeventhVoiced) {
    const v7Sym = romanToChordSymbol("V7", key);
    const v7Bass = ascendingBassForDegree(v7Sym, tonicBass);
    dominantSeventhVoiced = toVoiced(v7Sym, "V7", pickCandidate(v7Sym, policy, v7Bass, prevSeventh));
  }

  const resolvedTriadCand = pickCandidate(
    tonicSymbol,
    policy,
    highTonicBass,
    dominantTriadVoiced,
    firstTriadNotes,
    true
  );
  const resolvedSeventhCand = pickCandidate(
    tonicSeventhSymbol,
    policy,
    highTonicBass,
    dominantSeventhVoiced,
    firstSeventhNotes,
    true
  );

  const resolvedTriad = toVoiced(tonicSymbol, tonicRoman, resolvedTriadCand);
  const resolvedSeventh = toVoiced(tonicSeventhSymbol, tonicSeventhRoman, resolvedSeventhCand);

  entries.push({
    degree: key.mode === "major" ? "I (V→I)" : "i (V→i)",
    triad: tonicSymbol,
    seventh: tonicSeventhSymbol,
    triadNotes: resolvedTriad.allNotes,
    seventhNotes: resolvedSeventh.allNotes,
    cadenceTriadPair: [dominantTriadVoiced.allNotes, resolvedTriad.allNotes],
    cadenceSeventhPair: [dominantSeventhVoiced.allNotes, resolvedSeventh.allNotes],
  });

  return entries;
}
