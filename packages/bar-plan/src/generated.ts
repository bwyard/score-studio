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
 * Settings that move during the bar. Several for the same setting add up, and levels multiply.
 */
  readonly movement?: ReadonlyArray<Movement>
/**
 * Id of the bus this track plays into. Absent means straight to the output. A bus is a track with the instrument `bus`, after all the tracks that play into it.
 */
  readonly out?: string
/**
 * Buses that also get some of the sound, after the level of the track.
 */
  readonly sends?: ReadonlyArray<Send>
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
 * Moves one setting between `low` and `high`, as a function of the time in the bar.
 */
export type Movement = {
/**
 * `pan` is added, `pitch` moves in semitones and `filter` in octaves. All others are multiplied, `resonance` in decibels.
 */
  readonly setting: ("level" | "pan" | "pitch" | "filter" | "resonance" | "index" | "detune" | "drive")
  readonly low: number
  readonly high: number
  readonly source: (Wave | Curve)
}
/**
 * Goes from `low` to `high` and back, again and again.
 */
export type Wave = {
/**
 * A sine and a triangle start halfway and rise, a square starts high, a sawtooth rises from low.
 */
  readonly shape: ("sine" | "triangle" | "square" | "sawtooth")
/**
 * How far through a turn the bar starts.
 */
  readonly phase: number
/**
 * Turns in this bar.
 */
  readonly turns: number
}
/**
 * Straight lines between points that are spread evenly over the bar, from its first moment to its last.
 */
export type Curve = {
/**
 * 0 is `low` and 1 is `high`.
 */
  readonly points: ReadonlyArray<number>
}
/**
 * Some of the sound of a track, for a bus.
 */
export type Send = {
/**
 * Id of the bus.
 */
  readonly to: string
/**
 * 1 is as loud as the track itself.
 */
  readonly amount: number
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
 * Pitch in Hz. Absent when the instrument should use its own default. A drum or a sound file is tuned to it.
 */
  readonly frequency?: number
/**
 * Semitones above the pitch the instrument has by itself, for a drum or a sound file. Absent means 0.
 */
  readonly pitch?: number
/**
 * Time until release. Absent when the sound rings out by itself.
 */
  readonly seconds?: number
/**
 * Play this note harder.
 */
  readonly accent?: boolean
/**
 * How hard this note is played, for instruments that change their sound with it. `level` has how loud that is. Absent means 1.
 */
  readonly velocity?: number
/**
 * Loudness of this note, on top of the level of the track. Absent means 1.
 */
  readonly level?: number
/**
 * Where this note is, on top of the place of the track. -1 is left, 1 is right. Absent means centre.
 */
  readonly pan?: number
/**
 * How many octaves the filter is above where the track has it, for this note. Absent means 0.
 */
  readonly filter?: number
/**
 * Settings of the instrument that this note has different from its track. One that is null is left out. Absent means none.
 */
  readonly params?: {
  readonly [k: string]: unknown
}
/**
 * Hold this note and glide into the next one on the track.
 */
  readonly slide?: boolean
}

/** The most tracks one bar can hold. */
export const MOST_TRACKS = 128

/** The schema itself, to check values against. */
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
      "maxItems": 128,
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
        "movement": {
          "description": "Settings that move during the bar. Several for the same setting add up, and levels multiply.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/Movement"
          }
        },
        "out": {
          "description": "Id of the bus this track plays into. Absent means straight to the output. A bus is a track with the instrument `bus`, after all the tracks that play into it.",
          "type": "string",
          "minLength": 1
        },
        "sends": {
          "description": "Buses that also get some of the sound, after the level of the track.",
          "type": "array",
          "items": {
            "$ref": "#/definitions/Send"
          }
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
    "Send": {
      "description": "Some of the sound of a track, for a bus.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "to",
        "amount"
      ],
      "properties": {
        "to": {
          "description": "Id of the bus.",
          "type": "string",
          "minLength": 1
        },
        "amount": {
          "description": "1 is as loud as the track itself.",
          "type": "number",
          "minimum": 0,
          "maximum": 16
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
    "Movement": {
      "description": "Moves one setting between `low` and `high`, as a function of the time in the bar.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "setting",
        "low",
        "high",
        "source"
      ],
      "properties": {
        "setting": {
          "description": "`pan` is added, `pitch` moves in semitones and `filter` in octaves. All others are multiplied, `resonance` in decibels.",
          "type": "string",
          "enum": [
            "level",
            "pan",
            "pitch",
            "filter",
            "resonance",
            "index",
            "detune",
            "drive"
          ]
        },
        "low": {
          "type": "number"
        },
        "high": {
          "type": "number"
        },
        "source": {
          "oneOf": [
            {
              "$ref": "#/definitions/Wave"
            },
            {
              "$ref": "#/definitions/Curve"
            }
          ]
        }
      }
    },
    "Wave": {
      "description": "Goes from `low` to `high` and back, again and again.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "shape",
        "phase",
        "turns"
      ],
      "properties": {
        "shape": {
          "description": "A sine and a triangle start halfway and rise, a square starts high, a sawtooth rises from low.",
          "type": "string",
          "enum": [
            "sine",
            "triangle",
            "square",
            "sawtooth"
          ]
        },
        "phase": {
          "description": "How far through a turn the bar starts.",
          "type": "number",
          "minimum": 0,
          "maximum": 1
        },
        "turns": {
          "description": "Turns in this bar.",
          "type": "number",
          "minimum": 0
        }
      }
    },
    "Curve": {
      "description": "Straight lines between points that are spread evenly over the bar, from its first moment to its last.",
      "type": "object",
      "additionalProperties": false,
      "required": [
        "points"
      ],
      "properties": {
        "points": {
          "description": "0 is `low` and 1 is `high`.",
          "type": "array",
          "minItems": 2,
          "items": {
            "type": "number",
            "minimum": 0,
            "maximum": 1
          }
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
          "description": "Pitch in Hz. Absent when the instrument should use its own default. A drum or a sound file is tuned to it.",
          "type": "number",
          "exclusiveMinimum": 0
        },
        "pitch": {
          "description": "Semitones above the pitch the instrument has by itself, for a drum or a sound file. Absent means 0.",
          "type": "number"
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
        "velocity": {
          "description": "How hard this note is played, for instruments that change their sound with it. `level` has how loud that is. Absent means 1.",
          "type": "number",
          "minimum": 0
        },
        "level": {
          "description": "Loudness of this note, on top of the level of the track. Absent means 1.",
          "type": "number",
          "minimum": 0
        },
        "pan": {
          "description": "Where this note is, on top of the place of the track. -1 is left, 1 is right. Absent means centre.",
          "type": "number",
          "minimum": -1,
          "maximum": 1
        },
        "filter": {
          "description": "How many octaves the filter is above where the track has it, for this note. Absent means 0.",
          "type": "number"
        },
        "params": {
          "description": "Settings of the instrument that this note has different from its track. One that is null is left out. Absent means none.",
          "type": "object",
          "additionalProperties": true
        },
        "slide": {
          "description": "Hold this note and glide into the next one on the track.",
          "type": "boolean"
        }
      }
    }
  }
}
