import { VoicingPolicy } from "./types";

export const PIANO: VoicingPolicy = {
  id: "piano",
  name: "Piano",
  bassRange: [36, 55],
  upperRange: [55, 79],
  upperVoiceCount: 3,
  preferRootBass: true,
  allowInversions: false,
  allowOmitFifth: false,
  allowExtensions: false,
  smoothVoiceLeading: true,
  maxUpperVoiceLeap: 5,
};

export function getPreset(id: string, allowInversions = false): VoicingPolicy {
  return allowInversions ? { ...PIANO, allowInversions: true, preferRootBass: false } : PIANO;
}
