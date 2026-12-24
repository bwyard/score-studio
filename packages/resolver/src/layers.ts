import { isPhrase, onlyHits, soundOf, wholeOf } from '@score/dsl'
import type { PartDescriptor, Phrase } from '@score/dsl'
import { findInstrument } from '@score/instruments'
import { isHit, partInBar, piecesOf, variantsOf, withEveryChange } from './steps.js'
import type { Moment, Piece } from './steps.js'
import { textAt } from './values.js'

/** How a part plays: in any bar, in the pieces of a bar, and in whatever a song asks of it. */
export type Behaviour = {
  /** As it is written, before any change that only some bars play. */
  readonly written: PartDescriptor
  readonly at: (bar: number) => PartDescriptor
  readonly pieces: (bar: number) => ReadonlyArray<Piece>
  /** As it is written, and as each change makes it. */
  readonly variants: () => ReadonlyArray<PartDescriptor>
  /** With every change at once. */
  readonly everything: () => PartDescriptor
}

export const behaviourOf = (written: PartDescriptor, momentAt: (bar: number) => Moment): Behaviour => {
  const at = (bar: number): PartDescriptor => partInBar(written, momentAt(bar))
  return {
    written,
    at,
    pieces: bar => piecesOf(at(bar), momentAt(bar)),
    variants: () => variantsOf(written),
    everything: () => withEveryChange(written),
  }
}

const seenAs = ({ written, at, pieces, variants, everything }: Behaviour, view: (part: PartDescriptor) => PartDescriptor): Behaviour => ({
  written: view(written),
  at: bar => view(at(bar)),
  pieces: bar => pieces(bar).map(piece => ({ ...piece, part: view(piece.part) })),
  variants: () => variants().map(view),
  everything: () => view(everything()),
})

/** What all the layers of a part go through together: a bus with its level, effects and routes. */
export const together = (whole: Behaviour): Behaviour =>
  seenAs(whole, part => ({ ...part, ...EMPTY, ...wholeOf(part), instrumentType: 'bus', type: 'bus' }))

/** Everything a bus has no use for. */
const EMPTY: Partial<PartDescriptor> = { ...Object.fromEntries([
  '_pattern', '_notes', '_values', '_filter', '_adsr', '_tone', '_glide', '_chokeGroup', '_layers', '_chunks', '_every', '_volume', '_pan', '_modulations',
].map(name => [name, undefined])), props: {} }

/** The sound of the part itself, as one of its layers. */
export const itself = (whole: Behaviour): Behaviour => seenAs(whole, soundOf)

// ── Layers by name ────────────────────────────────────────────────────────────

type Named = Readonly<Record<string, PartDescriptor>>

const labelOf = ({ _name: name, instrumentType }: PartDescriptor): string => name ?? instrumentType

/** What a layer is called next to the others: its name or instrument, and its number among those that share it. */
const named = ({ _layers: layers = [] }: PartDescriptor, first: string): Named =>
  Object.fromEntries(layers.map((layer, i) => {
    const label = labelOf(layer)
    const same = [first, ...layers.slice(0, i).map(labelOf)].filter(other => other === label).length
    return [`${label}-${String(same + 1)}`, layer]
  }))

/** Every layer that some bar has, by name. They all stay, so that one which goes away can ring out. */
export const layersOf = ({ written, variants, everything }: Behaviour): Named =>
  [everything(), ...variants()].reduce<Named>((found, part) => ({ ...named(part, written.instrumentType), ...found }), {})

// ── What a layer plays ────────────────────────────────────────────────────────

const ONCE: ReadonlyArray<number> = Array.from({ length: 16 }, (_, step) => step === 0 ? 1 : 0)

const RHYTHM = ['_stretch', '_phase', '_mask', '_degrade', '_stepProb', '_humanize', '_swing', '_stutter', '_applyFn'] as const
const MELODY = ['_scale', '_mapNotesFn', '_dur', '_glide'] as const
/** Props that are about notes. */
const NOTE_PROPS = ['mode', 'rate', 'accentSteps', 'slideSteps']

const kindOf = ({ instrumentType }: PartDescriptor): string | undefined => findInstrument(instrumentType)?.kind

/** The pattern an instrument has by itself. */
const usualPattern = ({ instrumentType }: PartDescriptor): ReadonlyArray<number> => {
  const instrument = findInstrument(instrumentType)
  return instrument === undefined || instrument.kind === 'drone' ? ONCE : instrument.pattern
}

/** Whether a part without a pattern plays one of its notes on every step. */
const playsNotesInTurn = (part: PartDescriptor): boolean =>
  part._pattern === undefined && (part._notes ?? []).length > 0 && !['arpeggio', 'drone'].includes(kindOf(part) ?? '')

/** A chord is one hit. */
const oncePerChord = ({ bars, events }: Phrase): Phrase =>
  ({ bars, events: events.filter(({ at }, i) => events.findIndex(other => other.at === at) === i) })

/** When a part plays, without its notes. */
const rhythmOf = (part: PartDescriptor): NonNullable<PartDescriptor['_pattern']> => {
  if (isPhrase(part._pattern)) return oncePerChord(onlyHits(part._pattern))
  if (playsNotesInTurn(part)) return (part._notes ?? []).map(note => isHit(note) ? 1 : 0)
  return part._pattern ?? [...usualPattern(part)]
}

const notesOf = ({ _notes: notes = [], props }: PartDescriptor): NonNullable<PartDescriptor['_notes']> =>
  notes.length === 0 && props['note'] !== undefined ? [props['note'] as string | number] : notes

