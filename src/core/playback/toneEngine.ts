import { InstrumentEvent, InstrumentPresetId } from "../instruments/types";
import * as synth from "./synthEngine";

export type { ScheduledNote, PlayScheduledOptions } from "./synthEngine";
export { midiToFreq, playScheduledNotes, startDrone, stopDrone, setSynthPreset, getSynthPreset } from "./synthEngine";

let currentTempo = 72;

export async function initAudio(): Promise<void> {
  await synth.initAudio();
}

export async function playEvents(events: InstrumentEvent[], presetId: InstrumentPresetId): Promise<void> {
  await synth.playEvents(events, presetId);
}

export async function playChord(
  notes: number[],
  duration: number,
  presetId: InstrumentPresetId,
  velocity = 0.72
): Promise<void> {
  await synth.playChord(notes, duration, presetId, velocity);
}

export function scheduleEvents(events: InstrumentEvent[], presetId: InstrumentPresetId): void {
  void synth.playEvents(events, presetId);
}

export function startTransport(): void {
  // No-op: Web Audio synth schedules directly on AudioContext.currentTime
}

export function stop(): void {
  synth.stop();
}

export function setTempo(bpm: number): void {
  currentTempo = bpm;
}

export function getTempo(): number {
  return currentTempo;
}

export function dispose(): void {
  synth.dispose();
}

export function getUserMediaInit(): void {
  void initAudio();
}
