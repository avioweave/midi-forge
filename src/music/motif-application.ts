/**
 * Motif/contour placement across a song's sections — adapted from
 * bworlds' real melodic engine (`procedural-music-song-motif.ts`,
 * ~1,000 lines of "state the motif in A, transpose it chord-aware in
 * A', fragment it in B/Variation, bring it back in Return and Outro"
 * logic) and the two design docs
 * (`docs/procedural-music-motif-prominence.md`,
 * `docs/procedural-music-ending-motif-reuse.md`) that explain *why*:
 * motif reuse and contour management give a generated song a
 * recognizable, developing theme instead of an unstructured note walk.
 *
 * What's a faithful algorithmic port vs. what's adapted to MIDI Forge's
 * architecture (see README "Melodic fidelity, round two" for the full
 * writeup):
 *
 * - The MUSICAL DECISIONS are ported directly: a short motif is the
 *   song's theme; section A states it in full (twice per phrase cycle);
 *   section A' states a chord-aware transposed variation; B and
 *   Variation state short fragments (first-3 / last-3 notes) of the
 *   motif; Return and Outro restate the original motif in full near the
 *   ending (bworlds' "ending motif reuse" doc). A light velocity
 *   prominence boost marks motif notes over filler notes, and filler
 *   notes right after a statement get a small de-emphasis — both from
 *   the "motif prominence" doc.
 * - The MECHANICAL WIRING is NOT a byte-for-byte port. bworlds generated
 *   a variable-density note array first and then spliced/pruned it in
 *   place (`stateLeadMotifInFirstASection`'s note-mutation pipeline) to
 *   make room for the motif. MIDI Forge's generator instead produces
 *   lead notes on a fixed rhythm grid, so this module decides *which
 *   scale degree* a lead step should use (motif degree vs. the existing
 *   contour+chord-tone walk) rather than mutating an already-built note
 *   list. This is the single biggest judgment call in this file: ported
 *   the algorithm's musical intent and chord-aware transposition math,
 *   rewrote the plumbing to fit this repo's step generator.
 * - Dropped entirely (tile/NPC-specific, no MIDI Forge equivalent): the
 *   town/interior/ruins/cave `adaptMotifForContext` branches, NPC
 *   "recognition" motif blending, and faction motifs — see motif.ts.
 */
import type { HarmonicPlanEntry } from './harmonic-plan.ts';

export type MotifSongSectionId = 'intro' | 'a' | 'a-prime' | 'b' | 'variation' | 'return' | 'outro';

export type MotifSectionRole = 'full' | 'variation' | 'fragment-early' | 'fragment-late' | 'none';

/**
 * Which motif treatment each section gets. Matches bworlds'
 * `applyLeadMotifPhraseStatements` (A: full), `applyLeadMotifVariationInAprimeSection`
 * (A': transposed variation), `applyLeadMotifFragmentsInLaterSections`
 * (B: first-3 fragment, Variation: last-3 fragment), and
 * `applyLeadMotifReturnsNearEnding` (Return + Outro: full restatement —
 * the "ending motif reuse" doc's point that *both* closing sections
 * should reconnect to the opening theme, not just whichever survives).
 */
export function resolveMotifRoleForSection(sectionId: MotifSongSectionId): MotifSectionRole {
  switch (sectionId) {
    case 'a':
      return 'full';
    case 'a-prime':
      return 'variation';
    case 'b':
      return 'fragment-early';
    case 'variation':
      return 'fragment-late';
    case 'return':
    case 'outro':
      return 'full';
    default:
      return 'none';
  }
}

export function resolveMotifDegreesForSection(options: {
  sectionId: MotifSongSectionId;
  leadMotif: readonly number[];
  /** Chord-aware transposition degree for A' (and, reused, for Variation's fragment). */
  variationTranspositionDegree: number;
  scaleLength: number;
}): readonly number[] {
  if (options.leadMotif.length === 0) {
    return [];
  }
  // Move the whole motif into the nearest register. Wrapping individual
  // notes at the octave boundary reverses the direction of intervals.
  const shift = mod(options.variationTranspositionDegree, options.scaleLength);
  const transpose = (degree: number) =>
    degree + (shift > options.scaleLength / 2 ? shift - options.scaleLength : shift);
  const role = resolveMotifRoleForSection(options.sectionId);
  switch (role) {
    case 'full':
      return options.leadMotif;
    case 'variation':
      return options.leadMotif.map(transpose);
    case 'fragment-early':
      return options.leadMotif.slice(0, Math.min(3, options.leadMotif.length));
    case 'fragment-late':
      return options.leadMotif
        .slice(Math.max(0, options.leadMotif.length - 3))
        .map(transpose);
    default:
      return [];
  }
}

/**
 * Chord-aware transposition degree for section A' — port of
 * `resolveChordAwareMotifDegrees`'s core idea (pick whichever non-tonic
 * chord degree is most prominent across the harmonic plan and transpose
 * the motif onto it, so A' sounds like "the same tune, now harmonized
 * differently" rather than an arbitrary shift). Simplified from bworlds'
 * per-phrase-window computation (which resampled the chord timeline for
 * every individual A' phrase) to a single pass over the whole song's
 * harmonic plan — a judgment call made because MIDI Forge's harmonic
 * plan already repeats on a fixed phrase cycle, so one representative
 * pass gives the same answer every phrase would.
 */
export function resolveMotifTranspositionDegree(
  harmonicPlan: readonly HarmonicPlanEntry[],
  scaleLength: number
): number {
  if (harmonicPlan.length === 0 || scaleLength <= 1) {
    return 1;
  }
  const counts = new Map<number, number>();
  for (const entry of harmonicPlan) {
    const degree = mod(entry.degreeIndex, scaleLength);
    if (degree === 0) continue;
    counts.set(degree, (counts.get(degree) ?? 0) + 1);
  }
  if (counts.size === 0) {
    return 1;
  }
  let bestDegree = 1;
  let bestCount = -1;
  for (const [degree, count] of counts) {
    if (count > bestCount || (count === bestCount && degree < bestDegree)) {
      bestDegree = degree;
      bestCount = count;
    }
  }
  return bestDegree;
}

export function resolveSectionIdAtMs(
  sections: readonly { id: MotifSongSectionId; startMs: number; durationMs: number }[],
  ms: number
): MotifSongSectionId {
  for (const section of sections) {
    if (ms >= section.startMs && ms < section.startMs + section.durationMs) {
      return section.id;
    }
  }
  return sections[sections.length - 1]?.id ?? 'outro';
}

export function mod(value: number, divisor: number): number {
  if (divisor <= 0) {
    return value;
  }
  return ((value % divisor) + divisor) % divisor;
}
