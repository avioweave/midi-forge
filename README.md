# AvioWeave MIDI Forge

<img src="icon.svg" width="72" height="72" alt="icon" align="right">


Seed-driven, genre-extensible procedural instrumental generator for AvioWeave radio stations —
ported out of [Kognabo](https://radio.kognabo.com)'s `bworlds` project (an older, unrelated-to-
AvioWeave game world simulator), where this logic drove in-world ambient music tied to tile
position. Feeds [Airwaves](https://github.com/avioweave/airwaves)' instrumental beds directly.
Part of the [AvioWeave](https://github.com/avioweave) family.

## Status: ported, tested, genre-extended, melodic engine upgraded — merged to main

Contains a real port of bworlds' procedural MIDI generator, an explicit seed+genre API replacing
the old tile-world coupling, three example genre presets, a Standard MIDI File exporter, and 47
passing automated tests. As of this pass, the lead melody is driven by a real port of bworlds'
motif/contour engine (`procedural-music-song-motif.ts` + `procedural-music-theme-motif.ts` +
the two motif design docs) instead of the original simplified contour walk — see "Melodic
fidelity, round two" below; that resolves design question #1 from the first port. Two open
design questions remain (genre roster, playback format — see "Open design questions for Lewis"
below). See `avioweave/avioweave#18` for the tracking issue and findings.

## Quick start

```bash
pnpm install
pnpm test        # 47 tests across hash/modes/phrase/harmony/percussion/generator/midi-export/motif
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

**https://avioweave.github.io/midi-forge/**

A real, working demo page — `docs/index.html` + an esbuild bundle of `docs-src/main.ts`
(`pnpm run build:demo`), both consuming this package's real public API (`generateSong()`,
`songToMidiBytes()`, and `resolveMotifRoleForSection()` for the timeline — not a dev-only
shortcut). Pick a seed (or click "random seed") and one of the three genre presets, generate a
song, and hear it played back through a small oscillator synth written just for this page
(midi-forge itself ships no audio engine — the demo's synth is demo-only code, not part of the
npm package). A labeled section timeline shows which of the song's seven sections (Intro/A/A'/
B/Variation/Return/Outro) restate the lead motif verbatim, transpose it (A'), or only fragment
it, so the motif/contour engine described below is actually audible and visible, not just
covered by tests. A "download .mid" button also exercises `songToMidiBytes()` directly.

## Source and what was ported

Source: `/home/ai/.openclaw/workspace-kaylee-arden/bworlds/apps/web/src/` (read-only reference —
nothing there was modified; everything below was copied out and adapted). That project predates
AvioWeave and was worked on by a different agent framework ("openclaw") under historical worker
identities (`kaylee-arden`, `vera-quill-ashgrove`, `wren-calloway`) — irrelevant to this port, noted
here only so nobody mistakes those names for current ownership.

| Ported from (bworlds) | Ported to (here) | Fidelity |
|---|---|---|
| `packages/foundation/src/hash/*.ts` (FNV-1a hash core) | `src/hash/seed.ts` | **Verbatim.** Same `hash2DWithSeed`/`registerHashLabel`/`appendHashSeedLabel`/`appendHashSeedPart` algorithm, byte-for-byte (confirmed against the real `mixHashNumber`/`mixHashCharacter`/`FNV_PRIME`/`HASH_PART_SEPARATOR` source, not reconstructed from memory). Added `deriveSeed()` to turn a plain seed (number or string) into the two-integer pair the hash function expects — see "Old vs new API" below. |
| `procedural-music-modes.ts` | `src/music/modes.ts` | Verbatim (plain data, no world coupling). |
| `procedural-music-scale.ts` | `src/music/scale.ts` | Verbatim (already generic). |
| `procedural-music-phrase-structure.ts` | `src/music/phrase-structure.ts` | Verbatim (already generic). |
| `procedural-music-rhythm-grid.ts` | `src/music/rhythm-grid.ts` | Verbatim (already generic). |
| `procedural-music-chord-progression.ts` | `src/music/chord-progression.ts` | Algorithm verbatim; `{themeId, clusterX, clusterY}` → `{genreId, seed}`. |
| `procedural-music-chord-timeline.ts` | `src/music/chord-timeline.ts` | Algorithm verbatim; same parameter swap. |
| `procedural-music-harmonic-plan.ts` | `src/music/harmonic-plan.ts` | Algorithm verbatim; same parameter swap. |
| `procedural-music-theme-motif.ts` (`SHARED_MOTIF_PATTERNS` bank + hash pick) | `src/music/motif.ts` | Motif generation ported; tile/context-band adaptation (`adaptMotifForContext`) dropped — see "Melodic fidelity, round two". |
| `procedural-music-song-motif.ts` (statement/variation/fragment/return placement, chord-aware transposition, prominence dynamics) | `src/music/motif-application.ts` + `src/generator.ts`'s step loop | Musical decisions ported faithfully; mechanical note-splicing pipeline rewritten to fit MIDI Forge's fixed step generator instead of bworlds' note-array mutation — see "Melodic fidelity, round two". |
| `procedural-music-percussion.ts` (groove mechanics) | `src/music/percussion.ts` | Groove mechanics (hash-driven pattern pick, cadence-aware fills, ghost hit, cymbal swell, chord-change kick reinforcement) kept. Per-*region* pattern sets (forest/town/generic) generalized into per-*groove-density* pattern sets — see "left behind". |
| `procedural-music-percussion-voices.ts` | `src/music/percussion-voices.ts` | MIDI-relevant fields (id, family, GM note, pitch offset, velocity/duration shaping) kept; Web-Audio-only timbre fields dropped (not needed for a GM export). |
| `general-midi.ts` | `src/music/general-midi.ts` | Verbatim (the full GM program table + per-role defaults). |
| `general-midi-percussion.ts` | `src/music/general-midi-percussion.ts` | Verbatim (standard GM percussion key map). |
| `procedural-music-song.ts` (`resolveMusicTheme`'s region branches, `resolveProceduralMusicSongDurationMs`) | `src/legacy/legacy-reference.ts` (test-only) | Verbatim, kept *only* as a reference calculator so tests can compute "what would the old system have produced" without pulling in the whole bworlds app — see "Old vs new API" below. |
| `music-debug-midi*.ts` (export/validation/playback debug tooling) | *(concept only — read, not transplanted)* | Studied for what "correct MIDI export" means there (header/track-chunk structure, note-on/off pairing, tempo meta events, role-separated tracks). `src/midi-export.ts` is a fresh, much smaller SMF writer built to the same correctness bar, verified structurally in `tests/midi-export.test.ts`, rather than a transplant of bworlds' ~24KB debug-coupled byte writer (see "left behind"). |

## What was left behind, and why

- **The melodic contour/motif engine** (`procedural-music-harmony.ts`, ~58KB) — bworlds' "where can
  the lead go next" logic was tightly coupled to **world-position motif memory**
  (`procedural-music-location-memory.ts`: "you've been here before, so the tune half-remembers
  itself") and to **NPC motifs** (`procedural-music-npc-motif.ts`: a nearby named townsperson's
  identity seeds a blended motif). Neither concept has *any* meaning for a radio station — there's
  no "world position" and no "nearby NPC." The first pass of this port left the melody as a much
  simpler seed-driven walk and flagged that as the biggest fidelity gap. **As of this pass, that
  gap is closed** — see "Melodic fidelity, round two" below for what actually ships now
  (`src/music/motif.ts` + `src/music/motif-application.ts`, a real port of bworlds'
  `procedural-music-song-motif.ts` + `procedural-music-theme-motif.ts`). What's still dropped,
  because it's genuinely tile/NPC-specific with no MIDI Forge equivalent: the town/interior/
  ruins/cave `adaptMotifForContext` branches, `procedural-music-npc-motif.ts`'s NPC-"recognition"
  motif blending, and `procedural-music-faction-motif.ts`'s town-faction motifs (all three require
  a simulated town/NPC/faction that doesn't exist here).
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

Lewis listened to midi-forge's output via midi-player's demo and said it "sounds like a bunch of
random notes" compared to bworlds' real generator — confirming the exact gap design question #1
(below) had flagged. This pass replaces the simplified melody walk with a real port of bworlds'
motif/contour engine:

- **`src/music/motif.ts`** — ported from `procedural-music-theme-motif.ts`'s `SHARED_MOTIF_PATTERNS`
  bank and hash-driven pick: a short (4-note) scale-degree motif, chosen deterministically from
  seed + genre, becomes the song's recurring theme. Dropped the tile/context-band adaptation
  (`adaptMotifForContext`'s town/interior/ruins/cave branches) — no equivalent concept exists here.
- **`src/music/motif-application.ts`** — ported from `procedural-music-song-motif.ts` (the ~1,000-line
  engine the two design docs, `docs/procedural-music-motif-prominence.md` and
  `docs/procedural-music-ending-motif-reuse.md`, describe) and `src/generator.ts`'s main step loop:
  section **A** states the motif in full; section **A'** states a chord-aware transposed variation
  (picks whichever non-tonic chord degree is most prominent in the harmonic plan and transposes
  onto it, same idea as `resolveChordAwareMotifDegrees`); sections **B** and **Variation** each
  carry a short fragment (first-3 / last-3 notes) of the motif; **Return** and **Outro** both
  restate the full original motif near the ending, per the "ending motif reuse" doc's point that
  *both* closing sections should reconnect to the opening theme. A small velocity boost marks
  motif-stated notes as more prominent than surrounding filler, and filler right after a
  statement gets a small de-emphasis (the "motif prominence" doc).
- **`SongSection` grew from 4 ids to 7** (`intro`/`a`/`a-prime`/`b`/`variation`/`return`/`outro`)
  — this is the structural shape the motif engine actually needs to state, vary, fragment, and
  return a theme; the old 4-section shape had no room for a variation or return section at all.
  `generateSong()`'s signature and `songToMidiBytes()` are unchanged, so midi-player's demo keeps
  working without any changes on its side.

**Judgment call, stated plainly:** this is a faithful port of the *musical* algorithm — what the
motif is, where it's stated verbatim vs. varied vs. fragmented, the chord-aware transposition
math, the prominence/de-emphasis dynamics — not a byte-for-byte port of bworlds' *mechanical*
pipeline. bworlds generated a variable-density note array first and spliced/pruned it in place
to carve out room for the motif (`stateLeadMotifInFirstASection`'s note-mutation functions).
MIDI Forge's generator produces one note per fixed rhythm-grid step, so `motif-application.ts`
instead decides *which scale degree* a lead step should use, inline in the same step loop,
rather than mutating an already-built note list — the only way to reuse bworlds' core decisions
without porting a note-splicing pipeline built for a different architecture. Verification: 14 new
tests (`tests/motif.test.ts`) cover motif determinism, section-role assignment, chord-aware
transposition math, and — at the full `generateSong()` integration level — that A/Return/Outro
restate the exact same lead pitches and B/Variation carry real fragments of the motif.
Rendered actual `.mid` output for three different seed+genre combinations and inspected the note
data directly (not just test assertions): the lead line in A, Return, and Outro is pitch-for-pitch
identical where the section is long enough to hold the full 4-note statement, A' lands on a
clearly different but related pitch center, and B/Variation audibly reuse the opening 3 notes of
the theme before diverging into filler. **Not independently verified by ear** in this pass — no
audio playback tool was available in this environment; verification relied on reading back the
generated MIDI note numbers, velocities, and section boundaries from the rendered bytes. One known
rough edge: Return and Outro are proportioned at ~7% of total duration each, so on short songs
(the shortest genre/duration combinations) the full 4-note motif can get cut off by the next
section boundary before all four notes land — the section-change logic restarts the motif
correctly rather than playing wrong notes, it just sometimes plays fewer than four before handing
off. Worth another look if shorter songs' endings sound abrupt.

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

`seed` is any number or string and is the *only* source of "which song" — no tile/world types
anywhere in the signature or the implementation. `genre` picks a `GenrePreset` (tempo, mode, step/
rhythm pattern, groove density, GM program overrides — see `src/genres.ts`); `mood`/`lengthMs` are
optional overrides. `tileKind`, `contextType`, `clusterX`, `clusterY` do not exist in this codebase.

### Structural equivalence check (not bit-for-bit — see above)

Because the melodic micro-algorithm changed (see "left behind"), old and new outputs are **not**
expected to be byte-identical for a "mapped" input — there's no principled note-for-note mapping
between "tile position" and "seed + genre" anyway, since genre has no old-system equivalent. What
*is* verified (`tests/legacy-comparison.test.ts`, backed by `src/legacy/legacy-reference.ts` — a
verbatim, test-only port of the old region-selection and duration-range math) is that both systems:

- are internally deterministic (same input → same output, every time);
- produce songs in the same duration order of magnitude (minutes, not seconds or hours) for
  equivalent inputs;
- produce a sane, non-degenerate phrase count (≥ 1, scales with duration) and note density
  (0.5–10 notes/sec across all four roles) — neither silent nor a sample-spam.

Run it yourself: `pnpm vitest run tests/legacy-comparison.test.ts`.

## Genre extension point

`src/genres.ts` is the whole surface a new genre needs to touch — one `GenrePreset` object:

```ts
{
  id: 'my-new-genre',
  label: 'My New Genre',
  stationFit: 'which Airwaves station this is for',
  modeId: 'natural-minor',       // from src/music/modes.ts
  rootHz: 196,
  tempoBpm: 100,
  stepPattern: [0, 2, 4, 2, 5, 4, 2, 0],   // lead contour, one degree per step
  rhythmPattern: [1, 0.75, 1.25, 1, 1.5, 0.75, 1, 1.25],
  grooveDensity: 'medium',        // 'sparse' | 'medium' | 'busy'
  minDurationMs: 120_000,
  maxDurationMs: 180_000,
  programOverrides: { lead: 73 }, // General MIDI program numbers, per role
}
```

Three presets ship today as a proof the generic core supports more than one style — matching
Airwaves' own planned station lineup (see that repo's README) so the two projects line up without
extra translation:

- **`80s`** — Airwaves' "80s hits" station: Mixolydian, 126 BPM, busy groove, synth lead/strings/bass.
- **`lounge-jazz`** — Airwaves' "hold / lounge jazz" station: a brighter major mode, 92 BPM, sparse
  groove, tenor sax lead over piano and acoustic bass.
- **`aerobics`** — Airwaves' "aerobics / workout" station: major pentatonic, 138 BPM, busy groove,
  synth lead/strings/bass.

None of these are meant to be the *final word* on what "80s" or "lounge jazz" sound like — they're
simple, clearly-labeled presets proving the extension point works, not a finished genre library.
Adding a fourth genre is adding one object here; nothing else in `src/` needs to change.

## What's genuinely new here (not a port)

- The whole `seed`/`genre`/`mood`/`lengthMs` API surface (`src/generator.ts`, `src/genres.ts`).
- `src/midi-export.ts` — a from-scratch Standard MIDI File (type 1) writer, one track per role.
- `deriveSeed()` in `src/hash/seed.ts` — turns a plain seed into the two-integer pair the ported
  hash function expects.
- All 47 tests in `tests/` (adapted to the new API, not a transplant of bworlds' test files, since
  the API shape itself changed — including `tests/motif.test.ts`'s 14 tests for the ported
  motif/contour engine).

## Open design questions for Lewis

1. **Melodic fidelity**: **resolved as of this pass.** Lewis confirmed by ear that the first
   port's simplified melody walk was not acceptable ("sounds like a bunch of random notes");
   the lead melody is now driven by a real port of bworlds' motif/contour engine — see "Melodic
   fidelity, round two" above for exactly what shipped, what's a faithful algorithmic port vs.
   an architectural adaptation, and the one known rough edge (short Return/Outro sections can
   truncate the closing motif statement). Worth a listening pass once a soundfont/synth is
   available in-session, since this pass's verification was by reading back the generated note
   data rather than by ear.
2. **Genre roster**: three presets are a proof of concept, not a commitment — confirm the actual
   station list (and any additional genres) against Airwaves before investing further tuning time.
3. **Playback format**: this repo stops at raw MIDI bytes. Whether Airwaves wants MIDI directly, a
   rendered-audio pipeline (a soundfont render step), or something else is unscoped here.

## Issue tracking

Findings are posted to `avioweave/avioweave#18`. Merged to `main` on 2026-12-30; still not tagged
or released as a version — the open design questions above (melodic fidelity, genre roster,
playback format) are worth Lewis's input before a first real release.
