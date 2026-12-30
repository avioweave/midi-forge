/**
 * Demo page logic for `docs/index.html`, bundled by esbuild into
 * `docs/bundle.js` (see `package.json`'s `build:demo` script). Every
 * import here comes straight from this package's own `src/` — the same
 * real public API (`generateSong`, `songToMidiBytes`) npm consumers get,
 * plus the motif-application module's section/role metadata so the
 * timeline below is driven by the generator's actual decisions, not a
 * hand-maintained copy of them.
 *
 * This page proves three things:
 *  1. `generateSong()` produces a real, deterministic song for a given
 *     seed + genre.
 *  2. The song's notes actually play, through a small oscillator synth
 *     written just for this page (midi-forge ships no audio engine of
 *     its own — this is demo-only code, not part of the package API).
 *  3. The song's seven sections (Intro/A/A'/B/Variation/Return/Outro)
 *     carry the motif reuse the real motif engine produces: A/Return/
 *     Outro restate the lead motif in full, A' transposes it, B and
 *     Variation only fragment it.
 */
import { generateSong, type GeneratedSong, type GeneratedNote } from '../src/generator.ts';
import { songToMidiBytes } from '../src/midi-export.ts';
import { resolveMotifRoleForSection, type MotifSectionRole } from '../src/music/motif-application.ts';
import type { GenreId } from '../src/genres.ts';

let audioContext: AudioContext | null = null;
let activeNodes: { stop: () => void }[] = [];
let playbackStartedAt = 0;
let playbackDurationMs = 0;
let playheadRaf = 0;
let currentSong: GeneratedSong | null = null;

function log(message: string): void {
  const pane = document.getElementById('log') as HTMLPreElement;
  pane.textContent += message + '\n';
  pane.scrollTop = pane.scrollHeight;
  // Mirror to the real console too, for browser-automation / devtools checks.
  console.log('[midi-forge demo]', message);
}

function getAudioContext(): AudioContext {
  if (!audioContext) {
    audioContext = new AudioContext();
  }
  return audioContext;
}

function midiNoteToFrequencyHz(midiNote: number): number {
  return 440 * Math.pow(2, (midiNote - 69) / 12);
}

function waveformForRole(role: GeneratedNote['role']): OscillatorType {
  switch (role) {
    case 'lead':
      return 'sawtooth';
    case 'harmony':
      return 'triangle';
    case 'bass':
      return 'sine';
    case 'percussion':
    default:
      return 'square';
  }
}

/**
 * Tiny zero-dependency oscillator synth. Not part of midi-forge's public
 * API — this exists only to make the demo page audible, same
 * zero-dependency spirit as avioweave/midi-player's own oscillator
 * fallback, written fresh here rather than importing that package (this
 * demo has no dependency on midi-player at all).
 */
function scheduleNoteOscillator(ctx: AudioContext, master: GainNode, note: GeneratedNote, baseTime: number): { stop: () => void } {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = waveformForRole(note.role);
  const frequencyHz = note.role === 'percussion'
    ? 90 + (note.midiNote % 24) * 12 // percussion isn't pitched melodically; spread hits across a low thump->click range
    : midiNoteToFrequencyHz(note.midiNote);
  osc.frequency.value = frequencyHz;

  const startSeconds = baseTime + note.startMs / 1000;
  const durationSeconds = Math.max(0.03, note.durationMs / 1000);
  const peakGain = Math.min(1, note.velocity / 127) * (note.role === 'percussion' ? 0.5 : 0.28);

  gain.gain.setValueAtTime(0, startSeconds);
  gain.gain.linearRampToValueAtTime(peakGain, startSeconds + Math.min(0.015, durationSeconds / 4));
  gain.gain.linearRampToValueAtTime(0, startSeconds + durationSeconds);

  osc.connect(gain);
  gain.connect(master);
  osc.start(startSeconds);
  osc.stop(startSeconds + durationSeconds + 0.02);

  return { stop: () => { try { osc.stop(ctx.currentTime); } catch { /* already stopped */ } } };
}

function stopPlayback(): void {
  for (const node of activeNodes) {
    node.stop();
  }
  activeNodes = [];
  if (playheadRaf) {
    cancelAnimationFrame(playheadRaf);
    playheadRaf = 0;
  }
  setPlayheadFraction(0);
  log('Playback stopped.');
}

function setPlayheadFraction(fraction: number): void {
  const fill = document.getElementById('playhead-fill') as HTMLDivElement;
  fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
}

function tickPlayhead(): void {
  if (!audioContext || playbackDurationMs <= 0) return;
  const elapsedMs = (audioContext.currentTime - playbackStartedAt) * 1000;
  setPlayheadFraction(elapsedMs / playbackDurationMs);
  if (elapsedMs < playbackDurationMs) {
    playheadRaf = requestAnimationFrame(tickPlayhead);
  } else {
    setPlayheadFraction(1);
  }
}

