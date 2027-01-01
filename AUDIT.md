# MIDI Forge playback audit

2027-01-01 · Baseline `2206ff5` with the motif port from `0b78d7b`

## What changed musically

The original demo used the motif bank, but a global phrase reset could interrupt a
section's statement. For example, the default 80s seed played MIDI pitches
`69 73 71 74` in A and `69 73 71 69` at the start of the Outro. The fourth note
restarted the theme. Wrapping each transposed note independently also turned some
rising intervals into drops. These were audible differences in the lead data even
when the timeline labeled the sections correctly.

I compared string seeds `audit-0` through `audit-99` in each genre at default mood
and duration. Each cell shows baseline → revised. Opening checks use the first
four lead pitches by onset inside the actual section, independent of the UI labels.

| Check, per 100 songs | 80s | Lounge Jazz | Aerobics |
|---|---:|---:|---:|
| Return opening differs from A | 22 → 0 | 15 → 0 | 14 → 0 |
| Outro opening differs from A | 15 → 0 | 17 → 0 | 13 → 0 |
| A' changes any interval direction from A | 64 → 0 | 66 → 0 | 100 → 0 |
| Distinct onset sequences among first 16 lead notes | 1 → 61 | 1 → 70 | 1 → 55 |
| Lead intervals over seven semitones | 29.2% → 0.4% | 29.2% → 0.7% | 25.9% → 8.8% |
| Songs with notes extending beyond the timeline | 94 → 0 | 91 → 0 | 98 → 0 |

All five motif shapes occurred in each genre. The revised first 32 lead pitches
gave 98, 100 and 100 distinct sequences respectively. Fewer than 1% of sliding
eight-note windows in each genre repeated their first four pitches immediately.
These measures separate theme reuse, seed variety and short loops. They cannot
establish how enjoyable a full song sounds.

- The original lead played only at grid positions 2 and 6 of 8. In Aerobics those
  contour entries were identical. The revised lead moves through the full contour
  over sustained accompaniment, with two attacks per chord and seeded syncopation.
  The same rhythm returns with the motif. Downbeat filler favors nearby chord tones.
- Section starts snap to two-chord cycles when there is room. A section's own
  lead counter controls statements. A' shifts the entire shape in one register.
  Variation quotes the last three notes of A'. Bass octave placement works for
  five-note and seven-note scales. Different chord profile preferences no longer
  share a cached timeline.
- Drum patterns now span the chord. The old ghost-hit conditions were mutually
  exclusive, and chord changes never coincided with a percussion step. The preview
  uses falling kicks and noise bursts in place of extra pitched square waves.
- The grid uses the BPM stored in the file. Phrase count includes the last started
  phrase. A final tonic bass sustains to the requested end. The writer releases
  a key before a same-tick retrigger.

A second sweep used `sample-0` through `sample-149` in all three genres and moods
(1,350 songs). There were no incomplete marked statements, mismatched Return or
Outro openings, overlapping notes on the same role and pitch, or notes shorter
than 20 ms. Explicit API lengths shorter than seven two-chord cycles can still
truncate a section. The demo only generates full-length songs.

## Browser and timeline

The [deployed demo](https://avioweave.github.io/midi-forge/) returned HTTP 200.
The baseline bundle matched the checked-in file. Playwright ran headless Chromium
161, exercised Random seed, Generate & play, Stop and Download .mid across all three
presets, and reported no console or uncaught JavaScript errors. At 375 px the old
timeline clipped text and its padded flex items shifted section boundaries.

The rebuilt demo was served over HTTP before push. The browser test observes
actual Web Audio start times, oscillator pitches and nonzero output. It checks
section and motif-note geometry against the playhead at 375 and 1280 px, download
note counts, and Stop during audio startup. The note bars use the generator's
`motifRole` marks. In a separate full 120-second run of Aerobics seed `audit-124`,
the displayed section and presence of a motif label matched the song at all 7,284
sampled playback frames through the end.

## Files and playback

I downloaded the default `midi-forge-demo` seed through Chromium. Mido 1.3.3
read the five SMF format 1 tracks at 480 ticks per quarter. Each program,
channel, note number, velocity, onset and release matched the browser song
within MIDI tick rounding. Every track ended and every note was released.
The automated tests use a second parser, `midi-file`.

| Revised download | BPM | Note pairs | MIDI duration |
|---|---:|---:|---:|
| 80s | 131 | 965 | 207.9999 s |
| Lounge Jazz | 96 | 535 | 220.0000 s |
| Aerobics | 144 | 1,183 | 178.0001 s |

FluidSynth 2.4.8 rendered the baseline and revised downloads through TimGM6mb
at 22,050 Hz. All seven sections of each render had nonzero RMS and peaks below
16-bit clipping. The player added release tails after the final MIDI event.
The headless host logged PipeWire/GLib initialization warnings. File rendering
completed successfully. This checked synthesized samples without physical speakers.

## Assets and listening

No external assets are required for the current Web Audio preview or MIDI export.
An exact General MIDI preview in the browser would need a selected, redistributable
instrument bank and a sample player. TimGM6mb was used locally only. No soundfont
or rendered music is bundled. Matching the intended Airwaves sound by ear still
needs a reference render or the target playback bank and a listener's assessment.
The five shared motifs and four progression profiles intentionally recur across seeds.

## Reproduce

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm typecheck
pnpm run build:demo
pnpm exec playwright install chromium
pnpm run test:demo
pnpm run test:demo https://avioweave.github.io/midi-forge/
# With a downloaded MIDI file and a locally installed GM soundfont
fluidsynth -ni -F preview.wav -r 22050 /usr/share/sounds/sf2/TimGM6mb.sf2 song.mid
```
