import type { SectionDefinition, SectionType, TrackComponent } from './types.js'

const makeSection = (sectionType: SectionType) =>
  (bars: number, tracks: TrackComponent[]): SectionDefinition => ({
    _type: 'SectionDefinition',
    sectionType,
    bars,
    tracks,
  })

/**
 * The first section.
 *
 * @param bars - How long it is.
 * @param tracks - The parts that play.
 * @returns A section, for the `arrangement` of {@link Song}.
 *
 * @example
 * ```ts
 * const kick = Kick909(4)
 * const hats = HiHat(8)
 *
 * export default Song({ bpm: 128, tracks: [kick, hats], arrangement: [Intro(8, [kick]), Drop(16, [kick, hats])] })
 * ```
 */
export const Intro     = makeSection('intro')

/**
 * A section that builds up to a drop. Like all five it only decides which parts play: the rise comes from commands such as `.swell()`.
 *
 * @param bars - How long it is.
 * @param tracks - The parts that play.
 * @returns A section, for the `arrangement` of {@link Song}.
 *
 * @example
 * ```ts
 * const kick = Kick909(4)
 * const hats = HiHat(8)
 *
 * export default Song({ bpm: 128, tracks: [kick, hats], arrangement: [Buildup(8, [hats]), Drop(16, [kick, hats])] })
 * ```
 */
export const Buildup   = makeSection('buildup')

/**
 * The loudest section.
 *
 * @param bars - How long it is.
 * @param tracks - The parts that play.
 * @returns A section, for the `arrangement` of {@link Song}.
 *
 * @example
 * ```ts
 * const kick = Kick909(4)
 * const hats = HiHat(8)
 *
 * export default Song({ bpm: 128, tracks: [kick, hats], arrangement: [Intro(8, [kick]), Drop(16, [kick, hats])] })
 * ```
 */
export const Drop      = makeSection('drop')

/**
 * A quiet section after a drop.
 *
 * @param bars - How long it is.
 * @param tracks - The parts that play.
 * @returns A section, for the `arrangement` of {@link Song}.
 *
 * @example
 * ```ts
 * const kick = Kick909(4)
 * const hats = HiHat(8)
 *
 * export default Song({ bpm: 128, tracks: [kick, hats], arrangement: [Drop(16, [kick, hats]), Breakdown(8, [hats])] })
 * ```
 */
export const Breakdown = makeSection('breakdown')

/**
 * The last section. After it the song starts again.
 *
 * @param bars - How long it is.
 * @param tracks - The parts that play.
 * @returns A section, for the `arrangement` of {@link Song}.
 *
 * @example
 * ```ts
 * const kick = Kick909(4)
 * const hats = HiHat(8)
 *
 * export default Song({ bpm: 128, tracks: [kick, hats], arrangement: [Drop(16, [kick, hats]), Outro(8, [kick])] })
 * ```
 */
export const Outro     = makeSection('outro')
