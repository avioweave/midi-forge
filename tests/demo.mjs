// Run against the checked-in build or a deployed Pages URL.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { parseMidi } from 'midi-file';

let url = process.argv[2];
let server;
if (!url) {
  const files = { '/': ['index.html', 'text/html'], '/bundle.js': ['bundle.js', 'text/javascript'], '/icon.svg': ['icon.svg', 'image/svg+xml'] };
  server = createServer(async (req, res) => {
    const file = files[req.url];
    if (!file) return res.writeHead(404).end();
    const data = await readFile(new URL('../docs/' + file[0], import.meta.url));
    res.writeHead(200, { 'Content-Type': file[1] }).end(data);
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  url = 'http://127.0.0.1:' + server.address().port + '/';
}

let browser;
try {
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  await page.addInitScript(() => {
    // Observe the real Web Audio graph without replacing playback.
    window.starts = [];
    for (const proto of [OscillatorNode.prototype, AudioBufferSourceNode.prototype]) {
      const start = proto.start;
      proto.start = function (time, ...rest) {
        window.starts.push([time, this.frequency?.value]);
        return start.call(this, time, ...rest);
      };
    }
    const connect = AudioNode.prototype.connect;
    AudioNode.prototype.connect = function (target, ...rest) {
      if (target === this.context.destination) {
        window.meter = this.context.createAnalyser();
        connect.call(this, window.meter);
      }
      return connect.call(this, target, ...rest);
    };
  });
  assert.equal((await page.goto(url)).status(), 200);
  await page.waitForFunction(() => window.__midiForgeDemoReady);
  assert(await page.isDisabled('#btn-download'));
  await page.click('#btn-random-seed');
  assert.match(await page.inputValue('#seed-input'), /^demo-/);
  await page.fill('#seed-input', 'midi-forge-demo');
  // Stop before the async resume continuation runs.
  await page.evaluate(() => {
    document.querySelector('#btn-generate').click();
    document.querySelector('#btn-stop').click();
  });
  for (const genre of ['80s', 'lounge-jazz', 'aerobics']) {
    await page.selectOption('#genre-select', genre);
    await page.click('#btn-generate');
    await page.waitForFunction(g => window.__midiForgeDemoLastSong?.genre === g, genre);
    await page.waitForFunction(() => {
      const samples = new Float32Array(meter.fftSize);
      meter.getFloatTimeDomainData(samples);
      return samples.some(value => Math.abs(value) > 0.001);
    });
    await page.waitForFunction(() => document.querySelector('#now-playing').textContent === 'Intro');
    const { song, starts, progress, elapsed } = await page.evaluate(() => ({
      song: window.__midiForgeDemoLastSong, starts: window.starts,
      progress: parseFloat(document.querySelector('#playhead-fill').style.width),
      elapsed: (meter.context.currentTime - starts[0][0]) * 1000,
    }));
    assert.equal(starts.length, song.notes.length);
    assert(Math.abs(progress * song.durationMs / 100 - elapsed) < 250);
    song.notes.forEach((note, i) => {
      assert(Math.abs((starts[i][0] - starts[0][0]) * 1000 - note.startMs) < 0.01);
      if (note.role !== 'percussion') {
        assert(Math.abs(starts[i][1] - 440 * 2 ** ((note.midiNote - 69) / 12)) < 0.01);
      }
    });
    for (const width of [1280, 375]) {
      await page.setViewportSize({ width, height: 850 });
      const boxes = await page.evaluate(() => {
        const bar = document.querySelector('.tl-playhead').getBoundingClientRect();
        return [...document.querySelectorAll('.tl-section, #motif-notes span')].map(el => {
          const rect = el.getBoundingClientRect();
          return { x: rect.x - bar.x, width: rect.width, total: bar.width,
            clipped: el.scrollWidth > el.clientWidth, role: el.className };
        });
      });
      const items = [...song.sections, ...song.notes.filter(n => n.motifRole)];
      assert.equal(song.sections.length, 7);
      assert(items.length > 7);
      assert.equal(boxes.length, items.length);
      items.forEach((item, i) => {
        const box = boxes[i];
        assert(!box.clipped, 'clipped ' + item.label);
        assert(Math.abs(box.x - item.startMs / song.durationMs * box.total) < 0.2);
        assert(Math.abs(box.width - item.durationMs / song.durationMs * box.total) < 0.2);
        if (item.motifRole) {
          assert.equal(box.role, 'role-' + item.motifRole);
        } else {
          const role = song.notes.find(n => n.motifRole && n.startMs >= item.startMs &&
            n.startMs < item.startMs + item.durationMs)?.motifRole ?? 'none';
          assert.equal(box.role, 'tl-section role-' + role);
        }
      });
    }
    const pending = page.waitForEvent('download');
    await page.click('#btn-download');
    const download = await pending;
    const bytes = await readFile(await download.path());
    const { tracks } = parseMidi(bytes);
    assert.equal(tracks.flat().filter(e => e.type === 'noteOn').length, song.notes.length);
    await page.click('#btn-stop');
    assert.equal(await page.locator('#playhead-fill').evaluate(el => el.style.width), '0%');
    await page.evaluate(() => { window.starts.length = 0; });
    console.log(genre, song.notes.length, 'voices,', bytes.length, 'MIDI bytes');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser?.close();
  server?.close();
}
