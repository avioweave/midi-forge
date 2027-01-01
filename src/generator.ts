/**
 * Seeded instrumental generator. The harmonic plan follows the global
 * phrase grid. Motif statements follow each section's own lead rhythm,
 * so a phrase boundary can never interrupt a statement.
 */
import { deriveSeed, hash2DWithSeed, registerHashLabel, type MusicSeed } from './hash/seed.ts';
import { resolveRootMidiNote, resolveScaleDegreeMidiNote, type ScaleMap, createScaleMap } from './music/scale.ts';
import { resolvePhraseCadence, resolvePhraseStep, resolvePhraseStepCount } from './music/phrase-structure.ts';
import { CHORD_TIMELINE_SPAN_STEPS } from './music/chord-timeline.ts';
import { resolveRhythmicGridStep } from './music/rhythm-grid.ts';
import { resolveHarmonicPlan, resolveHarmonicPlanEntryAtStep, type HarmonicPlanTheme } from './music/harmonic-plan.ts';
import { createPercussionNotes } from './music/percussion.ts';
import { resolveGeneralMidiMetadataForRole, type InstrumentRole } from './music/general-midi.ts';
import { resolveGenrePreset, modeScaleFor, type GenreId, type GenrePreset } from './genres.ts';
import { resolveLeadMotif } from './music/motif.ts';
import {
  resolveMotifDegreesForSection,
  resolveMotifTranspositionDegree,
  resolveSectionIdAtMs,
  resolveMotifRoleForSection,
  type MotifSectionRole,
  type MotifSongSectionId,
} from './music/motif-application.ts';

export type Mood = 'bright' | 'mellow' | 'tense';

export type GenerateOptions = {
  /** Any number or string. Same seed + same genre + same mood/length always produces the same song. */
  seed: number | string;
  genre: GenreId;
  mood?: Mood;
  /** Overrides the genre's default duration range when given. */
  lengthMs?: number;
};

export type GeneratedNote = {
  role: InstrumentRole;
  /** MIDI note number (0-127), already includes octave placement. */
  midiNote: number;
  /** MIDI velocity (1-127). */
  velocity: number;
  startMs: number;
  durationMs: number;
  /** General MIDI program number for this role/genre (null for percussion, which uses channel 10). */
  programNumber: number | null;
  /** Present only while the lead is actually stating a motif or fragment. */
  motifRole?: Exclude<MotifSectionRole, 'none'>;
};

export type SongSection = {
  /**
   * Seven sections instead of the old four (intro/a/b/outro) — this is
   * the structural shape bworlds' motif engine actually needs to state,
   * vary, fragment, and return a theme across a song (see motif-application.ts
   * and README "Melodic fidelity, round two"). A' is a chord-aware
   * transposed variation of A; B and Variation each carry a fragment of
   * the motif; Return and Outro both restate the full motif per bworlds'
   * "ending motif reuse" doc.
   */
  id: MotifSongSectionId;
  label: string;
  startMs: number;
  durationMs: number;
};

export type GeneratedSong = {
  seed: MusicSeed;
  seedInput: number | string;
  genre: GenreId;
  mood: Mood;
  tempoBpm: number;
  durationMs: number;
  rootMidiNote: number;
  phraseCount: number;
  sections: readonly SongSection[];
  notes: readonly GeneratedNote[];
};

const RHYTHM_SEED = registerHashLabel('midi-forge-lead-rhythm');
const EMBELLISH_SEED = registerHashLabel('midi-forge-melody-embellish');
const DURATION_SEED = registerHashLabel('midi-forge-song-duration');

const MOOD_TEMPO_MULTIPLIER: Record<Mood, number> = {
  bright: 1.04,
  mellow: 0.88,
  tense: 1.12,
};
const MOOD_VOLUME_MULTIPLIER: Record<Mood, number> = {
  bright: 1,
  mellow: 0.82,
  tense: 1.06,
};

function roundToNearestThousand(value: number): number {
  return Math.max(1_000, Math.round(value / 1_000) * 1_000);
}

