// Generated from schema/song-room.schema.json by `pnpm generate`. Do not edit.

/**
 * What the worker that runs a song tells the window. The song's code runs there, so nothing it says is believed before it is checked.
 */
export type RoomMessage = (Ready | Answer)

/**
 * The worker can take a song.
 */
export type Ready = {
  readonly type: "ready"
}
/**
 * What came of one request. There is exactly one for each.
 */
export type Answer = {
  readonly type: "answer"
  readonly request: number
/**
 * Bars to send to the engine, in this order.
 */
  readonly bars: ReadonlyArray<ReadyBar>
/**
 * Where the performance is now, for another worker to go on from. Absent when nothing plays.
 */
  readonly now?: string
/**
 * The bar from which a change is heard.
 */
  readonly from?: number
/**
 * What the song asks for that nobody will hear.
 */
  readonly unheard: ReadonlyArray<string>
  readonly problem?: Problem
}
export type ReadyBar = {
/**
 * One line for the engine, which checks it itself.
 */
  readonly plan: string
  readonly score: Score
}
/**
 * What to show of a bar while it sounds.
 */
export type Score = {
  readonly bar: number
  readonly bpm: number
  readonly beats: number
/**
 * Each has an id of its own.
 */
  readonly tracks: ReadonlyArray<ScoreTrack>
}
export type ScoreTrack = {
  readonly id: string
  readonly name: string
/**
 * What sort of sound it is.
 */
  readonly family: ("kick" | "snare" | "hat" | "bass" | "lead" | "keys" | "sample" | "other")
  readonly silent: boolean
  readonly nameAt?: Place
  readonly notes: ReadonlyArray<ScoreNote>
}
/**
 * Characters in the code of the song, from the first up to the one after the last.
 */
export type Place = {
  readonly from: number
  readonly to: number
}
export type ScoreNote = {
  readonly beat: number
/**
 * Beats until it is let go. Absent when it rings out by itself.
 */
  readonly length?: number
/**
 * How loud it is in its track. Absent means 1.
 */
  readonly level?: number
/**
 * What was written to get this note.
 */
  readonly places?: ReadonlyArray<Place>
}
/**
 * What went wrong, and the line of the song it is about, if that is known.
 */
export type Problem = {
  readonly message: string
  readonly line?: number
}

