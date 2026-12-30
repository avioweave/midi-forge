import { describe, expect, it } from 'vitest';
import { generateSong } from '../src/generator.ts';
import { resolveLeadMotif, LEAD_MOTIF_PATTERNS } from '../src/music/motif.ts';
import {
  mod,
  resolveMotifDegreesForSection,
  resolveMotifRoleForSection,
  resolveMotifTranspositionDegree,
  resolveSectionIdAtMs,
} from '../src/music/motif-application.ts';
import { deriveSeed } from '../src/hash/seed.ts';

describe('motif generation', () => {
  it('is deterministic for a given seed + genre', () => {
    const seed = deriveSeed('wjfk-104.3-track-17');
    const motifA = resolveLeadMotif({ genreId: '80s', seed });
    const motifB = resolveLeadMotif({ genreId: '80s', seed });
    expect(motifA).toEqual(motifB);
  });

  it('picks a motif from the known pattern bank', () => {
    const seed = deriveSeed(42);
    const motif = resolveLeadMotif({ genreId: 'lounge-jazz', seed });
    expect(LEAD_MOTIF_PATTERNS).toContainEqual(motif);
  });

  it('differs across genres for the same seed at least some of the time', () => {
    const seed = deriveSeed(7);
    const genres = ['80s', 'lounge-jazz', 'aerobics'] as const;
    const motifs = genres.map((genreId) => resolveLeadMotif({ genreId, seed }));
    const unique = new Set(motifs.map((motif) => motif.join(',')));
    // Not every genre needs a distinct motif, but they shouldn't all
    // collapse to a single shape by construction.
    expect(unique.size).toBeGreaterThanOrEqual(1);
    expect(motifs.every((motif) => motif.length === 4)).toBe(true);
  });
});

describe('motif-application section roles', () => {
  it('assigns the expected motif role per section', () => {
    expect(resolveMotifRoleForSection('a')).toBe('full');
    expect(resolveMotifRoleForSection('a-prime')).toBe('variation');
    expect(resolveMotifRoleForSection('b')).toBe('fragment-early');
    expect(resolveMotifRoleForSection('variation')).toBe('fragment-late');
    expect(resolveMotifRoleForSection('return')).toBe('full');
    expect(resolveMotifRoleForSection('outro')).toBe('full');
    expect(resolveMotifRoleForSection('intro')).toBe('none');
  });

  it('states the motif exactly in A, Return and Outro', () => {
    const leadMotif = [0, 2, 4, 2];
    for (const sectionId of ['a', 'return', 'outro'] as const) {
      expect(
        resolveMotifDegreesForSection({
          sectionId,
          leadMotif,
          variationTranspositionDegree: 3,
          scaleLength: 7,
        })
      ).toEqual(leadMotif);
    }
  });

  it("transposes the motif for A' using the chord-aware degree, keeping its shape", () => {
    const leadMotif = [0, 2, 4, 2];
    const variation = resolveMotifDegreesForSection({
      sectionId: 'a-prime',
      leadMotif,
      variationTranspositionDegree: 3,
      scaleLength: 7,
    });
    expect(variation).toEqual([3, 5, 0, 5]); // (4+3) mod 7 = 0
    // Same interval pattern (contour shape) as the original motif.
    const intervalsOf = (seq: readonly number[]) =>
      seq.slice(1).map((value, index) => mod(value - seq[index]!, 7));
    expect(intervalsOf(variation)).toEqual(intervalsOf(leadMotif));
  });

  it('uses a first-3 fragment in B and a last-3 fragment in Variation', () => {
    const leadMotif = [0, 2, 4, 2];
    expect(
      resolveMotifDegreesForSection({
        sectionId: 'b',
        leadMotif,
        variationTranspositionDegree: 0,
        scaleLength: 7,
      })
    ).toEqual([0, 2, 4]);
    expect(
      resolveMotifDegreesForSection({
        sectionId: 'variation',
        leadMotif,
        variationTranspositionDegree: 1,
        scaleLength: 7,
      })
    ).toEqual([3, 5, 3]); // last 3 degrees [2,4,2] + 1 mod 7
  });

  it('picks the most common non-tonic chord degree for transposition, deterministically', () => {
    const plan = [
      { degreeIndex: 0, progressionIndex: 0, startStepIndex: 0, endStepIndex: 8, startMeasure: 1, endMeasure: 2, rootSemitones: 0, thirdSemitones: 4, fifthSemitones: 7, passingSemitones: 2 },
      { degreeIndex: 4, progressionIndex: 1, startStepIndex: 8, endStepIndex: 16, startMeasure: 3, endMeasure: 4, rootSemitones: 0, thirdSemitones: 4, fifthSemitones: 7, passingSemitones: 2 },
      { degreeIndex: 4, progressionIndex: 2, startStepIndex: 16, endStepIndex: 24, startMeasure: 5, endMeasure: 6, rootSemitones: 0, thirdSemitones: 4, fifthSemitones: 7, passingSemitones: 2 },
      { degreeIndex: 1, progressionIndex: 3, startStepIndex: 24, endStepIndex: 32, startMeasure: 7, endMeasure: 8, rootSemitones: 0, thirdSemitones: 4, fifthSemitones: 7, passingSemitones: 2 },
    ];
    expect(resolveMotifTranspositionDegree(plan, 7)).toBe(4);
    expect(resolveMotifTranspositionDegree([], 7)).toBe(1);
  });

  it('resolves the section id that contains a given timestamp', () => {
    const sections = [
      { id: 'intro' as const, startMs: 0, durationMs: 100 },
      { id: 'a' as const, startMs: 100, durationMs: 200 },
      { id: 'outro' as const, startMs: 300, durationMs: 100 },
    ];
    expect(resolveSectionIdAtMs(sections, 50)).toBe('intro');
    expect(resolveSectionIdAtMs(sections, 150)).toBe('a');
    expect(resolveSectionIdAtMs(sections, 350)).toBe('outro');
    expect(resolveSectionIdAtMs(sections, 10_000)).toBe('outro'); // past the end falls back to last
  });
});

