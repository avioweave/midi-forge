# AvioWeave MIDI Forge

Lightweight procedural instrumentals for AvioWeave radio stations, generated from random seeds —
brought over from Kognabo's existing MIDI generator (not yet located/transplanted, see below).

Part of the [AvioWeave](https://github.com/avioweave) family.

> **Working codename — not yet confirmed by Lewis.**

## Status: source not yet located
Lewis described a complex MIDI generator with random seeds that already exists under Kognabo.
Checked on Kaylee: `~/dev/kognabo` only has `calliope-run` (a steamboat sim, unrelated), and the
live `radio.kognabo.com` site hosts only pre-rendered audio stems with no generator source present.
**Have not yet found the actual generator code** — need Lewis to point at where it lives (a Forgejo
repo not cloned locally, the Mac body, or private storage) before any real porting work starts.

## Vision once the source is found
- Bring over the existing seed-driven generation logic as-is first (verify it still produces the
  same output for a given seed — a determinism regression here would be a real loss)
- Lewis's own stated gap: it doesn't yet cover different genres. Extending to multiple genres
  (matching [Airwaves](https://github.com/avioweave/airwaves)' planned stations — 80s, lounge jazz,
  aerobics, etc.) is the real scope addition here, not a port-and-done
- Feeds Airwaves' instrumental beds directly; shares format conventions with
  [Sound Forge](https://github.com/avioweave/sound-forge) where it makes sense
