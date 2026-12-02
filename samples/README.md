# Bundled Studio Instrument Samples

This directory contains locally bundled, studio-processed MP3 samples for `piano`, `guitar`, `strings`, and `electric_piano` so playback works offline with zero external CDN dependencies and consistent register loudness.

## `piano/` — Salamander Grand Piano (Yamaha C5)
- **Source**: Salamander Grand Piano V3 (Alexander Holm, CC-BY 3.0), sourced via Tone.js Audio.
- **Coverage**: 18 samples every 3 semitones from `A1` (MIDI 33) to `C6` (MIDI 84).
- **Offline Mastering**: Leading silence trimmed, 4.2s natural decay with smooth sine fade-out, subtle clarity EQ (`HPF 38 Hz`, `-1.2 dB @ 250 Hz`), and initial-RMS / peak-capped loudness normalization (`-17 dBFS` target RMS, `-2 dBFS` peak ceiling).

## `guitar/` — Clean Electric Guitar (Neck Pickup Voicing)
- **Source**: Clean Electric Guitar samples, sourced via `nbrosowsky/tonejs-instruments` (`guitar-electric`).
- **Coverage**: 17 samples covering `C#2` (MIDI 37) to `C6` (MIDI 84).
- **Offline Mastering**: Leading silence trimmed, 4.2s natural sustain with smooth sine fade-out, neck-pickup & 12" cab EQ (`HPF 72 Hz`, `-1.2 dB @ 220 Hz`, `+1.6 dB @ 440 Hz`, `-1.6 dB @ 1.8 kHz`, `-1.5 dB @ 3.2 kHz`, `LPF 4.8 kHz`), and initial-RMS / peak-capped loudness normalization (`-17 dBFS` target RMS, `-2 dBFS` peak ceiling).

## `strings/` — VSCO-2-CE Orchestral String Ensemble
- **Source**: Versilian Studios Chamber Orchestra 2 Community Edition (CC0 Public Domain), orchestrated across Cello Section (`C2–F3`), Viola Section (`G3–F4`), and Violin Section (`A4–D6`).
- **Coverage**: 16 samples from `C2` (MIDI 36) to `D6` (MIDI 86).
- **Offline Mastering**: Leading silence trimmed with 15ms bow-in fade, 5.0s sustain with smooth 1.0s fade-out, orchestral warmth/clarity EQ (`HPF 45 Hz`, `-1.0 dB @ 240 Hz`, `-1.2 dB @ 2.4 kHz`, `LPF 9.5 kHz`), and sustained-body RMS normalization (`0.5s–2.0s` window).

## `electric_piano/` — jRhodes3d (1977 Fender Rhodes Mark I Stage 73)
- **Source**: Jeff Learman's `jRhodes3d` stereo `_2-ST` warm velocity layer (CC-BY-SA).
- **Coverage**: 12 samples from `B1` (MIDI 35) to `D6` (MIDI 86).
- **Offline Mastering**: Leading silence trimmed, 4.2s natural tine/bell decay with smooth fade-out, warm Rhodes EQ (`HPF 42 Hz`, `-1.2 dB @ 240 Hz`, `-1.8 dB @ 4.5 kHz` high-shelf, `LPF 9.2 kHz`), and initial-RMS / peak-capped loudness normalization.