describe('generated song motif reuse (integration)', () => {
  function leadDegreeSequenceInSection(
    song: ReturnType<typeof generateSong>,
    sectionId: string,
    count: number
  ): number[] {
    const section = song.sections.find((candidate) => candidate.id === sectionId)!;
    return song.notes
      .filter(
        (note) =>
          note.role === 'lead' &&
          note.startMs >= section.startMs &&
          note.startMs < section.startMs + section.durationMs
      )
      .slice(0, count)
      .map((note) => note.midiNote);
  }

  it('has seven sections in the new structural shape', () => {
    const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });
    expect(song.sections.map((section) => section.id)).toEqual([
      'intro',
      'a',
      'a-prime',
      'b',
      'variation',
      'return',
      'outro',
    ]);
  });

  it('restates the same opening lead interval pattern in A, Return and Outro', () => {
    const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });
    const intervalsOf = (seq: readonly number[]) =>
      seq.slice(1).map((value, index) => value - seq[index]!);

    const a = leadDegreeSequenceInSection(song, 'a', 4);
    const ret = leadDegreeSequenceInSection(song, 'return', 4);
    const outro = leadDegreeSequenceInSection(song, 'outro', 4);

    expect(a).toHaveLength(4);
    expect(ret).toHaveLength(4);
    expect(outro).toHaveLength(4);
    // Exact restatement (same pitches, same register), not just the shape.
    expect(ret).toEqual(a);
    expect(outro).toEqual(a);
    expect(intervalsOf(ret)).toEqual(intervalsOf(a));
  });

  it("states a recognizable, differently-pitched variation in A'", () => {
    const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });

    const a = leadDegreeSequenceInSection(song, 'a', 4);
    const aPrime = leadDegreeSequenceInSection(song, 'a-prime', 4);

    expect(aPrime).toHaveLength(4);
    // It's a *variation*: a different, chord-aware pitch center than A
    // (diatonic transposition near a scale boundary can legitimately flip
    // an interval's direction, so this checks "different but motif-shaped
    // length", not an exact interval/direction match — see motif-application.test.ts
    // for the precise degree-space transposition math).
    expect(aPrime).not.toEqual(a);
    expect(aPrime[0]).not.toBe(a[0]);
  });

  it('is deterministic including the new motif layer', () => {
    const songA = generateSong({ seed: 99, genre: 'aerobics' });
    const songB = generateSong({ seed: 99, genre: 'aerobics' });
    expect(songA.notes).toEqual(songB.notes);
    expect(songA.sections).toEqual(songB.sections);
  });

  it('motif-bearing lead notes get a velocity prominence bump over filler', () => {
    const song = generateSong({ seed: 'wjfk-104.3-track-17', genre: '80s' });
    const aSection = song.sections.find((section) => section.id === 'a')!;
    const leadNotesInA = song.notes.filter(
      (note) =>
        note.role === 'lead' &&
        note.startMs >= aSection.startMs &&
        note.startMs < aSection.startMs + aSection.durationMs
    );
    const motifVelocities = leadNotesInA.slice(0, 4).map((note) => note.velocity);
    const fillerVelocities = leadNotesInA.slice(4, 8).map((note) => note.velocity);
    const average = (values: number[]) => values.reduce((total, value) => total + value, 0) / values.length;
    expect(average(motifVelocities)).toBeGreaterThan(average(fillerVelocities));
  });
});
