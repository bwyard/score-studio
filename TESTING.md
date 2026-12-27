# Testing

Every change starts with a test that fails. A bug fix keeps the test that showed the bug.

## What can go wrong, and what catches it

The engine has [tests of its own](https://github.com/bwyard/score-engine/blob/main/TESTING.md) for the sound. `crates/score-host/tests/language` plays what the song language writes with the version of the engine that is used here.

| Risk | Caught by |
|---|---|
| Sound that gets lost, doubled or late on its way through a bus | `buses.test.ts` |
| An example song that no longer plays in full | `examples.rs` |
| Movement that jumps at a bar line or when a bar is late, clicks, or goes the wrong way | `movement.test.ts` checks that every source joins up from bar to bar, and `live.test.ts` that a swell added while playing starts with the edit |
| A song that sounds different after a change: late or wrong notes, another balance, an overdriven output | `songs.rs` renders 64 bars of every example and measures them |
| A command that plays other beats than it says | `language.test.ts` has the beats of every timing command over several bars |
| Documentation that is missing, wrong or out of date | `docs.test.ts` runs every example, compares the pages with the code, and checks the defaults that the pages give as a value. `options.rs` plays the options that shape the sound with their defaults and at both ends of their ranges, and `fixtures/unmoved.json` lists the instruments on which a command does nothing. Whether a description in words is right, no test can tell |
| A command the engine quietly ignores | `commands.rs` gives the engine every documented example. `fixtures/ignored.json` lists what it leaves out, and the pages say so |
| Lists or types that are from another version of the engine | `engine_files.rs` compares the copies with the version in `Cargo.toml` |
| A value that a command suddenly takes, or no longer takes | `told.test.ts` tries some 140 values on every check and compares with `fixtures/told.json` |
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
| A test that passes whatever the code does | `pnpm mutants` for the resolver and what the window decides |

## What no test covers

- **Whether it sounds good.** The tests check numbers. Someone has to listen: `pnpm render` writes any song to a file.
- **The app as a whole.** The tests of the window have a made-up Tauri behind them, and those of `score-host` a made-up window and device. Before a release, start the app on Windows, macOS and Linux, and play, edit, save and open a song.
- **A window that is hidden on macOS.** The app asks the system not to slow it down there, because the window sends the next bars. That was not tried on a Mac: hide the window for a few minutes and listen.
- **Real audio devices.** The tests play through made-up ones. Before a release, play a song on Windows, macOS and Linux.

## Running

| Command | When |
|---|---|
| `cargo xtask check` | Before a push. Format, lints, tests, dependencies |
| `cargo xtask test-repeat 5` | After adding a test that uses threads or time |
| `cargo xtask mutants` | After changing `score-host`. With `XTASK_BASE_REF=origin/main`, only what changed |
| `pnpm test:window` | After changing the window. Needs its browsers once: `pnpm --filter @score/studio-app exec playwright install chromium webkit` |
| `pnpm mutants` | After changing the resolver or `packages/studio`. The first time takes about half an hour, and after that only what changed is tried |
| `pnpm mutants:reference` | After changing completion, help or search |
| `cargo xtask coverage` | To find code no test reaches. `pnpm test:coverage` does it for TypeScript, without `packages/ui`: its tests run in a browser |
| `pnpm typecheck && pnpm lint && pnpm test` | Before a push that touches TypeScript |
| `pnpm test:speed` | After changing the resolver, completion or help. With nothing else running |

CI runs these too, but `pnpm mutants` only once a week, and `pnpm mutants:reference` and `cargo xtask mutants` never: run those yourself.

When the engine learns something new, run `SCORE_UPDATE=1 cargo test -p score-host --test language commands::`, then `pnpm generate`, and the pages stop saying that it does nothing yet.

After an intended change to how something sounds, run `SCORE_UPDATE=1 cargo test -p score-host --test language songs::` and read the diff in `fixtures/balance.json`. It is in decibels per frequency band.

