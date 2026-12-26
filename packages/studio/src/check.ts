import { Validator } from '@cfworker/json-schema'
import type { Schema } from '@cfworker/json-schema'
import { songRoomSchema } from './generated/song-room.js'
import type { RoomMessage } from './generated/song-room.js'
import { studioEngineSchema } from './generated/studio-engine.js'
import type { EngineEvent, LastSession, OpenedSong } from './generated/studio-engine.js'

/** A check for a schema, or for one of its definitions. */
const checkFor = (schema: Schema, name?: string): ((value: unknown) => boolean) => {
  const validator = new Validator(name === undefined ? schema : { $ref: `#/definitions/${name}`, definitions: schema['definitions'] as Schema }, '7')
  return value => validator.validate(value).valid
}

const isRoomMessage = checkFor(songRoomSchema)
const isEngineEvent = checkFor(studioEngineSchema, 'EngineEvent')
const isOpenedSong = checkFor(studioEngineSchema, 'OpenedSong')
const isLastSession = checkFor(studioEngineSchema, 'LastSession')

/**
 * Check a message from the worker that runs the song. That code can say anything.
 *
 * @param value - What arrived.
 * @returns The message, or `undefined` when it is not one.
 */
export const readRoomMessage = (value: unknown): RoomMessage | undefined => isRoomMessage(value) ? value as RoomMessage : undefined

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
 * Check the song that was on the screen the last time.
 *
 * @param value - What arrived.
 * @returns The session, or `undefined` when it is not one.
 */
export const readLastSession = (value: unknown): LastSession | undefined => isLastSession(value) ? value as LastSession : undefined
