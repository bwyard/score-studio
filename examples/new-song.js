// new-song.js: a song to start from
//
//   1. Copy it:  cp examples/new-song.js my-song.js
//   2. Play it:  pnpm play my-song.js
//   3. Change something and save. You hear it from the next bar.
//
// A mistake does not stop the music. The old version plays on, and the mistake is explained.
//
// Things to try, one at a time:
//   kick    'x--- x--- x--- x-x-'          another rhythm
//   snare   .every(4, p => p.fast(2))      a fill in one bar of four
//   hihat   .degrade(0.3)  .swing(0.3)     looser
//   bass    .octave(1)  .rev()  .slow(2)   the same notes, another line
//
// docs/commands.md has every command.

import { Song, Kick, Snare, HiHat, Synth } from '@score/dsl'

const kick = Kick('x--- x--- x--- x---')
  .volume(0.85)

const snare = Snare('---- x--- ---- x---')
  .volume(0.6)

const hihat = HiHat('x-x- x-x- x-x- x-x-')
  .volume(0.25)

const bass = Synth('saw', 'a2 - - - a2 - g2 - a2 - - - e2 - - -')
  .volume(0.25)
  .attack(0.005).decay(0.1).sustain(0.5).release(0.05)
  .filter(800, 1)

export default Song(128, [kick, snare, hihat, bass])