/** The schema itself, to check values against. */
export const songRoomSchema: object = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://score.dev/schema/song-room.json",
  "title": "RoomMessage",
  "description": "What the worker that runs a song tells the window. The song's code runs there, so nothing it says is believed before it is checked.",
  "oneOf": [
    {
      "$ref": "#/definitions/Ready"
    },
    {
      "$ref": "#/definitions/Answer"
    }
  ],
  "definitions": {
    "Ready": {
      "description": "The worker can take a song.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type"
      ],
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "ready"
          ]
        }
      }
    },
    "Answer": {
      "description": "What came of one request. There is exactly one for each.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "type",
        "request",
        "bars",
        "unheard"
      ],
      "properties": {
        "type": {
          "type": "string",
          "enum": [
            "answer"
          ]
        },
        "request": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000000000
        },
        "bars": {
          "description": "Bars to send to the engine, in this order.",
          "type": "array",
          "maxItems": 8,
          "items": {
            "$ref": "#/definitions/ReadyBar"
          }
        },
        "now": {
          "description": "Where the performance is now, for another worker to go on from. Absent when nothing plays.",
          "type": "string",
          "maxLength": 1000000
        },
        "from": {
          "description": "The bar from which a change is heard.",
          "type": "integer",
          "minimum": 0,
          "maximum": 1000000000
        },
        "unheard": {
          "description": "What the song asks for that nobody will hear.",
          "type": "array",
          "maxItems": 256,
          "items": {
            "type": "string",
            "maxLength": 2000
          }
        },
        "problem": {
          "$ref": "#/definitions/Problem"
        }
      }
    },
    "Continuation": {
      "description": "What is in `now`.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "seed",
        "starts",
        "rises",
        "bar",
        "nextUnsent",
        "usedChance"
      ],
      "properties": {
        "seed": {
          "type": "integer",
          "minimum": 0,
          "maximum": 9007199254740991
        },
        "writtenSeed": {
          "type": "integer",
          "minimum": 0,
          "maximum": 9007199254740991
        },
        "starts": {
          "description": "The bars in which swells and fade-ins were added.",
          "type": "object",
          "additionalProperties": {
            "type": "integer",
            "minimum": 0,
            "maximum": 1000000000
          }
        },
        "rises": {
          "description": "The names of all swells and fade-ins.",
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "bar": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000000000
        },
        "nextUnsent": {
          "description": "The first bar that the engine does not have.",
          "type": "integer",
          "minimum": 0,
          "maximum": 1000000008
        },
        "usedChance": {
          "type": "boolean"
        }
      }
    },
    "ReadyBar": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "plan",
        "score"
      ],
      "properties": {
        "plan": {
          "description": "One line for the engine, which checks it itself.",
          "type": "string",
          "maxLength": 4000000
        },
        "score": {
          "$ref": "#/definitions/Score"
        }
      }
    },
    "Score": {
      "description": "What to show of a bar while it sounds.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "bar",
        "bpm",
        "beats",
        "tracks"
      ],
      "properties": {
        "bar": {
          "type": "integer",
          "minimum": 0,
          "maximum": 1000000000
        },
        "bpm": {
          "type": "number",
          "minimum": 10,
          "maximum": 1000
        },
        "beats": {
          "type": "integer",
          "minimum": 1,
          "maximum": 1024
        },
        "tracks": {
          "description": "Each has an id of its own.",
          "type": "array",
          "maxItems": 128,
          "items": {
            "$ref": "#/definitions/ScoreTrack"
          }
        }
      }
    },
    "ScoreTrack": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "name",
        "family",
        "silent",
        "notes"
      ],
      "properties": {
        "id": {
          "type": "string",
          "maxLength": 200
        },
        "name": {
          "type": "string",
          "maxLength": 200
        },
        "family": {
          "description": "What sort of sound it is.",
          "type": "string",
          "enum": [
            "kick",
            "snare",
            "hat",
            "bass",
            "lead",
            "keys",
            "sample",
            "other"
          ]
        },
        "silent": {
          "type": "boolean"
        },
        "nameAt": {
          "$ref": "#/definitions/Place"
        },
        "notes": {
          "type": "array",
          "maxItems": 4096,
          "items": {
            "$ref": "#/definitions/ScoreNote"
          }
        }
      }
    },
    "ScoreNote": {
      "type": "object",
      "additionalProperties": false,
      "required": [
        "beat"
      ],
      "properties": {
        "beat": {
          "type": "number",
          "minimum": 0,
          "maximum": 2048
        },
        "length": {
          "description": "Beats until it is let go. Absent when it rings out by itself.",
          "type": "number",
          "minimum": 0,
          "maximum": 100000
        },
        "level": {
          "description": "How loud it is in its track. Absent means 1.",
          "type": "number",
          "minimum": 0,
          "maximum": 1000
        },
        "places": {
          "description": "What was written to get this note.",
          "type": "array",
          "maxItems": 16,
          "items": {
            "$ref": "#/definitions/Place"
          }
        }
      }
    },
    "Place": {
      "description": "Characters in the code of the song, from the first up to the one after the last.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "from",
        "to"
      ],
      "properties": {
        "from": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5000000
        },
        "to": {
          "type": "integer",
          "minimum": 0,
          "maximum": 5000000
        }
      }
    },
    "Problem": {
      "description": "What went wrong, and the line of the song it is about, if that is known.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "message"
      ],
      "properties": {
        "message": {
          "type": "string",
          "maxLength": 4000
        },
        "line": {
          "type": "integer",
          "minimum": 1,
          "maximum": 5000000
        }
      }
    }
  }
}
