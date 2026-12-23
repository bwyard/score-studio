# ADR 032 — Rust Audio Engine and Svelte Studio

**Status:** Accepted
**Date:** 2026-12-22

## Context

Score is the proof of a claim: **a song is a pure function of time.** Correct audio needs no STORE and no JUMP, only APPEND and ADVANCE.

Today that holds in the DSL and stops there. Below it, the engine schedules changes on Web Audio, a stateful API Score does not control. The thesis notes name this gap and the way to close it: a Score-owned engine built on Prime, where each sample is computed from the previous state.

So the main reason for this port is to carry the thesis from the song file down to the sample. Performance and sound follow from owning that layer.

The current design: audio runs on `node-web-audio-api`, a Node binding over a Rust implementation of Web Audio. Score Studio is an Electron and React app, and the song engine runs in Electron's main process alongside IPC, file handling and song evaluation.

Three things push against this design:

1. **Cost per hit.** Percussion builds a new node graph on every trigger. An 808 hi-hat hit creates ten nodes. An offline benchmark (16th notes at 140 BPM, 100 ms lookahead, one development PC) measured rendering time as a share of real time:

   | Tracks | New nodes per hit | Pre-rendered buffer |
   |---|---|---|
   | 8 | 15.5% | 2.9% |
   | 20 | 54.9% | 6.9% |
   | 32 | 106.1% | 14.5% |

   Pre-rendering fixes the cost for one-shot drums. It does not help voices whose sound changes while they play, such as a 303 filter sweep.

2. **Sound design is limited to Web Audio's nodes.** Ladder and other non-linear filters, oversampled drive and analog-style drift need custom per-sample code.

3. **The claim cannot be tested.** With Web Audio in the middle, no test can show that a sample depends only on the song and the time.

Most of the interface is still to be built. Live Code works, while Produce and DJ Set are mostly placeholders, so changing UI framework costs less now than it will later.

## Decision

### The thesis is the design constraint

Each layer is written as the four temporal operations:

| Layer | LOAD | COMPUTE | APPEND | ADVANCE |
|---|---|---|---|---|
| Song (JS) | nothing | describe the song | none | none |
| Resolver (JS) | song, bar, seed | pattern and note functions | one `BarPlan` | next bar |
| Engine (Rust) | previous state, plan | one step of each voice | one sample | next sample |

The song itself has no clock. Time enters only as an argument.

**A live performance is a song plus a log.** Every edit, MIDI message and tempo change is appended to a log with the bar or sample where it takes effect. The sound is then a pure function of the song, the seed, the log and time. Replaying the log reproduces the performance, and undo appends an entry instead of erasing one.

**STORE is allowed in one place:** the device callback, which must write into a buffer the operating system owns. It is marked `HARDWARE BOUNDARY`.

These tests make the claim checkable. They run in CI from the first voice onward:

| Test | What it shows |
|---|---|
| Rendering twice gives identical samples | Output depends only on its inputs |
| Any block size gives identical samples | The device does not influence the song |
| A 4-bar render is the exact start of an 8-bar render | Time only adds to the output |
| Stopping, saving the state and continuing matches an unbroken render | State is passed forward and nothing is hidden |
| Replaying a log reproduces a live set | A performance is also a function of time |

Identical means bit for bit on the same build and platform. Floating-point functions can differ slightly between platforms.

### Two tracks

- **Track A, tester release:** ship the current Electron app to testers, including the pre-rendered percussion fix.
- **Track B, port:** build a Rust engine and a Tauri and Svelte 5 app. The prototype gate below must pass before any work beyond the prototype.

After the tester release, the current app receives fixes only. New modes are built in the new app.

### New repository

The port gets its own repository, with a Rust workspace and a pnpm workspace side by side.

| Moves to the new repository | Replaced |
|---|---|
| `dsl`, `pattern`, `math`, `musical` | `core`, `components`, `effects`, `mixer`, `modulation`, `instruments` |
| `midi`, `session`, `sequencer` timing logic, reviewed as they move | the engine and renderer in `cli` |
| `visuals`, reviewed as it moves | `gui` |

About a third of the current source moves and two thirds is replaced. A separate repository keeps the tester build stable and leaves the Electron-era dependencies behind.

The cost is two copies of the DSL. To limit drift, the DSL in this repository is frozen after the tester release except for fixes, and each fix is applied to both.

### Code as music does not change

The song file is the notation, and it stays JavaScript or TypeScript. Chain methods, pattern functions, live editing and code as the source of truth all remain. A song that runs today should run unmodified.

This works because songs already describe sound and never touch the audio API. Rust replaces what sits below the DSL, not the DSL.

Two things do change:

- **Adding an instrument to Score** means writing Rust, where today it means writing TypeScript. Song authors are unaffected, contributors are not. Describing new voices as data from JavaScript is an open question below.
- **Unseeded randomness has to go.** `Math.random()` inside a song breaks the claim. The song environment will supply a seeded version.

### The boundary: songs stay JavaScript, Rust receives data

ADR 005 stands. Songs are plain ES modules and are never compiled.

```
song.js → DSL → SongDefinition → resolver (JS) → BarPlan → engine (Rust) → audio device
```

Some descriptor fields can hold functions: `_pattern`, `_mask`, `_applyFn`, `_mapNotesFn` and `_every.fn`. Pattern functions receive the step, bar and seed. `.apply()` and `.mapNotes()` callbacks receive the bar, BPM, step count and seed. `.every()` callbacks receive only the pattern. All are meant to return the same output for the same input, though JavaScript cannot enforce that.

The **resolver** calls these functions ahead of playback and emits a `BarPlan`: plain data that lists the notes, parameters and effects for one bar. No JavaScript runs on the audio thread, and Rust never calls back into JavaScript.

