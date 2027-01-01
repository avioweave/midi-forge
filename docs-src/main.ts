/** Browser-only preview of the same song used for MIDI download. */
import { generateSong, type GeneratedSong, type GeneratedNote } from '../src/generator.ts';
import { songToMidiBytes } from '../src/midi-export.ts';
import { resolveMotifRoleForSection, type MotifSectionRole } from '../src/music/motif-application.ts';
import type { GenreId } from '../src/genres.ts';

let audioContext: AudioContext | null = null;
let activeNodes: AudioScheduledSourceNode[] = [];
let master: GainNode | null = null;
let generation = 0;
let noise: AudioBuffer | null = null;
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

// A short noise burst for snares and hats, a falling pitch for kicks.
// Treating GM drum keys as square-wave pitches added a competing melody.
function drumSource(ctx: AudioContext, note: GeneratedNote, start: number): AudioScheduledSourceNode {
  if ([35, 36, 41].includes(note.midiNote)) {
    const kick = ctx.createOscillator();
    kick.frequency.setValueAtTime(145, start);
    kick.frequency.exponentialRampToValueAtTime(48, start + 0.09);
    return kick;
  }
  if (!noise) {
    noise = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * 0.15), ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  const source = ctx.createBufferSource();
  source.buffer = noise;
  return source;
}

function scheduleNote(ctx: AudioContext, output: GainNode, note: GeneratedNote, baseTime: number) {
  const start = baseTime + note.startMs / 1000;
  const drum = note.role === 'percussion';
  const duration = Math.min(note.durationMs / 1000, drum ? 0.15 : Infinity);
  let source: AudioScheduledSourceNode;
  if (drum) {
    source = drumSource(ctx, note, start);
  } else {
    const osc = ctx.createOscillator();
    osc.type = note.role === 'bass' ? 'sine' : note.role === 'harmony' ? 'triangle'
      : note.programNumber === 81 ? 'sawtooth' : note.programNumber === 80 ? 'square' : 'triangle';
    osc.frequency.value = midiNoteToFrequencyHz(note.midiNote);
    source = osc;
  }
  const gain = ctx.createGain();
  const peak = (note.velocity / 127) * (drum ? 0.24 : 0.22);
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(peak, start + Math.min(drum ? 0.003 : 0.015, duration / 4));
  gain.gain.linearRampToValueAtTime(0, start + duration);
  source.connect(gain);
  gain.connect(output);
  source.start(start);
  source.stop(start + duration);
  return source;
}

function releaseAudio(): void {
  for (const node of activeNodes) node.stop();
  activeNodes = [];
  master?.disconnect();
  master = null;
}

function stopPlayback(logStop = true): void {
  generation++;
  releaseAudio();
  document.getElementById('now-playing')!.textContent = '';
  if (playheadRaf) {
    cancelAnimationFrame(playheadRaf);
    playheadRaf = 0;
  }
  setPlayheadFraction(0);
  if (logStop) log('Playback stopped.');
}

function setPlayheadFraction(fraction: number): void {
  const fill = document.getElementById('playhead-fill') as HTMLDivElement;
  fill.style.width = `${Math.max(0, Math.min(1, fraction)) * 100}%`;
}

function tickPlayhead(): void {
  if (!audioContext || playbackDurationMs <= 0) return;
  const elapsedMs = (audioContext.currentTime - playbackStartedAt) * 1000;
  setPlayheadFraction(elapsedMs / playbackDurationMs);
  const status = document.getElementById('now-playing')!;
  if (elapsedMs < playbackDurationMs) {
    const section = currentSong?.sections.find(s => elapsedMs >= s.startMs && elapsedMs < s.startMs + s.durationMs);
    const note = currentSong?.notes.find(n => n.motifRole && elapsedMs >= n.startMs && elapsedMs < n.startMs + n.durationMs);
    const label = section ? section.label + (note?.motifRole ? ' · ' + SECTION_ROLE_LABEL[note.motifRole] : '') : '';
    if (label !== status.textContent) status.textContent = label;
    playheadRaf = requestAnimationFrame(tickPlayhead);
  } else {
    setPlayheadFraction(1);
    playheadRaf = 0;
    releaseAudio();
    status.textContent = 'Playback finished.';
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
  variation: "transposed",
  'fragment-early': 'first 3',
  'fragment-late': "last 3 of A'",
  none: 'contour',
};

function renderTimeline(song: GeneratedSong): void {
  const timeline = document.getElementById('timeline') as HTMLDivElement;
  timeline.replaceChildren();
  const markers = document.getElementById('motif-notes')!;
  markers.replaceChildren();
  for (const note of song.notes) {
    if (!note.motifRole) continue;
    const marker = document.createElement('span');
    marker.className = SECTION_ROLE_CLASS[note.motifRole];
    marker.style.left = (100 * note.startMs / song.durationMs) + '%';
    marker.style.width = (100 * note.durationMs / song.durationMs) + '%';
    markers.appendChild(marker);
  }
  for (const section of song.sections) {
    const role = resolveMotifRoleForSection(section.id);
    const widthPercent = (section.durationMs / song.durationMs) * 100;
    const div = document.createElement('div');
    div.className = `tl-section ${SECTION_ROLE_CLASS[role]}`;
    div.style.width = `${widthPercent}%`;
    div.title = `${section.label}: ${SECTION_ROLE_LABEL[role]} (${Math.round(section.durationMs / 1000)}s)`;
    div.setAttribute('aria-label', div.title);
    const short = section.id === 'a-prime' ? "A'" : section.label[0];
    // Safe: section.label comes from the generator's own fixed section-id
    // labels ("Intro", "A", "A'", ...), SECTION_ROLE_LABEL is a local
    // constant map — neither is ever user-supplied text.
    div.innerHTML = `<div class="long">${section.label}</div><div class="short">${short}</div><div class="role">${SECTION_ROLE_LABEL[role]}</div>`;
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

  stopPlayback(false);
  const request = generation;

  try {
    log(`Generating: seed="${seed}" genre="${genre}" ...`);
    const song = generateSong({ seed, genre });
    currentSong = song;
    log(`  generateSong() produced ${song.notes.length} notes across ${song.sections.length} sections, ${Math.round(song.durationMs / 1000)}s @ ${song.tempoBpm} BPM.`);
    renderTimeline(song);
    downloadButton.disabled = false;

    const ctx = getAudioContext();
    await ctx.resume();
    if (request !== generation) return; // Stop or another request won during resume().
    master = ctx.createGain();
    master.gain.value = 0.9;
    master.connect(ctx.destination);

    const baseTime = ctx.currentTime + 0.05;
    for (const note of song.notes) {
      activeNodes.push(scheduleNote(ctx, master, note, baseTime));
    }
    playbackStartedAt = baseTime;
    playbackDurationMs = song.durationMs;
    log(`  scheduled ${song.notes.length} voice(s) for playback.`);
    playheadRaf = requestAnimationFrame(tickPlayhead);
    (window as any).__midiForgeDemoLastSong = song;
  } catch (error) {
    if (request !== generation) return;
    releaseAudio();
    log(`ERROR generating/playing song: ${(error as Error).message}`);
    console.error(error);
  }
}

function downloadMidi(): void {
  if (!currentSong) return;
  const bytes = songToMidiBytes(currentSong);
  const blob = new Blob([new Uint8Array(bytes)], { type: 'audio/midi' });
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
