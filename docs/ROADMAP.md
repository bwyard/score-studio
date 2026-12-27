# Roadmap

The goal is to play a real live set with Score. The order below puts what a set needs first.

A step is done when it can be heard from a song and a test proves it. Code that no song can reach does not count.

## Where things stand

Songs, seeds and live editing work. The engine plays all 60 instruments and every effect. Anything a song asks for that does nothing is named when it plays.

| Step | What you can do after it | Status |
|---|---|---|
| 1. Basic sounds | Play all ten example songs: kick, snare, hi-hat, synth, samples, theremin, sax, distortion, delay | Done |
| 2. Movement | Sweep any setting over time, and duck the bass under the kick | Done |
| 3. Mixing | Use the remaining effects, sends, groups and EQ | Done |
| 4. Richer songs | Play chords and layers in one part, run several patterns at once, and use live commands such as mute and solo | Done |
| 5. The app | Write and play in a window with an editor and visuals. Then the listening test in [ADR 032](adr/032-rust-engine-svelte-studio.md) | A first version works. The listening test is still to come |
| 6. All instruments | Use every instrument the original has, and record a set. Export to a file works | All instruments play. Recording a set is still to come |
| 7. On stage | Control Score with MIDI hardware and sample live. Then play the first real set | |
| 8. Your own synths | Write a new sound in the song itself, as a formula of its phase and the time. The engine works it out, so it plays without dropouts and sounds the same every time | |

Later: DJ decks, clips, the Produce mode, plugins, playing together.

ADR 032 allows only prototype work until its gate has passed. Steps 1 to 4 go past that. They come first because the listening test means more with whole songs than with three sounds. The gate still decides whether the app replaces the original.

## Words for sounds

Songs should use the words musicians use. In a study of 2694 settings saved by 263 music producers ([Stables and others, 2016](https://www.open-access.bcu.ac.uk/4105/)), some words belong almost entirely to one kind of effect:

| Effect | Words used most, with how often |
|---|---|
| EQ | warm (440), bright (424), air (16), clear (16), thin (12) |
| Compressor | punch (27), smooth (17), soft (15) |
| Distortion | crunch (23), warm (20), fuzz (6) |
| Reverb | room (30), air (13), big (11), hall (9), small (9) |

`crunch` and `room` are commands, and so are these:

| Command | What the study says it does |
|---|---|
| `warm` | A boost around 500 Hz, and less of the highs |
| `thin` | A boost around 5 kHz |
| `bright` | EQ. The paper gives no curve for it. More above 4 kHz for now, still to be tuned by ear |
| `punch`, `smooth`, `soft` | Compression, from strong to light |
| `hall` | A larger room |

`push` and `lay` take milliseconds. Players shift notes by 0 to 50 ms or more to sound pushed or laid back, depending on instrument, tempo and style ([Sioros and others, 2019](https://archives.ismir.net/ismir2019/paper/000095.pdf)).

## Compared with SuperCollider

SuperCollider has been the reference for this kind of work for over twenty years, so it is the right thing to measure against.

| | SuperCollider | Score |
|---|---|---|
| Sounds available | Hundreds of building blocks | 60 instruments today |
| Making a new sound | Written in the same language as the music | Needs Rust today |
| Sound routing | Buses and ordered groups | Buses and sends, ordered by the resolver |
| Cost of slow-moving signals | Worked out once per block of 64 samples | Movement is worked out for every 16th sample |
| Several processor cores | Yes, with `supernova` | Yes, for tracks. Buses are still one after the other |
| Start of a note | On a block boundary, unless the sound uses `OffsetOut` | On the exact sample, always |
| Same set twice | Random generators can be seeded. Live timing depends on the clock and on when messages arrive | Bit for bit the same from the song, seed and log |
| Saving the sound mid-note and carrying on | Not found in its documentation | Yes, and tested |
| Licence | GPL 3 or later | Apache 2.0 |

SuperCollider is well ahead on sounds, routing and making new sounds. Score is ahead on repeatability, which is the point of the project: a song is a pure function of time.

### Decision: no SuperCollider backend

The original roadmap planned one. It is dropped, for three reasons:

- With two engines, a song would sound different depending on which one played it.
- The claim that a performance can be replayed exactly would stop at the edge of another program.
- Its licence would allow it only as a separate program that people install next to Score.

Its ideas are not covered by the licence, and four of them are worth taking:

| Idea | Step |
|---|---|
| Work out slow-moving signals less often than every sample | 2 |
| Buses and groups that are processed in a fixed order | 3 |
| Render to a file with exactly the code that plays live | 6 |
| Describe a new sound in the song language | 8, open question 5 in ADR 032 |

Sending notes from Score to a running SuperCollider would be a small addition later, through OSC. It would be an output, like MIDI.

## Proven libraries first

If a good library exists, use it. It has to pass these checks, because the engine's guarantees depend on them:

1. Its licence allows use in an Apache 2.0 app.
2. It never allocates or locks while playing.
3. It is seeded, and shares no hidden state between notes.
4. Its state can be copied, so that a save continues exactly.
5. It gives the same samples for any block size.

The tests of the [engine](https://github.com/bwyard/score-engine) check allocation and 3 to 5 for whatever is inside the engine. Licences and locks have to be checked by reading.

| Job | Library | Licence | Step |
|---|---|---|---|
| Sound output | `cpal` | Apache 2.0 | In use |
| Passing bars to the audio thread | `rtrb` | MIT or Apache 2.0 | In use |
| Oscillators, envelopes, filters, seeded noise | `prime` | Ours | In use |
| Reading WAV, MP3, OGG and FLAC | `symphonia` | MPL 2.0, fine when unmodified | In use |
| Changing sample rate | `rubato` | MIT or Apache 2.0 | In use |
| Reverb, chorus, phaser, limiter | None. Short functions of our own in `score-effects` and `score-engine` | Ours | In use |
| Strings, FM, chords, 808-style drums | `mi-plaits-dsp`, a port of Mutable Instruments Plaits | MIT | 6, trial |
| Writing WAV | `hound` | Apache 2.0 | In use |
| MIDI | `midir` | MIT | 7 |

Not used after all:

- **`fundsp`** was planned for the effects. Each one is short, has to follow the time in the song, and has to change its settings without losing its echoes, so the engine has its own.

Known limits of the one on trial:

- **`mi-plaits-dsp`** draws all noise from one generator shared by the whole program, so it fails check 3. Its tuned sounds can be used. Its snare and other noisy sounds cannot, until each note can have its own generator. It is also tuned for 48 kHz.

Not usable because of their licence: SuperCollider and SuperSonic (GPL, AGPL), Strudel's `superdough` (AGPL), `synfx-dsp` (GPL) and Ableton Link through `rusty_link` (GPL).

The basic drums and synth in step 1 are not taken from a library. Each is a short recipe that existing songs already depend on, built from `prime`.
