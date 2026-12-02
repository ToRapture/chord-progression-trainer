import { VoicedChord, VoicingCandidate, VoicingPolicy, MidiNote } from "./types";
import { getChordPitchClasses } from "./pitchUtils";
import * as Tonal from "tonal";

function hasPitchClass(midis: MidiNote[], pc: string | undefined): boolean {
  if (!pc) return false;
  const targetChroma = Tonal.Note.chroma(pc);
  if (targetChroma === undefined) return false;
  return midis.some((m) => m % 12 === targetChroma);
}

export function scoreVoicingCandidate(
  previous: VoicedChord | null,
  candidate: VoicingCandidate,
  policy: VoicingPolicy,
  chordSymbol: string
): number {
  let score = 0;

  if (previous) {
    const totalMovement = totalUpperVoiceMovement(previous.upperVoices, candidate.upperVoices);
    score += totalMovement * 1.0;

    const leapPenalty = largeLeapPenalty(previous.upperVoices, candidate.upperVoices, policy.maxUpperVoiceLeap);
    score += leapPenalty * 2.0;

    // Gentle bass smoothness preference
    const bassLeap = Math.abs(candidate.bass - previous.bass);
    if (bassLeap > 7) {
      score += (bassLeap - 7) * 0.4;
    }

    // Reward keeping common tones in the exact same MIDI register
    const commonExact = candidate.upperVoices.filter((v) => previous.upperVoices.includes(v)).length;
    score -= commonExact * 0.8;
  } else {
    // When starting a progression, prefer a balanced middle-register voicing:
    // bass around G2 (43) and upper center around F#4 (66)
    score += Math.abs(candidate.bass - 43) * 0.15;
    const avgUpper =
      candidate.upperVoices.reduce((sum, v) => sum + v, 0) /
      Math.max(1, candidate.upperVoices.length);
    score += Math.abs(avgUpper - 66) * 0.2;
  }

  score += rangePenalty(candidate, policy) * 3.0;
  score += muddyLowIntervalPenalty(candidate) * 3.0;
  score += missingThirdPenalty(candidate, chordSymbol) * 5.0;
  score += missingSeventhPenalty(candidate, chordSymbol) * 4.0;
  score += badBassPenalty(candidate, policy, chordSymbol) * 4.0;
  score += duplicateUpperNotePenalty(candidate) * 8.0;

  return score;
}

function totalUpperVoiceMovement(
  previousUpper: MidiNote[],
  candidateUpper: MidiNote[]
): number {
  const minLen = Math.min(previousUpper.length, candidateUpper.length);
  let total = 0;
  for (let i = 0; i < minLen; i++) {
    total += Math.abs(candidateUpper[i]! - previousUpper[i]!);
  }
  return total;
}

function largeLeapPenalty(
  previousUpper: MidiNote[],
  candidateUpper: MidiNote[],
  maxLeap: number
): number {
  let penalty = 0;
  const minLen = Math.min(previousUpper.length, candidateUpper.length);
  for (let i = 0; i < minLen; i++) {
    const leap = Math.abs(candidateUpper[i]! - previousUpper[i]!);
    if (leap > maxLeap) {
      penalty += leap - maxLeap;
    }
  }
  return penalty;
}

function rangePenalty(candidate: VoicingCandidate, policy: VoicingPolicy): number {
  let penalty = 0;

  if (candidate.bass < policy.bassRange[0]) {
    penalty += policy.bassRange[0] - candidate.bass;
  }
  if (candidate.bass > policy.bassRange[1]) {
    penalty += candidate.bass - policy.bassRange[1];
  }

  for (const v of candidate.upperVoices) {
    if (v < policy.upperRange[0]) {
      penalty += policy.upperRange[0] - v;
    }
    if (v > policy.upperRange[1]) {
      penalty += v - policy.upperRange[1];
    }
    if (v <= candidate.bass) {
      penalty += 6;
    }
  }

  return penalty;
}

function muddyLowIntervalPenalty(candidate: VoicingCandidate): number {
  let penalty = 0;

  const lowVoices = [candidate.bass, ...candidate.upperVoices].filter(
    (v) => v <= 48
  );

  for (let i = 0; i < lowVoices.length; i++) {
    for (let j = i + 1; j < lowVoices.length; j++) {
      const interval = Math.abs(lowVoices[j]! - lowVoices[i]!);
      if (interval >= 1 && interval <= 4 && lowVoices[i]! <= 42) {
        penalty += 1;
      }
    }
  }

  return penalty;
}

function missingThirdPenalty(
  candidate: VoicingCandidate,
  chordSymbol: string
): number {
  const pitchClasses = getChordPitchClasses(chordSymbol);
  if (pitchClasses.length < 2) return 0;

  const thirdPC = pitchClasses[1];
  const allMidi = [candidate.bass, ...candidate.upperVoices];
  return hasPitchClass(allMidi, thirdPC) ? 0 : 1;
}

function missingSeventhPenalty(
  candidate: VoicingCandidate,
  chordSymbol: string
): number {
  const pitchClasses = getChordPitchClasses(chordSymbol);
  if (pitchClasses.length < 4) return 0;

  const seventhPC = pitchClasses[3];
  const allMidi = [candidate.bass, ...candidate.upperVoices];
  return hasPitchClass(allMidi, seventhPC) ? 0 : 1;
}

function duplicateUpperNotePenalty(candidate: VoicingCandidate): number {
  const unique = new Set(candidate.upperVoices);
  return candidate.upperVoices.length - unique.size;
}

function badBassPenalty(
  candidate: VoicingCandidate,
  policy: VoicingPolicy,
  chordSymbol: string
): number {
  if (!policy.preferRootBass) return 0;

  const pitchClasses = getChordPitchClasses(chordSymbol);
  if (pitchClasses.length === 0) return 0;

  const rootPC = pitchClasses[0];
  return hasPitchClass([candidate.bass], rootPC) ? 0 : 1;
}

export function keepCommonTones(
  previousUpper: MidiNote[],
  candidateUpper: MidiNote[]
): boolean {
  const prevChromas = new Set(previousUpper.map((m) => m % 12));
  return candidateUpper.some((m) => prevChromas.has(m % 12));
}
