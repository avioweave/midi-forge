import { parseMidi } from 'midi-file';
import { listGenreIds } from '../src/genres.ts';
import { describe, expect, it } from 'vitest';
import { generateSong } from '../src/generator.ts';
import { songToMidiBytes, inspectMidiBytes } from '../src/midi-export.ts';

describe('midi-export', () => {
  it('writes a structurally valid SMF type-1 file with one track per role plus a tempo track', () => {
    const song = generateSong({ seed: 55, genre: 'lounge-jazz' });
    const bytes = songToMidiBytes(song);
    const inspected = inspectMidiBytes(bytes);

    expect(inspected.isValidHeader).toBe(true);
    expect(inspected.formatType).toBe(1);
    expect(inspected.trackCount).toBe(5); // tempo + lead + harmony + bass + percussion
    expect(inspected.trackChunkCount).toBe(inspected.trackCount);
    expect(inspected.ticksPerQuarterNote).toBe(480);
  });

  it('produces identical bytes for identical input (deterministic export)', () => {
    const songA = generateSong({ seed: 'export-determinism', genre: '80s' });
    const songB = generateSong({ seed: 'export-determinism', genre: '80s' });
    expect(songToMidiBytes(songA)).toEqual(songToMidiBytes(songB));
  });

  it('produces a non-trivial byte count proportional to note count', () => {
    const song = generateSong({ seed: 1, genre: 'aerobics' });
    const bytes = songToMidiBytes(song);
    // Header (14) + at least a few bytes of track overhead/events per note.
    expect(bytes.length).toBeGreaterThan(14 + song.notes.length * 3);
  });
});

it.each(listGenreIds())('round-trips every %s MIDI attack, release, program and tempo', genre => {
  const song = generateSong({ genre, seed: 'midi-forge-demo' });
  const { header, tracks } = parseMidi(songToMidiBytes(song));
  expect(header).toMatchObject({ format: 1, ticksPerBeat: 480, numTracks: 5 });
  expect(tracks[0]).toContainEqual(expect.objectContaining({
    type: 'setTempo', deltaTime: 0, microsecondsPerBeat: Math.round(60_000_000 / song.tempoBpm),
  }));
  expect(tracks.every(t => t.at(-1)?.type === 'endOfTrack')).toBe(true);
  const ticks = (ms: number) => Math.round(ms * song.tempoBpm * 480 / 60_000);
  for (const [i, role] of ['lead', 'harmony', 'bass', 'percussion'].entries()) {
    const notes = song.notes.filter(n => n.role === role);
    const channel = i === 3 ? 9 : i;
    const track = tracks[i + 1]!;
    const programs = track.filter(e => e.type === 'programChange');
    expect(programs.map(e => [e.channel, e.programNumber, e.deltaTime])).toEqual(
      i === 3 ? [] : [[channel, notes[0]!.programNumber, 0]]
    );
    let tick = 0;
    const events = [];
    for (const e of track) {
      tick += e.deltaTime;
      if (e.type === 'noteOn' || e.type === 'noteOff') {
        events.push([tick, e.type, e.channel, e.noteNumber, e.velocity]);
      }
    }
    const expected = notes.flatMap(n => [
      [ticks(n.startMs), 'noteOn', channel, n.midiNote, n.velocity],
      [ticks(n.startMs + n.durationMs), 'noteOff', channel, n.midiNote, 0],
    ]);
    expect(events.sort()).toEqual(expected.sort());
  }
});

it('releases a key before retriggering it at the same tick', () => {
  const song = generateSong({ genre: '80s', seed: 'retrigger' });
  const lead = song.notes.find(n => n.role === 'lead')!;
  const notes = [0, 500].map(startMs => ({ ...lead, startMs, durationMs: 500 }));
  const track = parseMidi(songToMidiBytes({ ...song, notes })).tracks[1]!;
  expect(track.filter(e => e.type.startsWith('note')).map(e => e.type))
    .toEqual(['noteOn', 'noteOff', 'noteOn', 'noteOff']);
});
