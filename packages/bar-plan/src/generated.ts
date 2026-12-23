// Generated from schema/bar-plan.schema.json by `pnpm generate`. Do not edit.

/**
 * Everything the engine needs to play one bar of a song. Plain data, no functions.
 */
export type BarPlan = {
/**
 * Format version. The engine refuses versions it does not know.
 */
  readonly version: number
/**
 * Bar number, counted from 0 at the start of the song.
 */
  readonly bar: number
  readonly bpm: number
  readonly beatsPerBar: number
/**
 * Song seed. All noise and variation in the engine derives from it.
 */
  readonly seed: number
  readonly tracks: ReadonlyArray<TrackPlan>
}
/**
 * One instrument for one bar.
 */
export type TrackPlan = {
/**
 * Stays the same between bars and between edits, so a sounding note carries across both.
 */
  readonly id: string
  readonly instrument: string
/**
 * True when mute, solo, the arrangement or the bar range silences this track.
 */
  readonly muted: boolean
/**
 * Track volume. Absent means the instrument's own default.
 */
  readonly gain?: number
/**
 * -1 is left, 1 is right. Absent means centre.
 */
  readonly pan?: number
/**
 * A hit on one track in the group cuts off the others.
 */
  readonly chokeGroup?: string
  readonly fade?: Fade
  readonly duck?: Duck
/**
 * Instrument settings, passed through as the song wrote them.
 */
  readonly params: {
  readonly [k: string]: unknown
}
/**
 * Effects in the order the sound passes through them.
 */
  readonly effects: ReadonlyArray<EffectPlan>
  readonly notes: ReadonlyArray<NotePlan>
}
/**
 * Straight-line level change across the bar, on top of the track gain.
 */
export type Fade = {
  readonly from: number
  readonly to: number
}
/**
 * Makes room for other tracks: the level drops when one of them starts a note, and comes back.
 */
export type Duck = {
/**
 * Ids of the tracks to follow. A muted track is not followed.
 */
  readonly sources: ReadonlyArray<string>
/**
 * How far the level drops. 1 is silence.
 */
  readonly amount: number
/**
 * Seconds to drop.
 */
  readonly attack: number
/**
 * Seconds to come back.
 */
  readonly release: number
/**
 * The other way round: low until a note starts, and low again after it.
 */
  readonly rises: boolean
}
/**
 * One effect and its settings.
 */
export type EffectPlan = {
  readonly effect: string
  readonly params: {
  readonly [k: string]: unknown
}
}
/**
 * One hit or note.
 */
export type NotePlan = {
/**
 * Start, in beats from the start of the bar. Swing and jitter are already included.
 */
  readonly beat: number
/**
 * Pitch in Hz. Absent for drums, and when the instrument should use its own default.
 */
  readonly frequency?: number
/**
 * Time until release. Absent when the sound rings out by itself.
 */
  readonly seconds?: number
/**
 * Play this note harder.
 */
  readonly accent?: boolean
/**
 * Hold this note and glide into the next one on the track.
 */
  readonly slide?: boolean
}

