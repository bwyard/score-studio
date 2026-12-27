# Testing

Every change starts with a test that fails. A bug fix keeps the test that showed the bug.

## What can go wrong, and what catches it

| Risk | Caught by |
|---|---|
| A sample that hurts: too loud, or not a number | `properties.rs` plays random plans with absurd numbers. The `plan` fuzz target plays random text |
| The same song sounds different the second time | `thesis.rs`, `properties.rs` |
| A dropout, because the audio thread waited for memory | `audio_thread.rs` counts allocations while playing |
| A dropout, because the engine is too slow | `cargo run --release -p score-engine --example load`. By hand, see below |
| A click after an edit | `bars.rs`, `effects.rs` |
| An instrument or effect that does not do what its settings say | `voices.rs`, `basic_voices.rs`, `effects.rs`, and the tests in each file of `src/effects` |
| A note played by hand that clicks, hurts, never ends or is lost | `crates/score-voices/src/live/tests.rs` plays every instrument, turns every knob to its ends and makes calls in random order. `stack.rs` in the same crate plays them all on a small stack, and `audio_thread.rs` counts allocations |
| Many notes played by hand: one that is stuck, a click when one makes room for another, a sum that is too loud | `crates/score-voices/src/live/notes/tests.rs` presses, lets go and turns in random order, in blocks of random size |
| Sound that gets lost, doubled or late on its way through a bus | `buses.rs` in the engine, `buses.test.ts` in the resolver |
| A drum that no longer sounds like its machine | `real_drums.rs` compares it with numbers measured from recordings |
| An instrument whose tone changes without anybody meaning it | `timbres.rs` compares ten frequency bands of every instrument, from the front of a note to its end, with `fixtures/timbres.json` |
| A sound file that plays wrong, or is damaged | `files.rs` writes its own files and damages them at random. `samples.rs` plays them through the engine |
| A setting that does nothing, without a word | `basic_voices.rs`, `effects.rs`, `conduct.rs` |
| An example song that no longer plays in full | `examples.rs` |
| A file that is not what plays live | `render.rs` compares them sample for sample |
| Movement that jumps at a bar line or when a bar is late, clicks, or goes the wrong way | `movement.rs` measures level, pan, pitch and filter against the formula. `movement.test.ts` checks that every source joins up from bar to bar, and `live.test.ts` that a swell added while playing starts with the edit |
| Ducking that is late, clicks, or follows the wrong track | `ducking.rs` measures the level against the formula, sample for sample |
| A song that sounds different after a change: late or wrong notes, another balance, an overdriven output | `songs.rs` renders 64 bars of every example and measures them |
| A set that drifts: late after an hour, or slowly louder, quieter or duller | `bars.rs` plays an hour. `songs.rs` compares every repeated bar with the first time it played |
| A command that plays other beats than it says | `language.test.ts` has the beats of every timing command over several bars |
| Documentation that is missing, wrong or out of date | `docs.test.ts` runs every example, compares the pages with the code, and checks the defaults that the pages give as a value. `options.rs` plays the options that shape the sound with their defaults and at both ends of their ranges, and `fixtures/unmoved.json` lists the instruments on which a command does nothing. Whether a description in words is right, no test can tell |
| A command the engine quietly ignores | `commands.rs` gives the engine every documented example. `fixtures/ignored.json` lists what it leaves out, and the pages say so |
| TypeScript and Rust disagree about a plan | `plans.rs` reads every plan the resolver wrote |
| A value that a command suddenly takes, or no longer takes | `told.test.ts` tries some 140 values on every check and compares with `fixtures/told.json` |
| Music that stops after a mistake in an edit | `conduct.rs` |
| An engine that gets a quarter slower, or no longer shares its work between cores | `tools/speed.mjs`, on every push |
| Reading a song, completing or explaining it that gets slow in a long song | The `speed.test.ts` files, by themselves with `pnpm test:speed`, because they fail on a busy computer |
| A dependency with a known hole or an unsuitable licence | `cargo xtask deny` |
| A window that plays something else than the command line | `same-as-command-line.test.ts`, in Node and in the workers of the app: every example, every documented command, every name a song can import, and edits. Both have to send the engine the same lines |
| An edit in the window that stops or breaks the music: a mistake, a loop without an end, many edits at once | `conductor.test.ts` for every order of events, `playing.spec.ts` in the built window |
| Work that is lost after a crash, a full disk or a click on another song | `files.rs` in `score-host`, `desk.test.ts`, `files.spec.ts` |
| A song that reads files, uses the network or controls the app | `room.spec.ts` lets a song try |
| A light in the code at the wrong step, or before it is heard | `lights.test.ts`, `editor.test.ts`, `seeing.spec.ts` |
| A word from the guide that breaks the song | `placing.test.ts` puts words at every place in the first song |
| A window that somebody cannot see, read or use with the keyboard | `everybody.spec.ts` checks every state at three sizes with axe, in Chromium and WebKit |
| Two sounds with a colour that some people cannot tell apart | `colours.test.ts` compares all of them as four kinds of eyes see them, and measures their contrast |
| A test that passes whatever the code does | `cargo xtask mutants` for the engine, `pnpm mutants` for the resolver and what the window decides |

