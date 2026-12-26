/** What can go in the place of a value. A change is a command without its instrument, such as `fast(2)`. */
export type Takes = 'number' | 'text' | 'switch' | 'list' | 'options' | 'track' | 'movement' | 'change' | 'function'

/** What the text between quotes means. `notation` is what a track plays, and `values` a setting that changes in the bar. */
export type TextKind =
  | 'notation' | 'values' | 'note' | 'scale' | 'root' | 'key' | 'track' | 'tracks' | 'bus' | 'length' | 'chord' | 'degree' | 'free'

/** A value that goes between brackets, or an option. */
export type Setting = {
  /** Options inside a group are written as `filter.type`. */
  readonly name: string
  readonly about: string
  /** The same in one line, with its range or its unit. Absent when that is all there is. */
  readonly line?: string
  readonly isOptional?: true
  /** Any number of them can follow each other. */
  readonly isRest?: true
  /** What it can be. Empty when it can be anything. */
  readonly takes: ReadonlyArray<Takes>
  /** What its text means, when it takes text. */
  readonly text?: TextKind
  readonly choices?: ReadonlyArray<string | number | boolean>
  /** What it is without it. */
  readonly usual?: unknown
  readonly range?: readonly [least: number, most: number]
  readonly isWhole?: true
  /** More than this is accepted, and sounds the same. */
  readonly most?: number
  readonly unit?: string
  /** The command that does the same, without its dot. */
  readonly command?: string
  /** The values that examples use, the most frequent first. */
  readonly seen?: ReadonlyArray<string | number>
  /** What the list in its place is made of, when that is no pattern. */
  readonly holds?: 'parts' | 'sections' | 'effects'
  /** What an object in its place can have. */
  readonly inside?: ReadonlyArray<Setting>
}

/** What sort of word it is. */
export type Kind = 'instrument' | 'command' | 'line' | 'movement' | 'effect' | 'function' | 'text'

/**
 * Where a word can be used.
 *
 * - `line`: at the start of a line.
 * - `instrument`: after the dot of an instrument.
 * - `change`: without an instrument, as in `.every(4, fast(2))`.
 * - `movement`: for a setting that moves by itself, as in `.cut(lfo(1))`.
 * - `value`: anywhere a value goes, in a song with imports.
 * - `text`: between the quotes that hold what a track plays.
 */
export type Place = 'line' | 'instrument' | 'change' | 'movement' | 'value' | 'text'

/** A live song has every word already. One with imports has to import what it uses. */
export type SongKind = 'live' | 'imports'

/** One word of the language. */
export type Entry = {
  /** Its name, with a dot in front for a command. A command that means something else on one instrument has that before it: `bass.filter`. */
  readonly id: string
  readonly name: string
  readonly kind: Kind
  readonly group: string
  /** Names that do the same. */
  readonly others?: ReadonlyArray<string>
  /** What it does, in one sentence. */
  readonly what: string
  /** The rest of the explanation. */
  readonly more?: string
  readonly places: ReadonlyArray<Place>
  readonly songs: ReadonlyArray<SongKind>
  /** The package to import it from. */
  readonly from?: string
  /** What goes between its brackets, in order. */
  readonly takes: ReadonlyArray<Setting>
  /** The options of an instrument or effect. */
  readonly options?: ReadonlyArray<Setting>
  readonly examples: ReadonlyArray<string>
  /** The only instruments that have this command, by the name they have in a live song. */
  readonly on?: ReadonlyArray<string>
  /** The instruments that have the command, but on which it changes nothing. */
  readonly nothingOn?: ReadonlyArray<string>
  /** It has no effect anywhere yet. */
  readonly isSilent?: true
  /** It is a value itself, so it has no brackets. */
  readonly isConstant?: true
  /** It makes a section, for an `arrangement`. */
  readonly isSection?: true
  /** What an instrument plays. */
  readonly plays?: 'hits' | 'notes'
  /** What a live song calls an instrument. */
  readonly live?: string
  /** Entries to read next, by id. */
  readonly related: ReadonlyArray<string>
  /** How often the examples use it. */
  readonly uses: number
  /** How often they use it to change a part now and then, as in `.every(4, p => p.fast(2))`. */
  readonly changes?: number
}
