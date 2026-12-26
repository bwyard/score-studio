# Resolver

`resolveBar(song, bar)` returns everything the song plays in that bar as plain data. It is the only place that runs the song's own functions.

It keeps nothing between calls. Bar 100 gives the same plan whether or not bars 0 to 99 were resolved first, so a live edit can take over at any bar.

## How it is tested

`fixtures/recorded` holds the note times and pitches that the original sequencer produced for every example song and for one song that uses each drum timing method. The resolver must match them to nine decimal places, except on four tracks whose commands the original played wrongly. `tools/record-fixtures.mjs` makes these files.

`fixtures/plans` holds the resolver's own output: every different bar in the first 64 of each example. `fixtures/order.json` says which of them plays when. The Rust tests read it, so both languages are checked against the same data.

## Where songs play differently from the original

The first group fixes faults in the original:

- **Chained patterns keep their pitch.** `Bass303('A2').euclidean(5)` plays A2. The original played 1 Hz.
- **Drums accept a props object.** `Kick({ pattern, volume })` plays its pattern. In the original it was silent.
- **Function patterns work on melodic instruments**, so `.fast()`, `.rev()` and `.shift()` do too. The original replaced them with a default pattern.
- **`.apply()` and `.phase()` work on function patterns.**
- **Speed is exact.** `.slow(2)` spreads a bar over two bars. The original played every step twice in a row. `.tripletTime()` plays three hits in the time of two, and speeds multiply in any order.
- **`.repeat(2)` plays the pattern twice** in the time of one. The original repeated every step.
- **`.every(4, …)` changes one bar in four**, starting with the first. The original applied the change again and again, so bars 4 to 7 had it once and bars 8 to 11 twice. It takes commands (`p => p.fast(2)`) as well as steps, and several add up.
- **`.rev()`, `.shift()` and `.palindrome()` keep a melody.** `.notes()` without a pattern plays one note a step, and they now reorder those notes. Without either, they start from the instrument's own pattern.
- **`.palindrome()` stays on the bar.** It was one step short of two bars.
- **`.scale()` knows its scales.** The original used major or minor for all of them and moved high notes down to octave 5.
- **`.delay('8n')` follows the tempo**, and `.distortion()` reaches the engine.
- **A pattern of plain hits keeps the notes.** `Bass303().notes(['C3', 'E3']).pattern([1, 0, 1, 0])` plays C3 and E3.
- **`.invert()` and `.palindrome()` work on function patterns.**
- **`.accent()` and `.slide()` reach the notes** on the 303.
- **Descending arpeggios** walk down the chord. The original repeated the first note.
- **`.seed()` on a part** changes that part.
- **`Track(part, { volume, pan, mute, solo })`** is applied.
- **Envelope times on melodic parts** set the note length.

The second group is a choice:

- **Text fills one bar.** `'x*4'` is four hits and `'a2 c3'` two half notes. A list is still a row of 16ths. Notes in text last as long as they are written, unless `.dur()` says otherwise.
- **`.vol()`, `.vel()`, `.cut()`, `.pan()` and `.pitch()` take text.** Each note takes the value of the place where it is written, before swing, and keeps it while it rings. `~` leaves the setting as it is, and `?` has no meaning there. All but `.vel()` also take a movement: `.cut(lfo(1))` is `.modulate('filter', lfo(1))`. On a bus, text for a setting does nothing, and `unheard(song)` says so.
- **`.filter()` keeps the resonance** when it gets only a frequency, as `.cut()` does.
- **Chords have names.** `'<am f c g>'` plays a chord in each bar. Its notes go into the octave from F3, so chords move by small steps, and a ninth or higher stays on top. An instrument with one voice plays the root. `a7` is a note, so the chord is `adom7`.
- **Numbers are steps of the scale**, counted from 0, in the octave from C3, or C2 on a bass. The scale is that of `.scale()`, else the `key` of the song, else C major. The original had a `key` and ignored it. A drum has no scale, so `kick('4')` is refused instead of playing one hit.
- **`.fill()`, `.often()`, `.sometimes()` and `.rarely()`** choose bars as `.every()` does. Chance follows the seed, the track and the bar.
- **Every setting of an instrument can differ from note to note**, as in `fm('c3*4').modIndex('1 4 8 2')`. The track has the first value of the text, and a note only has `params` for what is different, where `null` takes a setting away. A 303 note that is slid into keeps the sound of the note before. What decides which notes there are has one value for each bar at most: `mode` and `rate` of an `arp`, and `fit` of a `sample`. So does the resonance of an instrument whose filter is on the whole track; as a layer it takes the first value. A sample that fits some bars counts them with the first `rate`.
- **Text swings in the notes it has.** A row of 8ths swings in 8ths. Anything faster, and every list, swings in 16ths.
- **`.push()` makes the others wait.** A note cannot start before its bar, so the earliest track plays on the bar line and all others follow it by that many milliseconds.
- **`.accent()`, `.slide()`, `.stepProb()` and `.shift()` count 16ths** in text.
- **`.apply()` and `.mapNotes()` run for every bar** and receive the current bar. The original ran them once, with bar 0.
- **`.humanize()` never moves a hit before its bar line.** A bar cannot change the bar before it, so an early downbeat lands on the beat.
- **Mute and solo hold through an arrangement.** In the original, a section change could unmute a muted part.
- **Fades change in straight lines within each bar.**
- **Masks and swing follow the bar**, not the pattern, so they also work on patterns that do not fill a bar.
- **`.stretch(n)` makes any pattern last `n` bars.** The original only slowed it down.
- **Settings move by themselves.** The original ignored all of these. `.wobble()`, `.tremolo()`, `.autopan()` and `.breathe()` count per bar instead of in Hz, and `.vibrato()` bends in semitones instead of Hz, so it is as wide on every note.
- **The resonance, `modIndex`, `detune` and `drive` move too**, as in `fm('a2').modIndex(lfo(1))`. Like the volume, they go down from where they are set and back up. Without a value of its own the resonance moves from 15, or 12 on a `bass`, and the drive of a `kick808` from 5. When `.every()` moves them, the other bars stay as they are.
- **Movement is a function of the time in the song**, worked out for each bar: a wave with the turns that came before it, or a curve through 17 points. Nothing is remembered, so any bar can be resolved alone, and a movement goes on across bars and edits. After a tempo change, the ones in Hz go on from another point.
- **`.swell()` and `ramp()` count from the bar where the part comes in**: the start of the song, `.fromBar()`, or its section. On a bus that is the start of the song or `.fromBar()`. One that is added while the song plays counts from the edit, and so does a `.fadeIn()`. `pnpm play` remembers those bars and gives them to `resolveBar`, which stays a pure function. A song that is started again or rendered has them from the start. Changing the length of a swell does not start it again. Taking it out and putting it back does.
- **`.duckWith()`, `.pumpWith()`, `.swellWith()` and `.sidechain()` work.** The original ignored them. `.duck(kick)` is the short way. They follow a part, or a name: `.duck(kick)` or `.duck('kick')`. A name is compared with the names given by `.name()`, then with track ids, then with instruments. `'kick'` also finds a `Kick909` when there is no plain `Kick`. The name of a bus means every track that goes through it, except the one that ducks. If nothing matches, `unheard(song)` says so.
- **`.send()` and `.eq()` work.** The original ignored them. A send takes the sound after the volume, pan and ducking of its track.
- **Tracks can go through a bus**, with `Bus('kick hat')` or `.to('drums')`. `.to()` goes before the names a bus lists, and a track goes to the first bus that names it. `unheard(song)` names the ones that go elsewhere. A section that names a bus plays every track that goes through it. A bus itself plays in every section, also next to a solo, because what plays into it already decides when it is heard. Solo on a bus is solo for everything that plays into it or sends to it. `room`, `hall` and `echo` are there without a line, unless the song has its own. A bus is only found by its own name.
- **A room or echo on a bus that only gets sends is all room or echo**, because the sound itself is heard where it comes from. Anywhere else, half of an echo and 0.3 of a room are heard unless the song says otherwise.
- **`.filter()` and `.cut()` work on every track.** The synths and the 303 have a filter in each note. The others get one in front of their effects.
- **`.widen()` only widens.** In the original, `.widen(0.5)` asked for half the width. What it did was pan the same sound to both sides.