- The resolver keeps several bars queued. The prototype sets the number.
- A live edit replaces the queued bars from the next bar boundary, as in ADR 007.
- If the resolver falls behind, the engine repeats the last bar and does not stop. The repeat is appended to the log, so a replay still matches.
- `BarPlan` is versioned and has one schema, from which both the TypeScript and Rust types are generated.

Song code must stay isolated from the file system, network and app APIs, as in ADR 008. In the app it runs in a worker inside the webview under a strict content security policy. The CLI needs a JavaScript runtime. Whether it keeps Node or embeds one is an open question.

### Engine

- **Prime supplies the maths, Score owns the instruments.** General per-sample primitives go in Prime. Score's voices, effects and mixer stay in Score.
- **Prime gaps:** resonant filters, delay lines, a compressor step and anti-aliased oscillators. `osc_step`, `adsr_step`, one-pole filters and seeded randomness already exist.
- **Block rendering:** `prime-render` returns a new buffer and does not return the final state. Live audio needs a version that continues from the previous state and fills the device's buffer.
- **The device callback is the hardware boundary.** It may write to the output buffer. It may not allocate, lock or wait. Everything above it is a pure step function.
- **All randomness is seeded** from the song.

### Studio

Tauri 2 with Svelte 5 runes. The original repository's accessibility rules apply unchanged. Code remains the source of truth, so `codePatcher` moves with its tests.

## Test-driven approach

Tests are written first at each layer. The existing app acts as the reference.

| Layer | Test written first |
|---|---|
| Prime primitives | Known signals: tuning, filter response, envelope timing, aliasing limits |
| Voices | Properties: pitch, decay time, spectral balance, no clicks, no NaN, same seed gives same output |
| Resolver | Recorded `BarPlan` fixtures from the existing example songs, plus property tests |
| Engine | The five thesis tests above |
| Audio thread | A test allocator that fails on any allocation in the callback |
| Performance | Benchmark of the 32-track song, compared with a stored baseline |
| Studio | Component tests with axe, then the existing e2e scenarios |

Two rules follow from this:

- **Do not test for sample equality with Web Audio.** The new voices are meant to sound better. Tests compare measured properties, and listening decides taste.
- **Store measurements, not audio.** Score does not bundle audio files, so reference fixtures are JSON.

The 106 e2e scenarios carry over as behaviour. Their Playwright and Electron harness does not, and Tauri needs a different driver.

## Prototype gate

One song with a 909 kick, 808 hi-hat and 303 bass, played from an unmodified song file through a minimal Tauri window with a text editor.

It passes only if all of these hold:

1. All five thesis tests pass.
2. A 32-track version plays for 10 minutes on the development PC with no dropouts.
3. Rendering that version takes under 25% of real time on one core.
4. An edit is heard at the next bar boundary, with no gap or click.
5. A pattern function, `.every()` and `.apply()` all work.
6. The callback makes no allocations.
7. Bree prefers the new sound, or cannot tell the two apart, in a level-matched blind comparison. At least one of the three voices must be preferred.

If any of 1 to 6 cannot be met, the port stops and Score stays on the current stack. If only 7 fails, revise the voices and listen again before deciding.

The prototype leaves out effects other than one filter and drive, the mixer UI, MIDI, export and installers.

## Order of work

**Track A: testers**

1. Merge the tester release PR.
2. Pre-render one-shot percussion, tests first, with several variations for noise-based drums so repeats do not sound identical. This fits the thesis: a drum hit is a pure function of its settings and seed, so it can be computed once and reused.
3. Seed the remaining unseeded randomness and add a content security policy.
4. Agree on onboarding (ADR 025), then build and send the installer.

**Track B: port**

1. `BarPlan` schema and resolver, against recorded fixtures.
2. Prime additions: resonant filter, anti-aliased oscillator, block rendering.
3. Three voices and the device callback.
4. Minimal window, then the gate.
5. After the gate: remaining voices, effects and mixer, CLI and export, Live Code in Svelte, then the other modes.

Track B step 1 does not depend on Track A. Tester bugs take priority over Track B.

## Consequences

**Positive**

- The thesis can be tested from the song file to the sample.
- Synthesis is no longer limited to Web Audio's nodes.
- Audio runs separately from song evaluation and the UI.
- The app no longer bundles Chromium or Node.

**Negative**

- Score takes on work Web Audio does today: device handling, sample-rate changes and denormals.
- Tauri uses each platform's own webview, so Monaco and canvas need testing on Windows, macOS and Linux.
- Two DSL copies exist until the old app retires.
- Installers and updates (ADR 019) must be reworked for Tauri.

**ADRs to revise if the gate passes:** 002, 008, 009, 010 and 019.

## Alternatives considered

- **Keep the current stack and only pre-render percussion.** Fixes the known static at low cost and is the fallback if the gate fails. Synthesis stays limited to Web Audio's nodes.
- **Rust engine as a Node addon inside the current Electron app.** Smaller step with most of the audio benefit. Worth choosing if the engine passes the gate and Tauri does not.
- **Port in this repository.** One DSL copy and easy comparison, but old and new stacks share dependencies, CI and releases for the whole port.
- **Compile songs to Rust or WebAssembly.** Breaks ADR 005 and instant live editing.

## Open questions

1. Repository name, and whether it is public from the start.
2. Does the CLI keep Node or embed a JavaScript runtime?
3. Which platforms do the first testers use?
4. ~~Does the SuperCollider backend (Phase 12c) still have a purpose once Score has its own engine?~~ No. The [roadmap](../ROADMAP.md#compared-with-supercollider) gives the comparison and the reasons.
5. Can a new voice be described as data in JavaScript, so that sound design is also code as music?
