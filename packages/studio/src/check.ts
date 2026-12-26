import { Validator } from '@cfworker/json-schema'
import type { Schema } from '@cfworker/json-schema'
import type { Continuation } from '@score/perform'
import { songRoomSchema } from './generated/song-room.js'
import type { RoomMessage, Score } from './generated/song-room.js'
import { studioEngineSchema } from './generated/studio-engine.js'
import type { EngineEvent, LastSession, OpenedSong, Saving } from './generated/studio-engine.js'
import { MOST_AHEAD, MOST_NOTES, MOST_PLACES } from './limits.js'

/** A check for a schema, or for one of its definitions. */
const checkFor = (schema: Schema, name?: string): ((value: unknown) => boolean) => {
  const validator = new Validator(name === undefined ? schema : { $ref: `#/definitions/${name}`, definitions: schema['definitions'] as Schema }, '7')
  return value => validator.validate(value).valid
}

const isRoomMessage = checkFor(songRoomSchema)
const isContinuation = checkFor(songRoomSchema, 'Continuation')
const isEngineEvent = checkFor(studioEngineSchema, 'EngineEvent')
const isOpenedSong = checkFor(studioEngineSchema, 'OpenedSong')
const isLastSession = checkFor(studioEngineSchema, 'LastSession')
const isSaving = checkFor(studioEngineSchema, 'Saving')

/** More values and more letters than a song of any size needs for one answer. Checking them all takes too long. */
const MOST_VALUES = 1_000_000
const MOST_LETTERS = 16_000_000

/** What is in a value, or `undefined` for bytes, maps and the like, which nobody sends. */
const insideOf = (value: unknown): ReadonlyArray<unknown> | undefined => {
  if (Array.isArray(value)) return value as ReadonlyArray<unknown>
  if (typeof value !== 'object' || value === null) return []
  return Object.getPrototypeOf(value) === Object.prototype ? Object.values(value) : undefined
}

/** Whether something can be checked in a moment. It stops counting when there is too much. */
const isSmall = (value: unknown): boolean => {
  const waiting: unknown[] = [value]
  const seen = { values: 0, letters: 0 }
  while (waiting.length > 0 && seen.values <= MOST_VALUES && seen.letters <= MOST_LETTERS) {
    const next = waiting.pop()
    const inside = insideOf(next)
    if (inside === undefined) return false
    seen.values += inside.length
    seen.letters += typeof next === 'string' ? next.length : 0
    if (seen.values <= MOST_VALUES) inside.forEach(one => { waiting.push(one) })
  }
  return waiting.length === 0 && seen.values <= MOST_VALUES && seen.letters <= MOST_LETTERS
}

/** A list on the screen breaks when two of its rows have the same name. A schema cannot say that, nor count all tracks together. */
const canBeShown = ({ tracks }: Score): boolean => {
  const notes = tracks.flatMap(track => track.notes)
  return new Set(tracks.map(({ id }) => id)).size === tracks.length
    && notes.length <= MOST_NOTES
    && notes.reduce((sum, { places = [] }) => sum + places.length, 0) <= MOST_PLACES
}

const parsed = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

/** The next version goes on from this, and must not be blamed for what the one before it said. */
const canGoOn = (now: string | undefined): boolean => {
  if (now === undefined) return true
  const value = parsed(now)
  if (!isContinuation(value)) return false
  const { bar, nextUnsent } = value as Continuation
  return nextUnsent <= bar + MOST_AHEAD
}

/**
 * Check a message from the worker that runs the song. That code can say anything.
 *
 * @param value - What arrived.
 * @returns The message, or `undefined` when it is not one.
 */
export const readRoomMessage = (value: unknown): RoomMessage | undefined => {
  if (!isSmall(value) || !isRoomMessage(value)) return undefined
  const message = value as RoomMessage
  if (message.type === 'ready') return message
  return message.bars.every(({ score }) => canBeShown(score)) && canGoOn(message.now) ? message : undefined
}

/**
 * Check an event from the engine's process.
 *
 * @param value - What arrived.
 * @returns The event, or `undefined` when it is not one.
 */
export const readEngineEvent = (value: unknown): EngineEvent | undefined => isEngineEvent(value) ? value as EngineEvent : undefined

/**
 * Check a song that was opened or saved.
 *
 * @param value - What arrived.
 * @returns The song, or `undefined` when it is not one.
 */
export const readOpenedSong = (value: unknown): OpenedSong | undefined => isOpenedSong(value) ? value as OpenedSong : undefined

/**
 * Check what came of saving a song.
 *
 * @param value - What arrived.
 * @returns The outcome, or `undefined` when it is not one.
 */
export const readSaving = (value: unknown): Saving | undefined => isSaving(value) ? value as Saving : undefined

/**
 * Check the song that was on the screen the last time.
 *
 * @param value - What arrived.
 * @returns The session, or `undefined` when it is not one.
 */
export const readLastSession = (value: unknown): LastSession | undefined => isLastSession(value) ? value as LastSession : undefined
