// Generated from schema/studio-engine.schema.json by `pnpm generate`. Do not edit.

/**
 * What the engine tells the window while it plays.
 */
export type EngineEvent = (BarWorkedOut | BarHeard | EngineSaid | EngineEnded)
/**
 * What came of saving a song.
 */
export type Saving = (SongSaved | FileChanged | SavingCancelled)

/**
 * What crosses the border between the window and the engine's process.
 */
export type StudioEngine = {
  readonly event?: EngineEvent
  readonly session?: LastSession
  readonly kept?: KeptWork
  readonly saving?: Saving
}
/**
 * The sound of a bar is being worked out, a moment before it is heard. The song has to send the bars after it.
 */
export type BarWorkedOut = {
  readonly type: "bar"
  readonly bar: number
}
/**
 * A bar starts to come out of the speakers.
 */
export type BarHeard = {
  readonly type: "heard"
  readonly bar: number
/**
 * The line of those that were sent that plays, counted from 0.
 */
  readonly line: number
/**
 * Nothing had arrived for this bar in time, so an older one plays again.
 */
  readonly repeated: boolean
}
/**
 * Something it leaves out, or a problem that does not stop the sound.
 */
export type EngineSaid = {
  readonly type: "said"
  readonly text: string
}
/**
 * There is no more sound.
 */
export type EngineEnded = {
  readonly type: "ended"
/**
 * Why, when nobody asked for it.
 */
  readonly reason?: string
}
/**
 * What was on the screen the last time.
 */
export type LastSession = {
  readonly song: OpenedSong
/**
 * What the file says, when the text has changes that are not in it. Absent for a song that was never saved.
 */
  readonly saved?: string
}
/**
 * A song and where it is kept.
 */
export type OpenedSong = {
/**
 * The name of the file.
 */
  readonly name: string
/**
 * Sound files are named from here.
 */
  readonly folder?: string
  readonly text: string
}
/**
 * The file that brings unsaved work back after a crash.
 */
export type KeptWork = {
  readonly version: number
/**
 * The song's file. Absent for a song that was never saved.
 */
  readonly path?: string
/**
 * What a song that was never saved is called.
 */
  readonly name?: string
/**
 * Tells whether another program changed the file since.
 */
  readonly known?: string
/**
 * The unsaved text. Absent when everything is in the file.
 */
  readonly text?: string
}
export type SongSaved = {
  readonly type: "saved"
  readonly song: OpenedSong
}
/**
 * Another program wrote to the file since. Nothing was saved, and somebody has to say which version stays.
 */
export type FileChanged = {
  readonly type: "changed"
}
/**
 * Somebody closed the dialog.
 */
export type SavingCancelled = {
  readonly type: "cancelled"
}

/** The schema itself, to check values against. */
export const studioEngineSchema: object = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://score.dev/schema/studio-engine.json",
  "title": "StudioEngine",
  "description": "What crosses the border between the window and the engine's process.",
  "type": "object",
  "additionalProperties": false,
  "properties": {
    "event": {
      "$ref": "#/definitions/EngineEvent"
    },
    "session": {
      "$ref": "#/definitions/LastSession"
    },
    "kept": {
      "$ref": "#/definitions/KeptWork"
    },
    "saving": {
      "$ref": "#/definitions/Saving"
    }
  },
  "definitions": {
    "EngineEvent": {
      "description": "What the engine tells the window while it plays.",
      "oneOf": [
        {
          "title": "BarWorkedOut",
          "description": "The sound of a bar is being worked out, a moment before it is heard. The song has to send the bars after it.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type",
            "bar"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "bar"
              ]
            },
            "bar": {
              "type": "integer",
              "minimum": 0
            }
          }
        },
        {
          "title": "BarHeard",
          "description": "A bar starts to come out of the speakers.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type",
            "bar",
            "line",
            "repeated"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "heard"
              ]
            },
            "bar": {
              "type": "integer",
              "minimum": 0
            },
            "line": {
              "description": "The line of those that were sent that plays, counted from 0.",
              "type": "integer",
              "minimum": 0
            },
            "repeated": {
              "description": "Nothing had arrived for this bar in time, so an older one plays again.",
              "type": "boolean"
            }
          }
        },
        {
          "title": "EngineSaid",
          "description": "Something it leaves out, or a problem that does not stop the sound.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type",
            "text"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "said"
              ]
            },
            "text": {
              "type": "string"
            }
          }
        },
        {
          "title": "EngineEnded",
          "description": "There is no more sound.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "ended"
              ]
            },
            "reason": {
              "description": "Why, when nobody asked for it.",
              "type": "string"
            }
          }
        }
      ]
    },
    "OpenedSong": {
      "description": "A song and where it is kept.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "name",
        "text"
      ],
      "properties": {
        "name": {
          "description": "The name of the file.",
          "type": "string"
        },
        "folder": {
          "description": "Sound files are named from here.",
          "type": "string"
        },
        "text": {
          "type": "string"
        }
      }
    },
    "LastSession": {
      "description": "What was on the screen the last time.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "song"
      ],
      "properties": {
        "song": {
          "$ref": "#/definitions/OpenedSong"
        },
        "saved": {
          "description": "What the file says, when the text has changes that are not in it. Absent for a song that was never saved.",
          "type": "string"
        }
      }
    },
    "Saving": {
      "description": "What came of saving a song.",
      "oneOf": [
        {
          "title": "SongSaved",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type",
            "song"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "saved"
              ]
            },
            "song": {
              "$ref": "#/definitions/OpenedSong"
            }
          }
        },
        {
          "title": "FileChanged",
          "description": "Another program wrote to the file since. Nothing was saved, and somebody has to say which version stays.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "changed"
              ]
            }
          }
        },
        {
          "title": "SavingCancelled",
          "description": "Somebody closed the dialog.",
          "type": "object",
          "additionalProperties": false,
          "required": [
            "type"
          ],
          "properties": {
            "type": {
              "type": "string",
              "enum": [
                "cancelled"
              ]
            }
          }
        }
      ]
    },
    "KeptWork": {
      "description": "The file that brings unsaved work back after a crash.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "version"
      ],
      "properties": {
        "version": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1
        },
        "path": {
          "description": "The song's file. Absent for a song that was never saved.",
          "type": "string"
        },
        "name": {
          "description": "What a song that was never saved is called.",
          "type": "string"
        },
        "known": {
          "description": "Tells whether another program changed the file since.",
          "type": "string"
        },
        "text": {
          "description": "The unsaved text. Absent when everything is in the file.",
          "type": "string"
        }
      }
    }
  }
}
