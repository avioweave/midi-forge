import { it, expect } from 'vitest';
import { deriveSeed } from '../src/hash/seed.ts';
import { createPercussionNotes } from '../src/music/percussion.ts';

it('places ghost hits, swells and chord accents on reachable chord starts', () => {
  const hits = (step: number, chordChange = false) => createPercussionNotes({
    grooveDensity: 'busy', stepIndex: step, phraseStep: step % 64,
    cadence: step % 64 === 28 ? 'question' : 'neutral', chordChange,
    startMs: 0, stepDurationMs: 1600, rootMidiNote: 60, baseInstrumentId: 'test',
    baseVolume: 0.55, seed: deriveSeed(7),
  });
  expect(hits(28).some(n => n.instrumentId.includes(':swell'))).toBe(true);
  const ghostBars = [4, 12, 20, 36, 44, 52, 68, 76].filter(step =>
    hits(step).some(n => n.instrumentId.includes(':ghost'))
  );
  expect(ghostBars.length).toBeGreaterThan(0);
  expect(ghostBars.length).toBeLessThan(8);
  expect(hits(64, true)[0]!.velocity).toBeGreaterThan(hits(64)[0]!.velocity);
});
