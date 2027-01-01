# AvioWeave MIDI Forge

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


Seed-driven, genre-extensible procedural instrumental generator for AvioWeave radio stations —
ported out of [Kognabo](https://radio.kognabo.com)'s `bworlds` project (an older, unrelated-to-
AvioWeave game world simulator), where this logic drove in-world ambient music tied to tile
position. Feeds [Airwaves](https://github.com/avioweave/airwaves)' instrumental beds directly.
Part of the [AvioWeave](https://github.com/avioweave) family.

[Open the live demo](https://avioweave.github.io/midi-forge/) · [Playback and MIDI audit](AUDIT.md)

The generator returns a deterministic arrangement with four instrument roles and seven sections.
The exported file is Standard MIDI format 1, with a tempo track and one track per role.
The same inputs reproduce the same notes within a version. The arrangement and timing fixes
described in the audit change the output for existing seeds compared with `2206ff5`.

## Quick start

```bash
pnpm install
pnpm test
pnpm typecheck
```

```ts
import { generateSong } from './src/generator.ts';
import { songToMidiBytes } from './src/midi-export.ts';

const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });
const midiBytes = songToMidiBytes(song);
// write midiBytes to a .mid file, or feed it straight into a playback engine
```

## Live demo

On [GitHub Pages](https://avioweave.github.io/midi-forge/), enter a seed or click **Random seed**,
choose **80s**, **Lounge Jazz** or **Aerobics**, then click **Generate & play**. The demo trims
the seed and uses `midi-forge-demo` for a blank field. A typed `42` is the string seed `"42"`.
**Stop** resets the playhead. **Download .mid** saves the last generated song, even if you have
since edited the controls. Generate again to hear or download those edits.

The preview uses Web Audio oscillators and short noise bursts. A MIDI player with a General
MIDI soundfont supplies the actual instrument patches. The browser uses the default bright mood
and seeded duration. Mood and length overrides are available through the TypeScript API.

The colored blocks show section lengths. The narrow bars below them show individual lead
notes that state the motif, using their actual start times and durations. The current section
appears below the playhead, with a motif label only while a marked note is sounding.

| Section | What to listen for |
|---|---|
| Intro | Genre contour over the chord progression |
| A | Four-note theme |
| A' | Same contour shifted to a prominent non-tonic degree of the harmonic plan |
| B | First three notes of A |
| Variation | Last three notes of A' |
| Return and Outro | Original four pitches in the original register |

Edit `docs-src/main.ts` and `docs/index.html`, then rebuild and check the bundled demo.
Commit `docs/bundle.js` and its source map together with source changes.

```bash
pnpm run build:demo
pnpm exec playwright install chromium
pnpm run test:demo     # serves docs/ on a temporary loopback port
pnpm run test:demo https://avioweave.github.io/midi-forge/
```

## Source and what was ported

The reference implementation lives in the bworlds web app. Paths below are relative to its
source tree. The right column describes the adaptations for MIDI Forge.

| Ported from (bworlds) | Ported to (here) | Fidelity |
|---|---|---|
| `packages/foundation/src/hash/*.ts` (FNV-1a hash core) | `src/hash/seed.ts` | **Verbatim.** Same `hash2DWithSeed`/`registerHashLabel`/`appendHashSeedLabel`/`appendHashSeedPart` algorithm, byte-for-byte (confirmed against the real `mixHashNumber`/`mixHashCharacter`/`FNV_PRIME`/`HASH_PART_SEPARATOR` source, not reconstructed from memory). Added `deriveSeed()` to turn a plain seed (number or string) into the two-integer pair the hash function expects — see "Old vs new API" below. |
| `procedural-music-modes.ts` | `src/music/modes.ts` | Verbatim (plain data, no world coupling). |
| `procedural-music-scale.ts` | `src/music/scale.ts` | Verbatim (already generic). |
| `procedural-music-phrase-structure.ts` | `src/music/phrase-structure.ts` | Verbatim (already generic). |
| `procedural-music-rhythm-grid.ts` | `src/music/rhythm-grid.ts` | Verbatim (already generic). |
| `procedural-music-chord-progression.ts` | `src/music/chord-progression.ts` | Algorithm verbatim; `{themeId, clusterX, clusterY}` → `{genreId, seed}`. |
| `procedural-music-chord-timeline.ts` | `src/music/chord-timeline.ts` | Same parameter swap. |
| `procedural-music-harmonic-plan.ts` | `src/music/harmonic-plan.ts` | Same parameter swap. |
| `procedural-music-theme-motif.ts` (`SHARED_MOTIF_PATTERNS` bank + hash pick) | `src/music/motif.ts` | Motif generation ported; tile/context-band adaptation (`adaptMotifForContext`) dropped — see "Melodic fidelity, round two". |
| `procedural-music-song-motif.ts` (statement/variation/fragment/return placement, chord-aware transposition, prominence dynamics) | `src/music/motif-application.ts` + `src/generator.ts`'s step loop | Adapted to a rhythm grid with section-relative statements and register-preserving transposition — see "Melodic fidelity, round two". |
| `procedural-music-percussion.ts` (groove mechanics) | `src/music/percussion.ts` | Groove mechanics (hash-driven pattern pick, cadence-aware fills, ghost hit, cymbal swell, chord-change kick reinforcement) kept. Per-*region* pattern sets (forest/town/generic) generalized into per-*groove-density* pattern sets — see "left behind". |
| `procedural-music-percussion-voices.ts` | `src/music/percussion-voices.ts` | MIDI-relevant fields (id, family, GM note, pitch offset, velocity/duration shaping) kept; Web-Audio-only timbre fields dropped (not needed for a GM export). |
| `general-midi.ts` | `src/music/general-midi.ts` | Verbatim (the full GM program table + per-role defaults). |
| `general-midi-percussion.ts` | `src/music/general-midi-percussion.ts` | Verbatim (standard GM percussion key map). |
| `procedural-music-song.ts` (`resolveMusicTheme`'s region branches, `resolveProceduralMusicSongDurationMs`) | `src/legacy/legacy-reference.ts` (test-only) | Verbatim, kept *only* as a reference calculator so tests can compute "what would the old system have produced" without pulling in the whole bworlds app — see "Old vs new API" below. |
| `music-debug-midi*.ts` (export/validation/playback debug tooling) | *(concept only — read, not transplanted)* | Studied for what "correct MIDI export" means there (header/track-chunk structure, note-on/off pairing, tempo meta events, role-separated tracks). `src/midi-export.ts` is a fresh, much smaller SMF writer built to the same correctness bar, verified structurally in `tests/midi-export.test.ts`, rather than a transplant of bworlds' ~24KB debug-coupled byte writer (see "left behind"). |

## What was left behind, and why

- **World-specific melody logic.** The generator keeps the shared motif bank and section
  treatments. Location memory, context-specific adaptations, NPC recognition and faction motifs
  depend on game state that the seed and genre API does not receive.
- **Web Audio synth timbre** (`music-instrument-timbres.ts`, and the timbre-shaping scattered through
  `procedural-music.ts`/`procedural-music-percussion.ts`) — bworlds generated its own oscillator
  patches (waveform, brightness, harmonic ratio, filter cutoff/Q, attack/release) because it played
  audio directly in a browser tab. MIDI Forge's job is to emit a **General MIDI program number per
  role** and let the playback engine's soundfont/synth decide the actual timbre — that's what a GM
  track is *for*. Kept the percussion voice table's MIDI-relevant fields (GM note, pitch offset,
  velocity/duration shaping); dropped the synth-only fields.
- **The ambient runtime engine** (`procedural-music.ts`'s `createMusicController`/`scheduleProceduralMusicNotes`,
  mood/arrangement-by-time-of-day/weather, POI music blending/ducking, the "keep scheduling forever
  as the player walks around" scheduler) — that's a live-world audio controller, not a music
  generator; a radio station doesn't have "time of day" or "nearby POI" inputs. Not ported.
- **`music-debug-*.ts`'s actual byte-writer and debug UI** — kept the *concept* of what correctness
  checks matter (see table above); rewrote the writer itself fresh since the original was wired into
  a debug-snapshot/validation pipeline this repo doesn't reproduce.
- **Dynamics/loudness normalization** (`procedural-music-dynamics.ts`, `procedural-music-loudness.ts`)
  — post-processing for the Web Audio sink's mix, not meaningful for a MIDI export (a DAW/soundfont
  handles final loudness).

## Melodic fidelity, round two

The first port used a simple walk that Lewis described as sounding like "a bunch of random
notes." The bworlds motif port introduced a bank of five four-note themes in
`src/music/motif.ts`. Each seed and genre chooses a theme and a harmonic plan. Different seeds
can share a theme. Rhythm, accompaniment and the notes between statements also vary.

`src/music/motif-application.ts` assigns the treatments in the table above. A' moves the
whole shape by a single signed scale-degree offset. Notes may cross an octave boundary.
`src/generator.ts` layers two lead attacks per chord over sustained bass and harmony.
The lead uses the preset contour between statements, favors chord tones on downbeats and
moves toward the next contour target in small steps. Motif notes receive a velocity boost
and carry `motifRole` so the demo can mark their exact spans.

The harmonic phrase runs independently of motif repetition. Statements start at section
entry and recur every half phrase. The generator reserves space for each section on the
two-chord grid when the duration fits at least seven such cycles. Very short API overrides
can leave fewer than four lead attacks in a section. All demo presets fit the full structure.
See [AUDIT.md](AUDIT.md) for the measured changes and remaining listening questions.

## Old vs new API

**Old (bworlds):** the only real "seed" was a tile-world position. `tileKind`/`contextType` picked
one of seven fixed region themes (each bundling a root pitch + mode + step pattern + rhythm pattern
together), and `clusterX`/`clusterY` fed the hash function directly as 2D coordinates — visiting the
same tile position twice gave the identical song back; a different position gave a different one.
There was no "genre" axis at all; getting a new *flavor* meant adding a new region with its own
from-scratch tuning.

```ts
// bworlds
createProceduralMusicSong({
  nowMs, tileKind: 'town', contextType: 'town', clusterX: 12, clusterY: -4, dayProgress: 0.5,
})
```

**New (MIDI Forge):**

```ts
// MIDI Forge
generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s', mood: 'bright', lengthMs: 180_000 })
```

`seed` accepts a string or a number. Numeric seeds are truncated to signed 32-bit integers.
`genre` selects a preset. The default `bright` mood scales base tempo by 1.04, `mellow` by
0.88 and `tense` by 1.12. The grid and MIDI file use the rounded BPM. Durations round to
whole seconds with a one-second minimum. `phraseCount` includes a partial final phrase.

### Legacy comparison

`pnpm vitest run tests/legacy-comparison.test.ts` compares the legacy region and duration
formulas with a few mapped inputs. It also checks the generated songs for positive phrase
counts and a note density between 0.5 and 10 notes per second. The legacy reference contains
no full renderer, so it cannot establish musical equivalence by ear.

## Genre extension point

In `src/genres.ts`, add the ID to `GenreId` and an entry to `GENRE_PRESETS`.

```ts
{
  id: 'my-new-genre',
  label: 'My New Genre',
  stationFit: 'which Airwaves station this is for',
  modeId: 'natural-minor',       // from src/music/modes.ts
  rootHz: 196,
  tempoBpm: 100,
  stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],   // lead contour, one degree per lead attack
  rhythmPattern: [1, 0.75, 1.25, 1, 1.5, 0.75, 1, 1.25],
  grooveDensity: 'medium',        // 'sparse' | 'medium' | 'busy'
  minDurationMs: 120_000,
  maxDurationMs: 180_000,
  programOverrides: { lead: 73 }, // zero-based GM program, per pitched role
}
```

| Genre | Mode | Base BPM | Demo BPM | Groove | MIDI instruments |
|---|---|---:|---:|---|---|
| 80s (`80s`) | Mixolydian | 126 | 131 | Busy | Sawtooth lead, synth strings, synth bass |
| Lounge Jazz (`lounge-jazz`) | Formal major | 92 | 96 | Sparse | Tenor sax, piano, acoustic bass |
| Aerobics (`aerobics`) | Major pentatonic | 138 | 144 | Busy | Square lead, synth strings, synth bass |

To expose a new preset in the browser, add the corresponding option in `docs/index.html`
and rebuild the bundle. The current presets use eight-step patterns. Their genre labels
describe starting points for arrangement and instrument choices.

## Open decisions

The final station roster and Airwaves playback format remain open. MIDI Forge produces MIDI
bytes. A production audio render would also need a chosen synth and instrument bank.
Track the integration in `avioweave/avioweave#18`.