/** The schema itself, to check plans against. */
export const barPlanSchema: object = {
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://score.dev/schema/bar-plan.json",
  "title": "BarPlan",
  "description": "Everything the engine needs to play one bar of a song. Plain data, no functions.",
  "type": "object",
  "additionalProperties": false,
  "required": [
    "version",
    "bar",
    "bpm",
    "beatsPerBar",
    "seed",
    "tracks"
  ],
  "properties": {
    "version": {
      "description": "Format version. The engine refuses versions it does not know.",
      "type": "integer",
      "minimum": 1,
      "maximum": 1
    },
    "bar": {
      "description": "Bar number, counted from 0 at the start of the song.",
      "type": "integer",
      "minimum": 0
    },
    "bpm": {
      "type": "number",
      "minimum": 10,
      "maximum": 1000
    },
    "beatsPerBar": {
      "type": "integer",
      "minimum": 1
    },
    "seed": {
      "description": "Song seed. All noise and variation in the engine derives from it.",
      "type": "integer"
    },
    "tracks": {
      "type": "array",
      "maxItems": 64,
      "items": {
        "$ref": "#/definitions/TrackPlan"
      }
    }
  },
  "definitions": {
    "TrackPlan": {
      "description": "One instrument for one bar.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "id",
        "instrument",
        "muted",
        "params",
        "effects",
        "notes"
      ],
      "properties": {
        "id": {
          "description": "Stays the same between bars and between edits, so a sounding note carries across both.",
          "type": "string",
          "minLength": 1
        },
        "instrument": {
          "type": "string",
          "minLength": 1
        },
        "muted": {
          "description": "True when mute, solo, the arrangement or the bar range silences this track.",
          "type": "boolean"
        },
        "gain": {
          "description": "Track volume. Absent means the instrument's own default.",
          "type": "number",
          "minimum": 0
        },
        "pan": {
          "description": "-1 is left, 1 is right. Absent means centre.",
          "type": "number",
          "minimum": -1,
          "maximum": 1
        },
        "chokeGroup": {
          "description": "A hit on one track in the group cuts off the others.",
          "type": "string"
        },
        "fade": {
          "$ref": "#/definitions/Fade"
        },
        "duck": {
          "$ref": "#/definitions/Duck"
        },
        "params": {
          "description": "Instrument settings, passed through as the song wrote them.",
          "type": "object",
          "additionalProperties": true
        },
        "effects": {
          "description": "Effects in the order the sound passes through them.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/EffectPlan"
          }
        },
        "notes": {
          "type": "array",
          "items": {
            "$ref": "#/definitions/NotePlan"
          }
        }
      }
    },
    "Fade": {
      "description": "Straight-line level change across the bar, on top of the track gain.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "from",
        "to"
      ],
      "properties": {
        "from": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "to": {
          "type": "number",
          "minimum": 0,
          "maximum": 1
        }
      }
    },
    "Duck": {
      "description": "Makes room for other tracks: the level drops when one of them starts a note, and comes back.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "sources",
        "amount",
        "attack",
        "release",
        "rises"
      ],
      "properties": {
        "sources": {
          "description": "Ids of the tracks to follow. A muted track is not followed.",
          "type": "array",
          "items": {
            "type": "string",
            "minLength": 1
          }
        },
        "amount": {
          "description": "How far the level drops. 1 is silence.",
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "attack": {
          "description": "Seconds to drop.",
          "type": "number",
          "minimum": 0
        },
        "release": {
          "description": "Seconds to come back.",
          "type": "number",
          "minimum": 0
        },
        "rises": {
          "description": "The other way round: low until a note starts, and low again after it.",
          "type": "boolean"
        }
      }
    },
    "EffectPlan": {
      "description": "One effect and its settings.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "effect",
        "params"
      ],
      "properties": {
        "effect": {
          "type": "string",
          "minLength": 1
        },
        "params": {
          "type": "object",
          "additionalProperties": true
        }
      }
    },
    "NotePlan": {
      "description": "One hit or note.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "beat"
      ],
      "properties": {
        "beat": {
          "description": "Start, in beats from the start of the bar. Swing and jitter are already included.",
          "type": "number",
          "minimum": 0
        },
        "frequency": {
          "description": "Pitch in Hz. Absent for drums, and when the instrument should use its own default.",
          "type": "number",
          "exclusiveMinimum": 0
        },
        "seconds": {
          "description": "Time until release. Absent when the sound rings out by itself.",
          "type": "number",
          "minimum": 0
        },
        "accent": {
          "description": "Play this note harder.",
          "type": "boolean"
        },
        "slide": {
          "description": "Hold this note and glide into the next one on the track.",
          "type": "boolean"
        }
      }
    }
  }
}