const SECTION_ROLE_CLASS: Record<MotifSectionRole, string> = {
  full: 'role-full',
  variation: 'role-variation',
  'fragment-early': 'role-fragment-early',
  'fragment-late': 'role-fragment-late',
  none: 'role-none',
};

const SECTION_ROLE_LABEL: Record<MotifSectionRole, string> = {
  full: 'full motif',
  variation: "A' variation",
  'fragment-early': 'fragment',
  'fragment-late': 'fragment',
  none: 'contour only',
};

function renderTimeline(song: GeneratedSong): void {
  const timeline = document.getElementById('timeline') as HTMLDivElement;
  timeline.innerHTML = '';
  for (const section of song.sections) {
    const role = resolveMotifRoleForSection(section.id);
    const widthPercent = (section.durationMs / song.durationMs) * 100;
    const div = document.createElement('div');
    div.className = `tl-section ${SECTION_ROLE_CLASS[role]}`;
    div.style.width = `${widthPercent}%`;
    div.title = `${section.label}: ${SECTION_ROLE_LABEL[role]} (${Math.round(section.durationMs / 1000)}s)`;
    // Safe: section.label comes from the generator's own fixed section-id
    // labels ("Intro", "A", "A'", ...), SECTION_ROLE_LABEL is a local
    // constant map — neither is ever user-supplied text.
    div.innerHTML = `<div>${section.label}</div><div class="role">${SECTION_ROLE_LABEL[role]}</div>`;
    timeline.appendChild(div);
  }

  const summary = document.getElementById('song-summary') as HTMLParagraphElement;
  const seconds = Math.round(song.durationMs / 1000);
  summary.textContent =
    `seed="${song.seedInput}" genre="${song.genre}" — ${song.notes.length} notes, ` +
    `${song.phraseCount} phrase(s), ${seconds}s @ ${song.tempoBpm} BPM.`;
}

function randomSeed(): string {
  return `demo-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

async function generateAndPlay(): Promise<void> {
  const seedInput = document.getElementById('seed-input') as HTMLInputElement;
  const genreSelect = document.getElementById('genre-select') as HTMLSelectElement;
  const downloadButton = document.getElementById('btn-download') as HTMLButtonElement;
  const seed = seedInput.value.trim() || 'midi-forge-demo';
  const genre = genreSelect.value as GenreId;

  stopPlayback();

  try {
    log(`Generating: seed="${seed}" genre="${genre}" ...`);
    const song = generateSong({ seed, genre });
    currentSong = song;
    log(`  generateSong() produced ${song.notes.length} notes across ${song.sections.length} sections, ${Math.round(song.durationMs / 1000)}s @ ${song.tempoBpm} BPM.`);
    renderTimeline(song);
    downloadButton.disabled = false;

    const ctx = getAudioContext();
    await ctx.resume();
    const master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);

    const baseTime = ctx.currentTime + 0.05;
    for (const note of song.notes) {
      activeNodes.push(scheduleNoteOscillator(ctx, master, note, baseTime));
    }
    playbackStartedAt = baseTime;
    playbackDurationMs = song.durationMs;
    log(`  scheduled ${song.notes.length} oscillator voice(s) for playback.`);
    playheadRaf = requestAnimationFrame(tickPlayhead);
    (window as any).__midiForgeDemoLastSong = song;
  } catch (error) {
    log(`ERROR generating/playing song: ${(error as Error).message}`);
    console.error(error);
  }
}

function downloadMidi(): void {
  if (!currentSong) return;
  const bytes = songToMidiBytes(currentSong);
  const blob = new Blob([bytes], { type: 'audio/midi' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `midi-forge-${currentSong.seedInput}-${currentSong.genre}.mid`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  log(`Downloaded ${bytes.length} byte .mid file via songToMidiBytes().`);
}

function wireButton(id: string, handler: () => void | Promise<void>): void {
  const button = document.getElementById(id) as HTMLButtonElement;
  button.addEventListener('click', () => {
    void handler();
  });
}

function init(): void {
  log('Demo page loaded. Pick a seed + genre, then click "Generate & play".');

  wireButton('btn-generate', generateAndPlay);
  wireButton('btn-stop', stopPlayback);
  wireButton('btn-download', downloadMidi);
  wireButton('btn-random-seed', () => {
    (document.getElementById('seed-input') as HTMLInputElement).value = randomSeed();
  });

  (window as any).__midiForgeDemoReady = true;
  log('All buttons wired.');
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', init);
} else {
  init();
}
