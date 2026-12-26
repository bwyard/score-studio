import { isPhrase } from '@score/dsl'
import type { PartDescriptor } from '@score/dsl'
import { withChance } from './random.js'
import { chanceKey, listFrom } from './steps.js'
import type { Moment, Notes } from './steps.js'

/** The notes to take in turn: those written in the text, or those of `.notes()`. */
const writtenNotes = ({ _pattern: pattern, _notes: notes = [] }: PartDescriptor): Notes => {
  const inText = isPhrase(pattern) ? pattern.events.map(({ value }) => value) : []
  return inText.some(value => typeof value === 'string') ? inText : notes
}

/** The notes a part has in a bar, after `.mapNotes()`. */
export const notesOf = (part: PartDescriptor, moment: Moment): Notes => {
  const { _mapNotesFn: mapNotes } = part
  const notes = writtenNotes(part)
  const { bar, bpm, seed } = moment
  return mapNotes === undefined || notes.length === 0
    ? notes
    : withChance(`${chanceKey(moment)}/notes`, () => listFrom('.mapNotes()', mapNotes([...notes], { bar, bpm, steps: notes.length, seed })))
}

/** Whether `.mapNotes()` took every note away, which makes the bar a rest. */
export const isEmptied = (part: PartDescriptor, notes: Notes): boolean =>
  notes.length === 0 && part._mapNotesFn !== undefined && writtenNotes(part).length > 0
