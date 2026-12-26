import * as core from '@score/core'
import * as dsl from '@score/dsl'
import * as effects from '@score/effects'
import * as instruments from '@score/instruments'
import * as math from '@score/math'
import * as musical from '@score/musical'
import * as pattern from '@score/pattern'
import type { Shelf } from './read.js'

/** Everything a song in the app can import. */
export const SHELF: Shelf = {
  '@score/core': core,
  '@score/dsl': dsl,
  '@score/effects': effects,
  '@score/instruments': instruments,
  '@score/math': math,
  '@score/musical': musical,
  '@score/pattern': pattern,
}