function resolveSongDurationMs(preset: GenrePreset, seed: MusicSeed, override?: number): number {
  if (override !== undefined) {
    if (!Number.isFinite(override)) throw new RangeError('lengthMs must be finite');
    return roundToNearestThousand(override);
  }
  const signal = hash2DWithSeed(
    DURATION_SEED,
    seed.a + preset.id.length * 17,
    seed.b - preset.id.length * 13
  );
  const value = preset.minDurationMs + (preset.maxDurationMs - preset.minDurationMs) * signal;
  return roundToNearestThousand(value);
}

// A statement spans two four-step chords. Snap section starts to this
// grid and reserve a whole statement per section whenever the song fits.
function buildSections(durationMs: number, statementMs: number): SongSection[] {
  const layout = [
    ['intro', 'Intro', 0.08],
    ['a', 'A', 0.275],
    ['a-prime', "A'", 0.47],
    ['b', 'B', 0.665],
    ['variation', 'Variation', 0.86],
    ['return', 'Return', 0.93],
    ['outro', 'Outro', 1],
  ] as const;
  const cycles = Math.floor(durationMs / statementMs);
  let cursor = 0;
  let cycle = 0;
  return layout.map(([id, label, endFraction], index) => {
    const startMs = cursor;
    const remaining = layout.length - index - 1;
    const target = durationMs * endFraction;
    if (cycles >= layout.length && remaining > 0) {
      cycle = Math.min(cycles - remaining, Math.max(cycle + 1, Math.round(target / statementMs)));
      cursor = Math.round(cycle * statementMs);
    } else {
      cursor = Math.round(target);
    }
    return { id, label, startMs, durationMs: cursor - startMs };
  });
}

/** Keep the genre contour in the lead register and voice downbeats on
 * the nearest chord tone. The intervening notes move by a step or skip. */
function answerDegree(
  target: number, previous: number, root: number, scaleLength: number, downbeat: boolean
): number {
  const nearby = previous + Math.max(-2, Math.min(2, target - previous));
  if (!downbeat) return nearby;
  const tones = [root, root + 2, root + 4].map(degree =>
    degree + Math.round((nearby - degree) / scaleLength) * scaleLength
  );
  return tones.reduce((best, tone) =>
    Math.abs(tone - nearby) < Math.abs(best - nearby) ? tone : best
  );
}

