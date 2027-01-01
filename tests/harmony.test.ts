import { resolveChordTimeline } from '../src/music/chord-timeline.ts';
import { describe, expect, it } from 'vitest';
import { resolveChordProgression, CHORD_PROGRESSION_PROFILES, describeChordQuality } from '../src/music/chord-progression.ts';
import { resolveHarmonicPlanEntryAtStep } from '../src/music/harmonic-plan.ts';
import { deriveSeed } from '../src/hash/seed.ts';
import { MODE_FORMAL_MAJOR } from '../src/music/modes.ts';

describe('music/chord-progression', () => {
  it('always resolves to one of the four known profiles', () => {
    const seed = deriveSeed('chord-test');
    const degrees = resolveChordProgression({ genreId: 'lounge-jazz', seed });
    const match = CHORD_PROGRESSION_PROFILES.some((profile) => profile.degrees === degrees);
    expect(match).toBe(true);
  });

  it('describes a major triad correctly on a major scale', () => {
    expect(describeChordQuality(MODE_FORMAL_MAJOR, 0)).toBe('major');
  });
});

describe('music/harmonic-plan', () => {
  it('produces a stable chord entry per step for a given seed', () => {
    const theme = { id: 'lounge-jazz', scale: MODE_FORMAL_MAJOR, stepPattern: [0, 4, 2, 5, 4, 2, 1, 0] };
    const seed = deriveSeed('plan-test');
    const entryA = resolveHarmonicPlanEntryAtStep(theme, 10, seed);
    const entryB = resolveHarmonicPlanEntryAtStep(theme, 10, seed);
    expect(entryA).toEqual(entryB);
    expect(entryA.endStepIndex).toBeGreaterThan(entryA.startStepIndex);
  });
});

it('keeps different progression preferences separate in the timeline cache', () => {
  const options = { genreId: '80s', themeStepCount: 8, seed: deriveSeed('same') };
  for (const profile of CHORD_PROGRESSION_PROFILES) {
    const timeline = resolveChordTimeline({ ...options, preferredProfileIds: [profile.id] });
    expect(timeline.slice(0, 4).map(chord => chord.degreeIndex)).toEqual(profile.degrees);
  }
});
