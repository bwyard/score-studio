import { isPhrase, onlyHits, soundOf, wholeOf } from '@score/dsl'
import type { PartDescriptor, Phrase } from '@score/dsl'
import { findInstrument, hasOwnFilter } from '@score/instruments'
import { barsOf, fittedBars, isHit, NO_BEND, partInBar, piecesOf, variantsOf, withEveryChange } from './steps.js'
import type { Lead, Moment, Piece } from './steps.js'
import { STEPS_PER_BAR } from './time.js'
import { DRONE_PITCH } from './pitch.js'
import { panOf, partAtFirst, pitchAt, textAt, volumeOf } from './values.js'
import { notesOf } from './written.js'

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
  /** Whether no change of some bars can give it other hits. */
  readonly isSteady: boolean
}

export const behaviourOf = (written: PartDescriptor, momentAt: (bar: number) => Moment): Behaviour => {
  const at = (bar: number): PartDescriptor => partInBar(written, momentAt(bar))
  return {
    written,
    at,
    pieces: bar => piecesOf(at(bar), momentAt(bar)),
    variants: () => variantsOf(written),
    everything: () => withEveryChange(written),
    isSteady: written._every === undefined,
  }
}

const seenAs = (behaviour: Behaviour, view: (part: PartDescriptor) => PartDescriptor): Behaviour => {
  const { written, at, pieces, variants, everything, isSteady } = behaviour
  return {
    isSteady,
    written: view(written),
    at: bar => view(at(bar)),
    pieces: bar => pieces(bar).map(piece => ({ ...piece, part: view(piece.part) })),
    variants: () => variants().map(view),
    everything: () => view(everything()),
  }
}

/** Everything a bus has no use for. */
const EMPTY: Partial<PartDescriptor> = { ...Object.fromEntries([
  '_pattern', '_notes', '_values', '_filter', '_adsr', '_tone', '_glide', '_perNote', '_chokeGroup', '_layers', '_chunks', '_every', '_volume', '_pan', '_modulations',
].map(name => [name, undefined])), props: {} }

/** What all the layers of a part go through together: a bus with its level, effects and routes. */
export const together = (whole: Behaviour): Behaviour => seenAs(whole, part => ({
  ...part, ...EMPTY, ...wholeOf(part), instrumentType: 'bus', type: 'bus',
  // The notes count from these.
  ...(part._values?.volume === undefined ? {} : { _volume: volumeOf(part) }),
  ...(part._values?.pan === undefined ? {} : { _pan: panOf(part) }),
}))

/** The sound of the part itself, as one of its layers. */
export const itself = (whole: Behaviour): Behaviour => {
  const { pieces, ...rest } = seenAs(whole, soundOf)
  // The bus has the level and the place that the notes count from.
  return { ...rest, pieces: bar => pieces(bar).map(piece => ({ ...piece, held: {} })) }
}

// ── Layers by name ────────────────────────────────────────────────────────────

const labelOf = ({ _name: name, instrumentType }: PartDescriptor): string => name ?? instrumentType

type Keyed = { readonly key: string; readonly label: string; readonly layer: PartDescriptor }

/** What tells a layer from the others in every bar: its label, the change that adds it, and its number among those. */
const keyed = ({ _layers: layers = [] }: PartDescriptor): ReadonlyArray<Keyed> => {
  const kinds = layers.map(layer => `${layer._origin ?? ''}|${labelOf(layer)}`)
  return layers.map((layer, i) => {
    const kind = kinds[i] ?? ''
    return { key: `${kind}|${String(kinds.slice(0, i).filter(other => other === kind).length)}`, label: labelOf(layer), layer }
  })
}

/** A layer that some bar has, and what it is called next to the others. */
export type NamedLayer = { readonly name: string; readonly key: string; readonly layer: PartDescriptor }

/** Every layer that some bar has. They all stay, so that one which goes away can ring out. */
export const layersOf = ({ written, variants, everything }: Behaviour): ReadonlyArray<NamedLayer> => {
  const found = [everything(), ...variants()].flatMap(keyed)
    .reduce<ReadonlyArray<Keyed>>((all, one) => all.some(({ key }) => key === one.key) ? all : [...all, one], [])
  return found.map(({ key, label, layer }, i) => {
    const same = [written.instrumentType, ...found.slice(0, i).map(other => other.label)].filter(other => other === label).length
    return { name: `${label}-${String(same + 1)}`, key, layer }
  })
}

const layerIn = (part: PartDescriptor, wanted: string): PartDescriptor | undefined => keyed(part).find(({ key }) => key === wanted)?.layer

// ── What a layer plays ────────────────────────────────────────────────────────

const ONCE: ReadonlyArray<number> = Array.from({ length: STEPS_PER_BAR }, (_, step) => step === 0 ? 1 : 0)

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
  part._pattern === undefined && (part._notes ?? []).length > 0 && !['arpeggio', 'drone', 'drum'].includes(kindOf(part) ?? '')

