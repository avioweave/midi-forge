/**
 * Lead motif generation — ported from bworlds' real melodic engine
 * (`procedural-music-theme-motif.ts`'s `SHARED_MOTIF_PATTERNS` bank and
 * hash-driven pattern pick), dropping the tile/context-band adaptation
 * layer (`adaptMotifForContext`'s town/interior/ruins/cave branches,
 * `procedural-music-faction-motif.ts`'s NPC-profession motifs,
 * `procedural-music-lead-motif.ts`'s NPC-"recognition" blending) since
 * none of those concepts — a nearby town, a nearby NPC — exist for a
 * seed+genre radio generator. What's kept is the actual musical idea:
 * a short (4-note) scale-degree motif, chosen deterministically from a
 * small bank of hand-picked shapes, that becomes *the* recurring theme
 * of the song (see `motif-application.ts` for how it's placed).
 */
import { hash2DWithSeed, registerHashLabel, type MusicSeed } from '../hash/seed.ts';

const LEAD_MOTIF_SEED = registerHashLabel('midi-forge-lead-motif');

/**
 * Same shared motif pattern bank bworlds drew its region motifs from —
 * plain scale-degree data, kept verbatim (no world coupling to drop here).
 */
export const LEAD_MOTIF_PATTERNS: readonly (readonly [number, number, number, number])[] = [
  [0, 2, 1, 3],
  [0, 1, 3, 2],
  [0, 2, 4, 2],
  [0, 1, 2, 0],
  [0, 3, 2, 1],
];

/**
 * Picks one 4-note scale-degree motif deterministically from the seed +
 * genre. This is the song's recurring theme — stated in full in section A,
 * varied (chord-aware transposed) in A', fragmented in B and Variation,
 * and restated in full in Return and Outro. See motif-application.ts.
 */
export function resolveLeadMotif(options: { genreId: string; seed: MusicSeed }): readonly number[] {
  const genreOffset = options.genreId.length * 29;
  const patternIndex = Math.floor(
    hash2DWithSeed(LEAD_MOTIF_SEED, options.seed.a + genreOffset, options.seed.b - genreOffset) *
      LEAD_MOTIF_PATTERNS.length
  );
  return LEAD_MOTIF_PATTERNS[patternIndex] ?? LEAD_MOTIF_PATTERNS[0]!;
}
