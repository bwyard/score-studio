# Resolver

`resolveBar(song, bar)` returns everything the song plays in that bar as plain data. It is the only place that runs the song's own functions.

It keeps nothing between calls. Bar 100 gives the same plan whether or not bars 0 to 99 were resolved first, so a live edit can take over at any bar.

## How it is tested

`fixtures/recorded` holds the note times and pitches that the original sequencer produced for every example song and for one song that uses each drum timing method. The resolver must match them to nine decimal places. `tools/record-fixtures.mjs` makes these files.

`fixtures/plans` holds the resolver's own output: every different bar in the first 64 of each example. `fixtures/order.json` says which of them plays when. The Rust tests read it, so both languages are checked against the same data.

## Where songs play differently from the original

The first group fixes faults in the original:

- **Chained patterns keep their pitch.** `Bass303('A2').euclidean(5)` plays A2. The original played 1 Hz.
- **Drums accept a props object.** `Kick({ pattern, volume })` plays its pattern. In the original it was silent.
- **Function patterns work on melodic instruments**, so `.fast()`, `.rev()` and `.shift()` do too. The original replaced them with a default pattern.
- **`.every()`, `.apply()`, `.phase()` and `.repeat()` work on function patterns.**
- **A pattern of plain hits keeps the notes.** `Bass303().notes(['C3', 'E3']).pattern([1, 0, 1, 0])` plays C3 and E3.
- **`.invert()` and `.palindrome()` work on function patterns** and on the default pattern.
- **`.accent()` and `.slide()` reach the notes** on the 303.
- **Descending arpeggios** walk down the chord. The original repeated the first note.
- **`.seed()` on a part** changes that part.
- **`Track(part, { volume, pan, mute, solo })`** is applied.
- **Envelope times on melodic parts** set the note length.

The second group is a choice:

- **`.apply()` and `.mapNotes()` run for every bar** and receive the current bar. The original ran them once, with bar 0.
- **`.humanize()` never moves a hit before its bar line.** A bar cannot change the bar before it, so an early downbeat lands on the beat.
- **Mute and solo hold through an arrangement.** In the original, a section change could unmute a muted part.
- **Fades change in straight lines within each bar.**
- **`.duckWith()`, `.pumpWith()`, `.swellWith()` and `.sidechain()` work.** The original ignored them. They follow a part, or a name: `.duckWith(kick)` or `.duckWith('kick')`. A name is compared with the names given by `.name()`, then with track ids, then with instruments. `'kick'` also finds a `Kick909` when there is no plain `Kick`. If nothing matches, `unheard(song)` says so.

## Not in the plan yet

Songs can use these without an error, but the resolver ignores them: `.send()`, `.layer()`, `.eq()`, and modulation such as `.wobble()`, `.vibrato()` and `.tremolo()`. The original engine ignored them too. `unheard(song)` names the ones a song uses, and `pnpm play` shows them.

A test goes through every chain method. Each one must change the plan or be named by `unheard`, so a method cannot silently do nothing.

## Checks and chance

- **Every plan is checked against the schema** before it leaves the resolver. A song that would give the engine a wrong value fails while it is being edited, with the setting named.
- **`Math.random()` in a song follows the seed.** Each bar of each track has its own chances, so adding a track does not change the others. `packages/play` does the same while the song file is being read.
