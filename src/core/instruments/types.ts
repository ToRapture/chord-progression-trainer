export type InstrumentPresetId = "piano" | "strings" | "guitar" | "pad" | "electric_piano";

export type Articulation =
  | "block"
  | "arpeggio_up"
  | "arpeggio_down"
  | "strum_down"
  | "pop_groove"
  | "sustain";

export interface InstrumentEvent {
  time: number;
  duration: number;
  instrument: InstrumentPresetId;
  notes: number[];
  velocity: number;
  articulation: Articulation;
}