export function generateSong(options: GenerateOptions): GeneratedSong {
  const seed = deriveSeed(options.seed);
  const preset = resolveGenrePreset(options.genre);
  const mood: Mood = options.mood ?? 'bright';
  const scale = modeScaleFor(preset);
  const rootMidiNote = resolveRootMidiNote(preset.rootHz);
  const scaleMap: ScaleMap = createScaleMap({ rootMidiNote, scale });
  const durationMs = resolveSongDurationMs(preset, seed, options.lengthMs);
  const tempoMultiplier = MOOD_TEMPO_MULTIPLIER[mood];
  const volumeMultiplier = MOOD_VOLUME_MULTIPLIER[mood];
  const tempoBpm = Math.round(preset.tempoBpm * tempoMultiplier);

  const harmonicTheme: HarmonicPlanTheme = {
    id: preset.id,
    scale,
    stepPattern: preset.stepPattern,
  };
  const rhythmTheme = { noteDurationMs: 60_000 / tempoBpm, rhythmPattern: preset.rhythmPattern };
  const chordSteps = CHORD_TIMELINE_SPAN_STEPS;
  const cycleSteps = 2 * chordSteps;
  const grid = [0];
  for (let stepIndex = 0; stepIndex < cycleSteps || grid[stepIndex]! < durationMs; stepIndex++) {
    const step = resolveRhythmicGridStep({ theme: rhythmTheme, stepIndex, tempoMultiplier: 1 });
    grid.push(grid[stepIndex]! + step.stepDurationMs);
  }
  const sections = buildSections(durationMs, grid[cycleSteps]!);
  const leadMotif = resolveLeadMotif({ genreId: preset.id, seed });
  const harmonicPlan = resolveHarmonicPlan(harmonicTheme, seed);
  const variationTranspositionDegree = resolveMotifTranspositionDegree(harmonicPlan, scale.length);
  const leadNotesPerHalfPhrase = resolvePhraseStepCount(preset.stepPattern.length) / chordSteps;
  const treatments = new Map(sections.map(({ id }) => [id, {
    role: resolveMotifRoleForSection(id),
    degrees: resolveMotifDegreesForSection({
      sectionId: id, leadMotif, variationTranspositionDegree, scaleLength: scale.length,
    }),
  }]));
  const notes: GeneratedNote[] = [];
  let previousDegree = 0;
  let sectionLeadIndex = 0;
  let lastSectionId: MotifSongSectionId | undefined;
  let phraseCount = 0;

  // Each chord has a downbeat and a second lead attack. Reuse the same
  // seeded two-chord rhythm on every statement, including the returns.
  const rhythm = [0, 1, 2, 3].map(index =>
    1 + Math.floor(hash2DWithSeed(RHYTHM_SEED, seed.a + index, seed.b) * (chordSteps - 1))
  );
  const pitch = (degreeIndex: number) => resolveScaleDegreeMidiNote({ scaleMap, degreeIndex });
  const timeAt = (step: number) => Math.min(durationMs, Math.round(grid[step] ?? durationMs));

  for (let stepIndex = 0; timeAt(stepIndex) < durationMs; stepIndex += chordSteps) {
    const startMs = timeAt(stepIndex);
    const boundary = timeAt(stepIndex + chordSteps);
    // Fold a sub-beat remainder into the last chord instead of ending
    // with a few milliseconds of a new attack.
    const endMs = durationMs - boundary < rhythmTheme.noteDurationMs ? durationMs : boundary;
    const chordMs = endMs - startMs;
    const position = { themeStepCount: preset.stepPattern.length, stepIndex };
    const phraseStep = resolvePhraseStep(position);
    if (phraseStep === 0) phraseCount++;
    const cadence = resolvePhraseCadence(position);
    const entry = resolveHarmonicPlanEntryAtStep(harmonicTheme, stepIndex, seed);
    const finalChord = endMs === durationMs;
    const root = finalChord ? 0 : entry.degreeIndex;

    // Let the accompaniment sound under the melody. Previously the four
    // roles took turns, with all drum hits crammed into the last step.
    for (const role of ['bass', 'harmony'] as const) {
      const onset = role === 'bass' ? startMs : timeAt(stepIndex + 1);
      if (endMs - onset < 60) continue; // Skip a sliver of harmony at the cutoff.
      notes.push({
        role,
        midiNote: clampMidiNote(role === 'bass' ? pitch(root) - 24 : pitch(root + 2) - 12),
        velocity: resolveVelocity({ role, cadence, volumeMultiplier }),
        startMs: onset,
        durationMs: Math.max(1, Math.round((endMs - onset) * (finalChord ? 1 : 0.8))),
        programNumber: resolveProgramNumber(preset, role),
      });
    }

    if (!finalChord) {
      const hits = createPercussionNotes({
        grooveDensity: preset.grooveDensity, stepIndex, phraseStep, cadence,
        chordChange: phraseStep === 0 || harmonicPlan[phraseStep / chordSteps - 1]?.degreeIndex !== root,
        startMs, stepDurationMs: chordMs, rootMidiNote,
        baseInstrumentId: `${preset.id}:percussion`, baseVolume: 0.55 * volumeMultiplier, seed,
      });
      for (const hit of hits) {
        notes.push({
          role: 'percussion', midiNote: hit.midiNote, velocity: hit.velocity,
          startMs: hit.startMs, durationMs: Math.min(hit.durationMs, endMs - hit.startMs),
          programNumber: null,
        });
      }
    }

    // Use a partial final cycle as a cadence rather than cutting a
    // fresh statement off after one or two notes.
    const cycleEnd = grid[stepIndex - stepIndex % cycleSteps + cycleSteps];
    const completeCycle = cycleEnd !== undefined && Math.round(cycleEnd) <= durationMs;
    const section = resolveSectionIdAtMs(sections, startMs);
    const rhythmIndex = section !== lastSectionId ? 0 : Math.floor(sectionLeadIndex / 2) % rhythm.length;
    const second = stepIndex + rhythm[rhythmIndex]!;
    for (const step of [stepIndex, second]) {
      const onset = timeAt(step);
      if (onset >= endMs) continue;
      const sectionId = resolveSectionIdAtMs(sections, onset);
      if (sectionId !== lastSectionId) {
        lastSectionId = sectionId;
        sectionLeadIndex = 0;
      }
      const { role, degrees } = treatments.get(sectionId)!;
      // Two statements per phrase, measured from the section's first
      // lead attack rather than the global harmonic phrase boundary.
      const index = sectionLeadIndex % leadNotesPerHalfPhrase;
      const motifDegree = completeCycle ? degrees[index] : undefined;
      const downbeat = step === stepIndex;
      const contour = preset.stepPattern[sectionLeadIndex % preset.stepPattern.length]!;
      const signal = hash2DWithSeed(EMBELLISH_SEED, seed.a + step * 11, seed.b - step * 7);
      const target = contour + (signal > 0.82 ? 1 : signal < 0.12 ? -1 : 0);
      const degree = motifDegree ?? (finalChord ? 0 :
        answerDegree(target, previousDegree, root, scale.length, downbeat));
      previousDegree = degree;
      sectionLeadIndex++;
      const resolveEnding = finalChord && motifDegree === undefined;
      const next = downbeat && !resolveEnding ? timeAt(second) : endMs;
      notes.push({
        role: 'lead',
        midiNote: clampMidiNote(pitch(degree) + 12),
        velocity: resolveVelocity({
          role: 'lead', cadence, volumeMultiplier, isMotifNote: motifDegree !== undefined,
          isMotifSectionFiller: role !== 'none' && motifDegree === undefined,
        }),
        startMs: onset,
        durationMs: Math.max(1, Math.round((next - onset) * 0.85)),
        programNumber: resolveProgramNumber(preset, 'lead'),
        ...(motifDegree !== undefined && role !== 'none' ? { motifRole: role } : {}),
      });
      if (resolveEnding) break;
    }
    if (finalChord) break;
  }

  notes.sort((a, b) => a.startMs - b.startMs);
  return {
    seed, seedInput: options.seed, genre: options.genre, mood, tempoBpm,
    durationMs, rootMidiNote, phraseCount, sections, notes,
  };
}