/** A chord is one hit, which is there as often as the most likely of its notes. */
const oncePerChord = ({ bars, events }: Phrase): Phrase => ({
  bars,
  events: events.filter(({ at }, i) => events.findIndex(other => other.at === at) === i).map(({ at, length, value }) => {
    const chance = Math.max(...events.filter(other => other.at === at).map(other => other.chance ?? 1))
    return { at, length, value, ...(chance === 1 ? {} : { chance }) }
  }),
})

type Pattern = NonNullable<PartDescriptor['_pattern']>

/** The pattern a part plays. A held note has no hits: it starts once in every bar. */
const patternOf = ({ part, takesTurns }: Lead): Pattern =>
  kindOf(part) === 'drone' && !takesTurns && !isPhrase(part._pattern) ? [...ONCE] : part._pattern ?? [...usualPattern(part)]

/** When a part plays, without its notes. */
const rhythmOf = (lead: Lead): Pattern => {
  const pattern = patternOf(lead)
  if (isPhrase(pattern)) return oncePerChord(onlyHits(pattern))
  return playsNotesInTurn(lead.part) ? lead.notes.map(note => isHit(note) ? 1 : 0) : pattern
}

const sharedNotes = (part: PartDescriptor): NonNullable<PartDescriptor['_notes']> => {
  const { _notes: notes = [], props } = part
  const usual = props['note'] as string | number | undefined ?? (kindOf(part) === 'drone' ? DRONE_PITCH : undefined)
  return notes.length === 0 && usual !== undefined ? [usual] : notes
}

