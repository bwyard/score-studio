# Score Studio

Live coding for electronic music. Songs are JavaScript, sound is computed in Rust.

This is the new home of [Score](https://github.com/bwyard/score). It is early: every instrument and effect of the song language makes sound. The app is a first version without an installer, started from this repository.

```
song.js → DSL → resolver → BarPlan → engine (Rust) → speakers
          JavaScript        JSON      60 instruments
```

A song is a function of time. The resolver asks it what happens in a bar and gets the same answer every time, in any order.

## What is here

| Folder | What it does |
|---|---|
| `packages/dsl`, `pattern`, `math`, `musical`, `effects` | What songs import. Moved from the original repository |
| `packages/instruments` | The list of instruments and how each one plays |
| `packages/live` | Decides which bars to send when a song or its seed changes |
| `packages/perform` | Reads songs and plays them through edits. The commands and the app share it. It needs no files and no Node |
| `packages/studio` | What the app does, without a window: the room where a song runs, and playing and editing it |
| `packages/reference` | What every word of a song does, takes and starts at, for the guide, the suggestions and the knobs |
| `packages/edits` | Writes what somebody turns, clicks and adds in the text of a song |
| `apps/studio` | The app: a window with an editor, in Svelte and [Tauri](https://tauri.app) |
| `packages/ui` | The buttons, menus and dialogs of the window, and its colours |
| `packages/play` | The `pnpm play` and `pnpm render` commands |
| `packages/resolver` | Turns a song and a bar number into a `BarPlan` |
| `crates/score-theory` | Note names, scales and chords. The song language gets its tables from here |
| `packages/bar-plan`, `crates/score-plan` | `BarPlan` types for TypeScript and Rust |
| `crates/score-engine` | Turns bar plans into sound |
| `crates/score-effects` | Reverb, delay, chorus, flanger, phaser, distortion, limiter, grains and a body that rings, also for other programs |
| `crates/score-voices` | The instruments, also one note at a time for other programs |
| `crates/score-samples` | Reads sound files |
| `crates/score-device` | Sends the sound to the speakers or to a file |
| `crates/score-host` | The engine and the song files, for the window, and the programs behind `pnpm play` and `pnpm render` |
| `schema/bar-plan.schema.json` | The `BarPlan` format. Both sets of types are generated from it |
| `schema/settings.json` | Everything that can be set on an instrument or effect: range or words, unit, and what it is when nobody sets it. The engine writes it, and the song language is generated from it |
| `examples` | Songs |
| `fixtures` | Reference data for tests. JSON only, no audio |

The [commands](docs/commands.md) and [functions](docs/functions.md) pages explain everything a song can use. They are generated from the code. The [roadmap](docs/ROADMAP.md) lists what comes next and which libraries are used. [ADR 032](docs/adr/032-rust-engine-svelte-studio.md) explains why the port exists and the order of work. [Resolver differences](docs/resolver.md) lists where songs play differently from the original. [Engine](docs/engine.md) explains how sound is made and how edits take effect.

## Working on it

Needs Node 22.15+, pnpm 10 and Rust. On Linux, also `libasound2-dev` and `libwebkit2gtk-4.1-dev`.

```
pnpm install
pnpm typecheck && pnpm lint && pnpm test
cargo xtask tools
cargo xtask check
```

`cargo xtask` alone lists every task. `tools` is needed once, and installs with [cargo-binstall](https://github.com/cargo-bins/cargo-binstall). [Testing](TESTING.md) explains what the tests are for.

### Rust rules, and where they are broken

No `unsafe`, no panics, no unchecked indexing, no silent number conversions, no public item without documentation. `Cargo.toml` and `clippy.toml` hold the full list. The exceptions:

| Where | What | Why |
|---|---|---|
| `tests/audio_thread.rs` | `unsafe` | The only way to count allocations |
| `src/convert.rs` | Number conversions that can lose something | Sound needs them. All of them are here, each with its reason |
| `Effect::step`, `Slot::advance`, `Slot::fill`, `Slot::give`, `Sounding::advance`, `Voice::advance`, `Engine::fill`, `Player::fill` | Change memory in place | Copying every track and note for every sample costs too much. Each instrument still takes its state and returns the next |
| Tests and examples | `unwrap`, `expect`, `panic`, indexing, exact comparisons | A failure there is a failed test |
| CI | Runs on GitHub's machines | Public repository |

## Playing a song

```js
bpm(128)

kick('x*4')
hat('x*8').vol('.4 .2').swing(.2)
pad('<am f c g>').vol(.4)
bass('a2 ~ c3 [a2 e3]').cut('<500 900>').every(4, fast(2))
```

Every line is a track. Text in quotes fills one bar: `x*4` is four hits, `~` a rest, `[a2 e3]` two notes in the time of one, and `<am f c g>` a chord for each bar. Settings take text too: `.vol('.4 .2')` plays the first half of the bar louder, `fm('c3*4').modIndex('1 4 8 2')` gives each note its own brightness, and `.cut('<500 900>')` opens the filter in every second bar. `.layer(sub().oct(-1))` adds a second sound that plays the same notes. Put `//` in front of a line to stop it. [Commands](docs/commands.md) explains the rest.

```
pnpm play song.js
```

[`examples/new-song.js`](examples/new-song.js) is a song to start from.

The sound is worked out 80 ms ahead, so a computer that is busy for a moment is not heard. `--ahead 40` reacts faster, and `--ahead 200` survives more.

Save the file and the change is heard from the next bar. If an edit has a mistake, the old version keeps playing and the mistake is explained. Anything in the song that does nothing yet is named. Add a number to stop after that many bars.

### In a window

```
pnpm studio
```

![Score Studio, with the code on the left, and its tracks and knobs on the right](docs/images/studio-1440.png)

This builds and opens Score Studio: the code, Play, and what each track does. `Ctrl+Enter` plays an edit from the next bar, `Ctrl+.` or `F8` stops, and `Ctrl+Shift+.` or `Shift+F8` is silent at once. While the system asks for a file, the window gets no keys, so stop the music before that if you may need to. The steps light up as you hear them, in the code and in the grid beside it. Each kind of sound has its own colour there, a long note is wide and a loud one is high. Click a step of a drum to put a hit in or take it out, or press `Space` on it. Press `Enter` on a step to find its note in the code, or click it when the track plays notes. Drag the slider of a track to change its volume. Click the name of a track to see its knobs: drag one up or down, slower with `Shift`, or use the arrow keys, and `Escape` puts it back while you hold it. `+ Add a track` writes a new one in the song. All of it is written in the code and heard from the next bar, and `Ctrl+Z` takes it back. A knob shows `in code` where the song moves it by itself, and a click goes there. Tracks can only be added in a song without imports. The large light at the top is the first beat of the bar. Type another tempo beside it and it is written in the song. The line between the code and the tracks can be dragged, or moved with the arrow keys, and stays where you put it. `M` and `S` next to a track write `mute` and `solo` in the song. Unsaved work is there again after a crash. `F1` shows every key.

While you type a word, a short list shows what fits there and what it does. Go to a word with the arrow keys and press `Enter` to take it. Until you do, `Enter` is a new line. `Ctrl+Space` shows the list when you want it. Point at a word in the song, or press `F2` with the cursor in it, to read what it does. `Guide` or `Shift+F2` opens all words with examples, which you can search and put into the song.

A song in the window can use everything a song on the command line can, except its own modules, TypeScript and Node. It runs where it cannot reach files or the network. Each edit starts it in a new place, so what a song keeps on `globalThis` is gone after an edit, while `pnpm play` still has it. What a song writes with `console.log` does not show in the window. Use `pnpm play` to read it. Sound files are read from the drives of this computer. A folder that is opened by its network name, as `\\server\music`, never gives a sound, so give it a drive letter or copy the files. A drive letter for such a folder is your own choice, and then every song can ask that computer for a file. A link that leads to a network name is not followed. With `SCORE_OUTPUT=silent` the app plays without a sound device.

It needs [what Tauri needs](https://tauri.app/start/prerequisites/).

### Writing it to a file

```
pnpm render song.js song.wav 64
```

This writes 64 bars, and one more in which the last notes ring out, to a 24-bit WAV file. With the same seed it is what `pnpm play` plays, at 48 kHz. An earlier file is only replaced once the new one is whole.

### Your own sounds

```js
sample('./samples/clap.wav', '~ x ~ x')
```

Settings go after it: `sample('./samples/break.flac', { rate: 0.9, loop: true })`.

Paths start from the folder the song is in. WAV, AIFF, FLAC, MP3 and Ogg Vorbis work.

### The same every time, or different

Parts that use chance (`.degrade()`, `.stepProb()`, `.humanize()`, and functions that use the `seed` they are given) all follow one number, the seed. The same song with the same seed always sounds the same.

| To get | Do this |
|---|---|
| The same every time | `seed(482913)` in the song |
| Something different each start | Leave the seed out |
| Another version while it plays | Type `new` |
| A version you heard before | Type its seed, or start with `--seed 482913` |
| Something different, from a song with a seed | Start with `--seed new` |
| One part that never changes | `.seed(7)` on that part |

The seed is always shown. Saving the song keeps it, unless you write a different one in the song. `Math.random()` in a song follows the seed too.

After changing the schema, a command or its comment, run `pnpm generate`. After an intended change to plans, run `pnpm vitest run -u` and read the diff in `fixtures`.

## License

Apache 2.0. See [LICENSE](LICENSE).
