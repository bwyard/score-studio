# Engine

`crates/score-engine` turns bar plans into sound. `Engine::step` takes the engine and returns one stereo frame and the next engine. It never allocates, reads a clock or draws an unseeded random number, so the sound depends only on the bars played and the time.

```
prepare(plan) → Bar → Feed → Player → speakers
app thread, may allocate      audio thread, may not
```

`Player::fill` is the `HARDWARE BOUNDARY`: the only place that writes into a buffer the operating system owns.

## How bars change

- A bar can be sent again for the same bar number. The last one sent wins, so an edit takes effect at the next bar line even with bars already queued.
- When no bar has arrived in time, the last one plays again and the song keeps its place.
- Notes keep the settings they started with. An edit changes the next note, and a note that is already playing carries over the bar line untouched.
- A removed track rings out. A muted one goes quiet in 5 ms.
- `Feed::next_played` reports every bar line. That log and the bars that were sent reproduce a live set sample for sample.

## Instruments

`kick909`, `hihat808`, `hihatopen808` and `bass-303`. Settings, times and envelope shapes follow the original. Other instruments and all effects are left out of the sound for now. `prepare` lists them, along with any setting that does nothing on its instrument.

What differs from the original:

- **Oscillators are band-limited**, so high notes have far fewer false tones.
- **The 303 plays one note at a time.** A new note cuts the last one off in 3 ms, and a slide glides without starting the envelopes again. The original started a new voice for every note, and slides did not reach it.
- **Accents are audible by default.** `accentAmount` defaults to 1.5. In the original it was 1, which made an accented note slightly quieter.
- **At most four hits of a drum overlap.** A fifth cuts off the oldest.
- **The output is limited per sample** instead of by a compressor: untouched up to 0.8, then bent so it never passes 1.

Low-pass and high-pass resonance is in decibels, as in Web Audio.

## Load

`cargo run --release -p score-engine --example load` measures it with every track on every 16th note at 140 BPM, which is heavier than a song. On the development PC 32 tracks take about 20% of real time. ADR 032 allows 25%.