function resolveVelocity(options: {
  role: InstrumentRole;
  cadence: ReturnType<typeof resolvePhraseCadence>;
  volumeMultiplier: number;
  isMotifNote?: boolean;
  isMotifSectionFiller?: boolean;
}): number {
  const base = options.role === 'lead' ? 100 : options.role === 'bass' ? 92 : 78;
  const cadenceBoost = options.cadence === 'answer' ? 1.08 : options.cadence === 'question' ? 1.02 : 1;
  // Motif prominence/de-emphasis, ported from bworlds'
  // MOTIF_PROMINENCE_VELOCITY_BONUS / FILLER_DEEMPHASIS_VELOCITY_PENALTY:
  // a stated motif note should stand out slightly from the filler around
  // it so the recurring theme is audible, not just present in the data.
  const motifBonus = options.isMotifNote ? 8 : options.isMotifSectionFiller ? -4 : 0;
  return Math.max(
    1,
    Math.min(127, Math.round(base * cadenceBoost * options.volumeMultiplier) + motifBonus)
  );
}

function resolveProgramNumber(preset: GenrePreset, role: InstrumentRole): number | null {
  const override = preset.programOverrides[role];
  if (override !== undefined) return override;
  return resolveGeneralMidiMetadataForRole(role).programNumber;
}

function clampMidiNote(midiNote: number): number {
  return Math.max(0, Math.min(127, Math.round(midiNote)));
}
