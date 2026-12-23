// Test input, not music: one drum track per timing method, so each can be compared with the original.
import { Song, Kick909, Hihat808, Snare909, Clap909 } from '@score/dsl'

const eight = () => Hihat808(8)

export default Song({
  bpm: 130,
  seed: 42,
  tracks: [
    Kick909(4),
    Kick909(3).shift(1),
    eight().fast(2),
    eight().halfTime(),
    eight().rev(),
    eight().swing(0.4).shift(1),
    eight().humanize(0.004),
    eight().degrade(0.3),
    eight().stepProb([1, 0.5, 0.25]),
    eight().stretch(2),
    eight().stutter(3),
    eight().mask([1, 1, 0]),
    eight().mask((step, bar) => (step + bar) % 2),
    Kick909(3).phase(0.25),
    Kick909(3).repeat(2),
    Snare909().hits(4, 10, { of: 12 }),
    Clap909(3).every(2, pattern => [...pattern].reverse()),
    Clap909(3).every(3, pattern => [...pattern.slice(1), pattern[0]]),
    Kick909(5).apply((pattern, { steps }) => pattern.map((_, i) => pattern[steps - 1 - i])),
    Kick909(5).swing(0.2).humanize(0.002).degrade(0.1).stutter(2),
  ],
})