/** The layer's own, else those of the whole. */
const firstOf = (names: ReadonlyArray<keyof PartDescriptor>, layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> =>
  Object.fromEntries(names.map(name => [name, layer[name] ?? whole[name]] as const).filter(([, value]) => value !== undefined))

/** Whether a layer has nothing of its own to play, so that it plays along with the whole. A sample that fits some bars has. */
export const isFollowing = (part: PartDescriptor): boolean =>
  part._pattern === undefined && part._isCopy !== true && fittedBars(part) === undefined

const hasNotes = ({ _notes: notes = [] }: PartDescriptor): boolean => notes.length > 0

/** Whether a layer plays the notes of the whole, and not just its rhythm. */
export const sharesNotes = (layer: PartDescriptor): boolean => isFollowing(layer) && !hasNotes(layer) && kindOf(layer) !== 'drum'

const melodyOf = (layer: PartDescriptor, lead: Lead): Partial<PartDescriptor> => {
  const { part: whole } = lead
  return {
    ...firstOf(MELODY, layer, whole),
    ...(playsNotesInTurn(whole) ? {} : { _pattern: patternOf(lead) }),
    _notes: sharedNotes(whole),
    props: { ...layer.props, ...Object.fromEntries(Object.entries(whole.props).filter(([name]) => NOTE_PROPS.includes(name))) },
  }
}

type Written = NonNullable<PartDescriptor['_modulations']>[number]

/** Whether a movement is one that a layer takes from its whole. */
const isShared = ({ param }: Written): boolean => param === 'filter' || param === 'pitch' || param === 'resonance'

/** A drum has a pitch of its own, and only hands that of its whole on to its layers. */
const taken = (layer: PartDescriptor, { param, source }: Written): Written =>
  ({ param, source, ...(param === 'pitch' && kindOf(layer) === 'drum' ? { isForLayers: true } : {}) })

/** Places of the movements that a layer takes from its whole, which it has before its own. */
export const sharedMovements = ({ _modulations: movements = [] }: PartDescriptor): ReadonlyArray<number> =>
  movements.flatMap((movement, i) => isShared(movement) ? [i] : [])

/** A layer that says nothing about where its filter is has it where the whole does. One filter for all notes has the first resonance. */
const filterOf = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => {
  const filter = layer._filter?.frequency === undefined ? whole._values?.filter : undefined
  const { _filter: usual } = hasOwnFilter(layer.instrumentType) ? whole : partAtFirst(whole)
  return {
    ...(usual === undefined && layer._filter === undefined ? {} : { _filter: { ...usual, ...layer._filter } }),
    _values: { ...(filter === undefined ? {} : { filter }), ...layer._values },
  }
}

const soundsLike = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => {
  const movements = [...(whole._modulations ?? []).filter(isShared).map(movement => taken(layer, movement)), ...(layer._modulations ?? [])]
  return { ...filterOf(layer, whole), ...(movements.length === 0 ? {} : { _modulations: movements }) }
}

/** The bars that a sample fits count for its layers as well. */
const rhythmPropsOf = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => {
  const bars = barsOf(layer) ?? barsOf(whole)
  return { ...firstOf(RHYTHM, layer, whole), ...(bars === undefined ? {} : { _stretch: bars }) }
}

/** The text for notes that a layer takes from its whole, where it says nothing itself. */
const textFrom = (layer: PartDescriptor, whole: PartDescriptor): Partial<PartDescriptor> => {
  const isOpen: Readonly<Record<string, boolean>> = {
    res: layer._filter?.Q === undefined, dur: sharesNotes(layer) && layer._dur === undefined, glide: sharesNotes(layer) && layer._glide === undefined,
  }
  const shared = Object.entries(whole._perNote ?? {}).filter(([command]) => isOpen[command] === true)
  return shared.length === 0 ? {} : { _perNote: { ...Object.fromEntries(shared), ...layer._perNote } }
}

/** A layer with something of its own to play stays as it is. Any other plays along with the whole. */
const joined = (layer: PartDescriptor, lead: Lead): PartDescriptor => {
  const { part: whole } = lead
  if (!isFollowing(layer)) return layer
  const fields: Partial<PartDescriptor> = {
    ...rhythmPropsOf(layer, whole),
    _speed: (whole._speed ?? 1) * (layer._speed ?? 1),
    _nudge: (whole._nudge ?? 0) + (layer._nudge ?? 0),
    ...soundsLike(layer, whole),
    ...textFrom(layer, whole),
    ...(sharesNotes(layer) ? melodyOf(layer, lead) : { _pattern: rhythmOf(lead) }),
  }
  return layer._as?.(fields) ?? { ...layer, ...fields }
}

const SEMITONES = 12

/** The octave and pitch of a layer count from those of the whole. */
const bendOf = (whole: PartDescriptor, place: number): number => pitchAt(whole, place) + SEMITONES * (whole._octave ?? 0)

type Layer = {
  readonly key: string
  readonly layer: PartDescriptor
  readonly momentAt: (bar: number) => Moment
  /** When and where the part around it plays, and whether that takes its notes in turn. */
  readonly around: { readonly moment: Moment; readonly takesTurns: boolean }
}

/** One layer of a part, as a part of its own. */
export const layerOf = (whole: Behaviour, { key, layer: fallback, momentAt, around: { moment, takesTurns } }: Layer): Behaviour => {
  const inside = (part: PartDescriptor): PartDescriptor => layerIn(part, key) ?? fallback
  const leadIn = (part: PartDescriptor, bar: number): Lead => ({ part, notes: notesOf(part, { ...moment, bar }), takesTurns })
  const within = (part: PartDescriptor): PartDescriptor => joined(inside(part), { part, notes: part._notes ?? [], takesTurns })

  const piecesIn = (outer: Piece, bar: number): ReadonlyArray<Piece> => {
    const layer = inside(outer.part)
    const lead = leadIn(outer.part, bar)
    const leads = isFollowing(layer) ? [...outer.leads, lead] : []
    const bend = sharesNotes(layer) ? (place: number): number => outer.bend(place) + bendOf(outer.part, place) : NO_BEND
    return piecesOf(partInBar(joined(layer, lead), momentAt(bar)), momentAt(bar)).map(inner => ({
      ...inner,
      from: Math.max(inner.from, outer.from),
      to: Math.min(inner.to, outer.to),
      silent: inner.silent || outer.silent,
      shift: (place: number) => {
        const shifts = [inner.shift(place), outer.shift(place), textAt(outer.part, place)]
        return {
          level: shifts.reduce((product, { level }) => product * level, 1),
          pan: shifts.reduce((sum, { pan }) => sum + pan, 0),
          velocity: shifts.reduce((product, { velocity }) => product * velocity, 1),
        }
      },
      bend,
      leads,
    })).filter(({ from, to }) => from < to)
  }

  const written = within(whole.written)
  return {
    written,
    at: bar => {
      const part = whole.at(bar)
      return partInBar(joined(inside(part), leadIn(part, bar)), momentAt(bar))
    },
    pieces: bar => whole.pieces(bar).flatMap(piece => piecesIn(piece, bar)),
    variants: () => whole.variants().flatMap(part => layerIn(part, key) === undefined ? [] : variantsOf(within(part))),
    everything: () => withEveryChange(within(whole.everything())),
    isSteady: whole.isSteady && written._every === undefined && !(playsNotesInTurn(whole.written) && whole.written._mapNotesFn !== undefined),
  }
}

/** Whether a layer is there in a bar. */
export const isThere = (whole: Behaviour, key: string, bar: number): boolean => layerIn(whole.at(bar), key) !== undefined

/** Whether a part takes the notes of a chord one after another. */
export const isArpeggio = (part: PartDescriptor): boolean => kindOf(part) === 'arpeggio'

/** Whether a layer leaves out the same notes as the whole: when it plays along, and when it is a copy. */
export const sharesChances = (layer: PartDescriptor): boolean => isFollowing(layer) || layer._isCopy === true
