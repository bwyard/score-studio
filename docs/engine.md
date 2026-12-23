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

`kick`, `snare`, `hihat`, `synth`, `sax`, `theremin`, `kick909`, `hihat808`, `hihatopen808` and `bass-303`. Settings, times and envelope shapes follow the original. Other instruments are left out of the sound for now. `prepare` lists them, along with any setting or word that does nothing on its instrument.

What differs from the original:

- **Oscillators are band-limited**, so high notes have far fewer false tones.
- **The 303 plays one note at a time.** A new note cuts the last one off in 3 ms, and a slide glides without starting the envelopes again. The original started a new voice for every note, and slides did not reach it.
- **Accents are audible by default.** `accentAmount` defaults to 1.5. In the original it was 1, which made an accented note slightly quieter.
- **At most four hits of a drum overlap.** A fifth cuts off the oldest.
- **The output is limited per sample** instead of by a compressor: untouched up to 0.8, then bent so it never passes 1.

- **`Kick` reads `synth: { frequency, pitchDrop }`.** The original took these settings and ignored them.
- **`Kick` volume is applied once.** The original applied it twice, so 0.5 came out as 0.25.
- **A `Synth` note is one release longer.** Its release starts when the note ends. In the original it finished there.
- **A theremin glides between notes** in 50 ms, or in its `glide` time. New vibrato settings are heard from the next bar.

Low-pass and high-pass resonance is in decibels, as in Web Audio. Band-pass resonance is a plain ratio.

## Effects

`distortion` and `delay`, in the order the song lists them. A track's volume comes after its effects, so turning it down does not change how it sounds. In the original, the `gain` of a synth also set how hard it was distorted.

- **A delay is the sound's own past:** `y(t) = x(t) + feedback × y(t − d)`. It keeps a list of recent values that is only ever added to. Effects take their state and return the next one, as voices do.
- **Echoes carry on** over bar lines, and after their track is removed. An effect has ended when nothing above -100 dB can follow.
- **Edits do not click.** The step an edit would cause is spread over 5 ms. A new delay time keeps the echoes, unless it needs more memory than the effect has.
- **Memory comes with the bar.** `prepare` sets it aside, and the audio thread swaps it with what it no longer needs. That goes back with the bar and is freed on the app thread.
- **Distortion adds few false tones.** It uses the average of the curve between two samples (antiderivative anti-aliasing).

## Load

`cargo run --release -p score-engine --example load` measures it with every track on every 16th note at 140 BPM, which is heavier than a song. On the development PC 32 tracks take about 20% of real time. ADR 032 allows 25%.