- **`.layer()` makes one instrument of several sounds.** The original ignored it. In the plan the part keeps its track, `lead-1`, and every layer gets one, such as `lead-1/subsynth-1`. They all play into the bus `lead-1/all`, which has the level, place, effects, ducking and bars of the part. So a command works on the whole wherever it is written, except those for the notes and the timbre.
- **A layer without a pattern plays the same notes** in every bar, with the same chances and the same filter. Its octave and pitch count from there, its speed multiplies, and `.push()` and `.lay()` add up. A sweep of the filter moves both as one. On a drum, or with `.note()`, it plays the rhythm, with one hit for a chord. A layer with a pattern goes its own way.
- **A layer without a pattern sounds exactly where the part does.** It rests with the notes of the part: with a rest in an arpeggio, in `.notes()`, or from `.mapNotes()`, and in a whole bar when that leaves no notes. A faster layer rests as much faster. A held note, such as a `theremin`, goes on through single rests, and is silent where the part has no notes at all.
- **A rest in the text of an `arp` takes a hit**, as in a list: `arp('a3 ~ e4')` is `Arp(['a3', '-', 'e4'])`. Its length in the text does not count, because every note and every rest takes one hit. The gaps of `a3(3,8)` are no written rests. An `arp` without any note is refused.
- **Volume moves all layers by as much**, so they stay as loud next to each other as they were. The bus has the volume of the part divided by the level its instrument has by itself, which `fixtures/gains.json` lists for the resolver and the engine. Text for `.vol()`, `.vel()` and `.pan()` reaches every layer.
- **A layer can send to a bus by itself.** Its send is as loud as the part lets it be: silent with `.mute()` and outside its bars, and turned down with its volume and fades, one step for each bar. A tremolo, ducking or effects of the whole do not reach the send.
- **A copy, `.layer(p => …)`, makes the same random choices** as the part. Other layers with a pattern make their own.
- **A song has at most 128 tracks.** A part with layers takes one for each sound and one for all of them. One more is refused while the song is being read, and what was playing goes on.
- **A layer that only some bars have** keeps its track and is given no notes in the others, so it rings out.
- **`.chunk(n, …)`** changes one of `n` equal pieces of the bar, and the next one in the next bar. A track has one level, place, filter and set of settings for the whole bar, so the notes carry the difference. Where the filter is on the whole track, a cutoff needs one on the part to differ from. Changes can be inside each other, such as `.every()` in `.chunk()`, but a chunk has no chunks. What a piece cannot have, such as an effect, is named by `unheard(song)`.

## What is not heard

`unheard(song)` lists what a song asks for that does nothing, such as a bus that is not there, and `pnpm play` shows it.

A test goes through every chain method. Each one must change the plan or be named by `unheard`, so a method cannot silently do nothing.

## Checks and chance

- **Every plan is checked against the schema** before it leaves the resolver. A song that would give the engine a wrong value fails while it is being edited, with the setting named.
- **`Math.random()` in a song follows the seed.** Each bar of each track has its own chances, so adding a track does not change the others. `packages/play` does the same while the song file is being read.