The tests of the engine are one program, `crates/score-engine/tests/engine`, with a file for each subject. A new file is a `mod` in its `main.rs`. As programs of their own each had to be linked after every change, and mutation tests do that hundreds of times. `audio_thread.rs` stays apart, because it counts what the whole program allocates.

## What no test covers

- **Whether it sounds good.** The tests check numbers. Someone has to listen: `pnpm render` writes any song to a file.
- **The app as a whole.** The tests of the window have a made-up Tauri behind them, and those of `score-host` a made-up window and device. Before a release, start the app on Windows, macOS and Linux, and play, edit, save and open a song.
- **A window that is hidden on macOS.** The app asks the system not to slow it down there, because the window sends the next bars. That was not tried on a Mac: hide the window for a few minutes and listen.
- **Real audio devices.** `conduct.rs` plays through a made-up one. Before a release, play a song on Windows, macOS and Linux.
- **How fast it is on a real computer.** CI only compares: with `main` on the same machine, and all cores with one. Run the `load` example for real numbers: 32 tracks have to stay under 25% of real time.

## Running

| Command | When |
|---|---|
| `cargo xtask check` | Before a push. Format, lints, tests, dependencies |
| `cargo xtask test-repeat 5` | After adding a test that uses threads or time |
| `cargo xtask mutants` | After changing the engine. With `XTASK_BASE_REF=origin/main`, only what changed |
| `pnpm test:window` | After changing the window. Needs its browsers once: `pnpm --filter @score/studio-app exec playwright install chromium webkit` |
| `pnpm mutants` | After changing the resolver or `packages/studio`. The first time takes about half an hour, and after that only what changed is tried |
| `pnpm mutants:reference` | After changing completion, help or search |
| `cargo xtask coverage` | To find code no test reaches. `pnpm test:coverage` does it for TypeScript, without `packages/ui`: its tests run in a browser |
| `cargo xtask fuzz plan 300` | After changing how plans are read. Linux and macOS only |
| `pnpm typecheck && pnpm lint && pnpm test` | Before a push that touches TypeScript |
| `pnpm test:speed` | After changing the resolver, completion or help. With nothing else running |

CI runs these too, all but `pnpm mutants:reference`, which takes several minutes: run that yourself. Once a week it fuzzes for half an hour and mutates everything.

When the engine learns something new, run `SCORE_UPDATE=1 cargo test -p score-engine --test engine commands::`, then `pnpm generate`, and the pages stop saying that it does nothing yet.

After an intended change to how something sounds, run `SCORE_UPDATE=1 cargo test -p score-engine --test engine -- songs:: timbres::` and read the diff in `fixtures/balance.json` and `fixtures/timbres.json`. They are in decibels per frequency band.

A random plan that failed is stored in `properties.proptest-regressions` and tried first from then on. Commit it. A plan that crashed the fuzz target becomes a test.
