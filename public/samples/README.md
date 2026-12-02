# Bundled Studio Instrument Samples

This directory contains locally bundled, studio-processed MP3 samples for `piano` and `guitar` so playback works offline with zero external CDN dependencies and consistent register loudness.

## `piano/` — Salamander Grand Piano (Yamaha C5)
- **Source**: Salamander Grand Piano V3 (Alexander Holm, CC-BY 3.0), sourced via Tone.js Audio.
- **Coverage**: 18 samples every 3 semitones from `A1` (MIDI 33) to `C6` (MIDI 84).
- **Offline Mastering**: Leading silence trimmed, 4.2s natural decay with smooth sine fade-out, subtle clarity EQ (`HPF 38 Hz`, `-1.2 dB @ 250 Hz`), and initial-RMS / peak-capped loudness normalization (`-17 dBFS` target RMS, `-2 dBFS` peak ceiling).

## `guitar/` — University of Iowa Acoustic Guitar
- **Source**: University of Iowa Electronic Music Studios Acoustic Guitar samples, sourced via `nbrosowsky/tonejs-instruments`.
- **Coverage**: 19 samples every 2 semitones from `D2` (MIDI 38) to `D5` (MIDI 74).
- **Offline Mastering**: Leading silence trimmed, 4.0s natural sustain with smooth sine fade-out, acoustic body/presence EQ (`HPF 68 Hz`, `-1.8 dB @ 220 Hz`, `+0.8 dB @ 3.2 kHz`, `LPF 10.5 kHz`), and initial-RMS / peak-capped loudness normalization (`-17.5 dBFS` target RMS, `-2 dBFS` peak ceiling).
