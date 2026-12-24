import { ScoreError } from '@score/core'
import { createPart } from './chain.js'
import type { ChainablePart, PartDescriptor } from './chain.types.js'
import { isPart } from './every.js'

/** What a bus takes in: names in one text, a track itself, or in a live song the instrument it was made with. */
type Member = string | PartDescriptor | ((...args: never[]) => unknown)

const nameOf = (member: unknown): ReadonlyArray<string | PartDescriptor> => {
  if (typeof member === 'string') return member.split(/[\s,]+/).filter(name => name !== '')
  if (isPart(member)) return [member]
  const name = (member as { readonly trackName?: unknown } | undefined)?.trackName
  if (typeof name === 'string') return [name]
  throw ScoreError('A bus takes tracks, or their names', {
    received: member,
    fix: "Name them, e.g. bus('kick hat') or bus(kick, hat).",
    docs: 'https://score.dev/docs/dsl/bus',
  })
}

/**
 * One place for several tracks to go through, with its own level and effects. It takes in the tracks you name.
 * Others can go there with `.to()`, or send some of their sound with `.send()`.
 *
 * @param tracks - The tracks that play into it, or their names. None without it.
 * @returns A part that plays no notes of its own.
 *
 * @example
 * ```ts
 * const kick = Kick('x*4').name('kick')
 * const hat = HiHat('x*8').name('hat')
 * const drums = Bus('kick hat').punch()
 *
 * export default Song(128, [kick, hat, drums])
 * ```
 */
export const Bus = (...tracks: ReadonlyArray<Member | ReadonlyArray<Member>>): ChainablePart =>
  createPart({ instrumentType: 'bus', _members: tracks.flat().flatMap(nameOf) })
