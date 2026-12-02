import { VoicedChord } from "../voicing/types";
import { InstrumentEvent, InstrumentPresetId, Articulation } from "../instruments/types";
import { PlaybackOptions, DEFAULT_PLAYBACK_OPTIONS } from "./types";

export type TextureStyle =
  | "block"
  | "arpeggio_up"
  | "arpeggio_down"
  | "pop_groove"
  | "strum_down";

export function scheduleVoicedChords(
  voicedChords: VoicedChord[],
  options: Partial<PlaybackOptions> = {},
  presetId: InstrumentPresetId = "piano",
  articulation: Articulation = "block"
): InstrumentEvent[] {
  const opts: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS, ...options };
  const secondsPerBeat = 60 / opts.tempo;
  const secondsPerChord = secondsPerBeat * opts.beatsPerChord;

  return voicedChords.map((vc, i) => ({
    time: i * secondsPerChord,
    duration: secondsPerChord * 0.96,
    instrument: presetId,
    notes: vc.allNotes,
    velocity: 0.72,
    articulation,
  }));
}

export function scheduleArpeggio(
  voicedChords: VoicedChord[],
  options: Partial<PlaybackOptions> = {},
  presetId: InstrumentPresetId = "piano",
  direction: "up" | "down" = "up"
): InstrumentEvent[] {
  const opts: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS, ...options };
  const secondsPerBeat = 60 / opts.tempo;
  const secondsPerChord = secondsPerBeat * opts.beatsPerChord;
  const delayBetweenNotes = Math.min(0.14, (secondsPerChord * 0.6) / 4);

  const events: InstrumentEvent[] = [];

  for (let i = 0; i < voicedChords.length; i++) {
    const vc = voicedChords[i]!;
    const sortedNotes =
      direction === "up"
        ? [...vc.allNotes].sort((a, b) => a - b)
        : [...vc.allNotes].sort((a, b) => b - a);

    for (let j = 0; j < sortedNotes.length; j++) {
      events.push({
        time: i * secondsPerChord + j * delayBetweenNotes,
        duration: Math.max(0.25, secondsPerChord - j * delayBetweenNotes - 0.04),
        instrument: presetId,
        notes: [sortedNotes[j]!],
        velocity: j === 0 ? 0.72 : 0.62,
        articulation: direction === "up" ? "arpeggio_up" : "arpeggio_down",
      });
    }
  }

  return events;
}

export function scheduleStrum(
  voicedChords: VoicedChord[],
  options: Partial<PlaybackOptions> = {},
  presetId: InstrumentPresetId = "piano"
): InstrumentEvent[] {
  const opts: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS, ...options };
  const secondsPerBeat = 60 / opts.tempo;
  const secondsPerChord = secondsPerBeat * opts.beatsPerChord;
  const delayBetweenNotes = 0.03;

  const events: InstrumentEvent[] = [];

  for (let i = 0; i < voicedChords.length; i++) {
    const vc = voicedChords[i]!;
    const sortedNotes = [...vc.allNotes].sort((a, b) => a - b);

    for (let j = 0; j < sortedNotes.length; j++) {
      events.push({
        time: i * secondsPerChord + j * delayBetweenNotes,
        duration: secondsPerChord * 0.85,
        instrument: presetId,
        notes: [sortedNotes[j]!],
        velocity: 0.6,
        articulation: "strum_down",
      });
    }
  }

  return events;
}

export function schedulePopGroove(
  voicedChords: VoicedChord[],
  options: Partial<PlaybackOptions> = {},
  presetId: InstrumentPresetId = "piano"
): InstrumentEvent[] {
  const opts: PlaybackOptions = { ...DEFAULT_PLAYBACK_OPTIONS, ...options };
  const secondsPerBeat = 60 / opts.tempo;
  const secondsPerChord = secondsPerBeat * opts.beatsPerChord;
  const events: InstrumentEvent[] = [];

  for (let i = 0; i < voicedChords.length; i++) {
    const vc = voicedChords[i]!;
    const baseTime = i * secondsPerChord;
    const upper = vc.upperVoices.length > 0 ? vc.upperVoices : vc.allNotes;

    // Beat 1: Bass + Upper Chord
    events.push({
      time: baseTime,
      duration: secondsPerBeat * 1.45,
      instrument: presetId,
      notes: [vc.bass],
      velocity: 0.76,
      articulation: "pop_groove",
    });
    events.push({
      time: baseTime,
      duration: secondsPerBeat * 1.1,
      instrument: presetId,
      notes: upper,
      velocity: 0.66,
      articulation: "pop_groove",
    });

    // Beat 2.5 (syncopated push): Upper Chord
    if (opts.beatsPerChord >= 3) {
      events.push({
        time: baseTime + secondsPerBeat * 1.5,
        duration: secondsPerBeat * 0.9,
        instrument: presetId,
        notes: upper,
        velocity: 0.56,
        articulation: "pop_groove",
      });
    }

    // Beat 3.5: Bass anticipation + Beat 4: Upper Chord
    if (opts.beatsPerChord >= 4) {
      events.push({
        time: baseTime + secondsPerBeat * 2.5,
        duration: secondsPerBeat * 1.35,
        instrument: presetId,
        notes: [vc.bass],
        velocity: 0.68,
        articulation: "pop_groove",
      });
      events.push({
        time: baseTime + secondsPerBeat * 3.0,
        duration: secondsPerBeat * 0.9,
        instrument: presetId,
        notes: upper,
        velocity: 0.6,
        articulation: "pop_groove",
      });
    }
  }

  return events;
}

export function scheduleByTexture(
  voicedChords: VoicedChord[],
  options: Partial<PlaybackOptions> = {},
  presetId: InstrumentPresetId = "piano",
  texture: TextureStyle = "block"
): InstrumentEvent[] {
  switch (texture) {
    case "arpeggio_up":
      return scheduleArpeggio(voicedChords, options, presetId, "up");
    case "arpeggio_down":
      return scheduleArpeggio(voicedChords, options, presetId, "down");
    case "pop_groove":
      return schedulePopGroove(voicedChords, options, presetId);
    case "strum_down":
      return scheduleStrum(voicedChords, options, presetId);
    case "block":
    default:
      return scheduleVoicedChords(voicedChords, options, presetId, "block");
  }
}

export function getTotalDuration(events: InstrumentEvent[]): number {
  if (events.length === 0) return 0;
  return Math.max(...events.map((e) => e.time + e.duration));
}