/** The layer's own, else those of the whole. */
const firstOf = (names: ReadonlyArray<keyof PartDescriptor>, layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> =>
  Object.fromEntries(names.map(name => [name, layer[name] ?? whole[name]] as const).filter(([, value]) => value !== undefined))

const isFollowing = ({ _pattern: pattern, _isCopy: isCopy }: PartDescriptor): boolean => pattern === undefined && isCopy !== true

const hasNotes = ({ _notes: notes = [] }: PartDescriptor): boolean => notes.length > 0

/** Whether a layer plays the notes of the whole, and not just its rhythm. */
const sharesNotes = (layer: PartDescriptor): boolean => isFollowing(layer) && !hasNotes(layer) && kindOf(layer) !== 'drum'

const melodyOf = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => ({
  ...firstOf(MELODY, layer, whole),
  ...(playsNotesInTurn(whole) ? {} : { _pattern: whole._pattern ?? [...usualPattern(whole)] }),
  _notes: notesOf(whole),
  props: { ...layer.props, ...Object.fromEntries(Object.entries(whole.props).filter(([name]) => NOTE_PROPS.includes(name))) },
})

const soundsLike = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => {
  const movements = [...(whole._modulations ?? []).filter(({ param }) => param === 'filter' || param === 'pitch'), ...(layer._modulations ?? [])]
  const { filter, pitch } = whole._values ?? {}
  return {
    ...firstOf(['_filter'], layer, whole),
    _values: { ...(filter === undefined || layer._filter !== undefined ? {} : { filter }), ...(pitch === undefined ? {} : { pitch }), ...layer._values },
    ...(movements.length === 0 ? {} : { _modulations: movements }),
  }
}

/** A layer with something of its own to play stays as it is. Any other plays along with the whole. */
const joined = (layer: PartDescriptor, whole: PartDescriptor): PartDescriptor => {
  if (!isFollowing(layer)) return layer
  const fields: Partial<PartDescriptor> = {
    ...firstOf(RHYTHM, layer, whole),
    _speed: (whole._speed ?? 1) * (layer._speed ?? 1),
    _nudge: (whole._nudge ?? 0) + (layer._nudge ?? 0),
    ...soundsLike(layer, whole),
    ...(sharesNotes(layer) ? melodyOf(layer, whole) : { _pattern: rhythmOf(whole) }),
  }
  return layer._as?.(fields) ?? { ...layer, ...fields }
}

const SEMITONES = 12

/** The octave and pitch of a layer count from those of the whole. */
const raised = (part: PartDescriptor, { _octave: octave = 0, _pitchOffset: pitch = 0 }: PartDescriptor): PartDescriptor => {
  const { _octave: own = 0, _pitchOffset: bend = 0 } = part
  return { ...part, _octave: octave + own + (pitch + bend) / SEMITONES, _pitchOffset: 0 }
}

/** A layer of a whole, after its own changes. */
type Layer = { readonly name: string; readonly first: string; readonly fallback: PartDescriptor; readonly momentAt: (bar: number) => Moment }

/** One layer of a part, as a part of its own. */
export const layerOf = (whole: Behaviour, { name, first, fallback, momentAt }: Layer): Behaviour => {
  const inside = (part: PartDescriptor): PartDescriptor => named(part, first)[name] ?? fallback
  const finish = (layer: PartDescriptor, around: PartDescriptor) => (part: PartDescriptor): PartDescriptor =>
    sharesNotes(layer) ? raised(part, around) : part

  const piecesIn = (outer: Piece, bar: number): ReadonlyArray<Piece> => {
    const layer = inside(outer.part)
    const finished = finish(layer, outer.part)
    const own = partInBar(joined(layer, outer.part), momentAt(bar))
    return piecesOf(own, momentAt(bar)).map(inner => ({
      from: Math.max(inner.from, outer.from),
      to: Math.min(inner.to, outer.to),
      part: finished(inner.part),
      silent: inner.silent || outer.silent,
      shift: (place: number) => {
        const shifts = [inner.shift(place), outer.shift(place), ...(isFollowing(layer) ? [textAt(outer.part, place)] : [])]
        return { level: shifts.reduce((product, { level }) => product * level, 1), pan: shifts.reduce((sum, { pan }) => sum + pan, 0) }
      },
    })).filter(({ from, to }) => from < to)
  }

  const whenIn = (part: PartDescriptor, look: (joined: PartDescriptor) => ReadonlyArray<PartDescriptor>): ReadonlyArray<PartDescriptor> => {
    const layer = named(part, first)[name]
    return layer === undefined ? [] : look(joined(layer, part)).map(finish(layer, part))
  }

  const everything = whole.everything()
  const written = inside(whole.written)
  return {
    written: finish(written, whole.written)(joined(written, whole.written)),
    at: bar => {
      const around = whole.at(bar)
      const layer = inside(around)
      return finish(layer, around)(partInBar(joined(layer, around), momentAt(bar)))
    },
    pieces: bar => whole.pieces(bar).flatMap(piece => piecesIn(piece, bar)),
    variants: () => whole.variants().flatMap(part => whenIn(part, variantsOf)),
    everything: () => finish(inside(everything), everything)(withEveryChange(joined(inside(everything), everything))),
  }
}

/** Whether a layer is there in a bar. */
export const isThere = (whole: Behaviour, { name, first }: Pick<Layer, 'name' | 'first'>, bar: number): boolean =>
  named(whole.at(bar), first)[name] !== undefined

/** Whether a layer takes the notes of a chord one after another, because the whole does. */
export const followsArpeggio = (layer: PartDescriptor, whole: PartDescriptor): boolean => sharesNotes(layer) && kindOf(whole) === 'arpeggio'

/** Whether a layer follows the chances of the whole, so that both leave out the same notes. */
export const sharesChances = isFollowing
