import * as Tonal from "tonal";
import { VoicingCandidate, VoicingPolicy, MidiNote } from "./types";
import { ChordSymbol, PitchClass } from "../harmony/types";
import { getChordPitchClasses } from "./pitchUtils";

function uniquePitchClassesByChroma(pcs: PitchClass[]): PitchClass[] {
  const seen = new Set<number>();
  const result: PitchClass[] = [];
  for (const pc of pcs) {
    const chroma = Tonal.Note.chroma(pc);
    if (chroma === undefined || seen.has(chroma)) continue;
    seen.add(chroma);
    result.push(pc);
  }
  return result;
}

function rotations<T>(arr: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i++) {
    out.push([...arr.slice(i), ...arr.slice(0, i)]);
  }
  return out;
}

function buildAscendingUpperVoices(
  pcs: PitchClass[],
  startOctave: number,
  bass: MidiNote,
  upperRange: [MidiNote, MidiNote]
): MidiNote[] | null {
  if (pcs.length === 0) return null;
  const upper: MidiNote[] = [];

  for (let i = 0; i < pcs.length; i++) {
    const chroma = Tonal.Note.chroma(pcs[i]!);
    if (chroma === undefined) return null;

    let midi = (startOctave + 1) * 12 + chroma;
    if (i === 0) {
      while (midi <= bass + 4) {
        midi += 12;
      }
    } else {
      while (midi <= upper[upper.length - 1]!) {
        midi += 12;
      }
    }

    if (midi < upperRange[0] || midi > upperRange[1]) {
      return null;
    }
    upper.push(midi);
  }

  return upper;
}

function addCandidateUnique(
  candidates: VoicingCandidate[],
  bass: MidiNote,
  upperVoices: MidiNote[]
): void {
  const exists = candidates.some(
    (c) =>
      c.bass === bass &&
      c.upperVoices.length === upperVoices.length &&
      c.upperVoices.every((v, idx) => v === upperVoices[idx])
  );
  if (!exists) {
    candidates.push({ bass, upperVoices });
  }
}

function getBassMidis(pc: PitchClass, bassRange: [MidiNote, MidiNote]): MidiNote[] {
  const chroma = Tonal.Note.chroma(pc);
  if (chroma === undefined) return [];
  const res: MidiNote[] = [];
  for (let midi = bassRange[0]; midi <= bassRange[1]; midi++) {
    if (midi % 12 === chroma) {
      res.push(midi);
    }
  }
  return res;
}

function generateForBass(
  bass: MidiNote,
  upperToneSets: PitchClass[][],
  policy: VoicingPolicy,
  candidates: VoicingCandidate[]
): void {
  for (const toneSet of upperToneSets) {
    const rots = rotations(toneSet);
    for (const rot of rots) {
      // Pad or trim to policy.upperVoiceCount
      const targetPcs: PitchClass[] = [];
      for (let i = 0; i < policy.upperVoiceCount; i++) {
        targetPcs.push(rot[i % rot.length]!);
      }

      for (const oct of [3, 4, 5]) {
        const upper = buildAscendingUpperVoices(targetPcs, oct, bass, policy.upperRange);
        if (upper) {
          addCandidateUnique(candidates, bass, upper);
        }
      }
    }
  }
}

export function generateCandidates(
  chordSymbol: ChordSymbol,
  policy: VoicingPolicy
): VoicingCandidate[] {
  const pitchClasses = uniquePitchClassesByChroma(getChordPitchClasses(chordSymbol));
  if (pitchClasses.length === 0) return [];

  const candidates: VoicingCandidate[] = [];
  const root = pitchClasses[0]!;
  const bassMidis = getBassMidis(root, policy.bassRange);

  const upperToneSets: PitchClass[][] = [];
  if (pitchClasses.length <= 3) {
    upperToneSets.push(pitchClasses);
  } else {
    // 4+ note chord (e.g., 7th chord):
    // 1) Rootless upper structure [3, 5, 7] over root bass
    // 2) Shell + root [R, 3, 7] (omit 5th)
    const rootless = pitchClasses.slice(1, 4);
    if (rootless.length >= 3) upperToneSets.push(rootless);
    const shellWithRoot = [pitchClasses[0]!, pitchClasses[1]!, pitchClasses[3]!];
    upperToneSets.push(shellWithRoot);
  }

  for (const bass of bassMidis) {
    generateForBass(bass, upperToneSets, policy, candidates);
  }

  if (!policy.allowExtensions) {
    return candidates.filter((c) => c.upperVoices.length <= 4);
  }

  return candidates;
}

export function generateCandidatesWithInversions(
  chordSymbol: ChordSymbol,
  policy: VoicingPolicy
): VoicingCandidate[] {
  if (!policy.allowInversions) {
    return generateCandidates(chordSymbol, policy);
  }

  const pitchClasses = uniquePitchClassesByChroma(getChordPitchClasses(chordSymbol));
  if (pitchClasses.length < 3) return generateCandidates(chordSymbol, policy);

  const candidates = generateCandidates(chordSymbol, policy);

  for (let inv = 1; inv < pitchClasses.length; inv++) {
    const bassPC = pitchClasses[inv]!;
    const bassMidis = getBassMidis(bassPC, policy.bassRange);

    const upperToneSets: PitchClass[][] = [];
    if (pitchClasses.length === 3) {
      upperToneSets.push(pitchClasses);
    } else {
      // Ensure 3rd and 7th (plus root if not in bass) are represented
      const remaining = pitchClasses.filter((_, idx) => idx !== inv);
      if (remaining.length >= 3) {
        upperToneSets.push(remaining.slice(0, 3));
      }
      const shellWithRoot = [pitchClasses[0]!, pitchClasses[1]!, pitchClasses[3]!];
      upperToneSets.push(shellWithRoot);
    }

    for (const bass of bassMidis) {
      generateForBass(bass, upperToneSets, policy, candidates);
    }
  }

  return candidates;
}
