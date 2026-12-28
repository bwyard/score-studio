import { lfo, logistic, lorenz, ou, ramp } from './modulation.js'
import { ScoreError } from '@score/core'
import type { PatternInput } from '@score/pattern'
import type { ChainablePart, PartDescriptor } from './chain.types.js'
import { Bus } from './bus.js'
import { isPart } from './every.js'
import { isOptions, optionCommands, OPTIONS } from './options.js'
import {
  AcousticGuitar, Arp, Bass303, Bass808, BassGuitar, Blown, Bowed, Clavinet, Donk, DX7Lead, Flugelhorn, FM6, FMSynth, FrenchHorn, Guitar, Hammond, Hoover, KarplusSynth, Noise, Pad, Piano, Pluck, Rain, Reese, Rhodes, StringMachine, SyncLead,
  Folded, Mallet, Swarm, Wind,
  Sample, Sax, Stab, SubSynth, SuperSaw, Synth, Theremin, Trombone, Trumpet, WavetableSynth, WobbleBass, Wurlitzer,
} from './melodic.js'
import {
  Clap909, Conga, Cowbell808, Crash, HiHat, Hihat808, Hihat909, HihatOpen808, HihatOpen909, Kick, Kick808, Kick909, KickHardcore, KickHardstyle,
  Ride, Rimshot, Shaker, Snare, Snare909, Tambourine, Tom,
  Clap808, Claves808, Conga808, Cymbal808, Maracas808, Rimshot808, Snare808, Tom808,
} from './percussion.js'
import { inRange, RANGES } from './ranges.js'
import { Song } from './song.js'
import { chord, readKey } from './theory.js'
import type { SectionDefinition, SectionType, SongDefinition, SongProps } from './types.js'

/** What an instrument plays: text, evenly spread hits, a list of 16ths, or a function. */
type Played = string | number | PatternInput<string | number> | (string | number)[]

const playing = (make: () => ChainablePart) => (what?: Played): ChainablePart =>
  what === undefined ? make() : make().play(what)

/** `most` is how many things fit between its brackets. */
const instrument = (about: string, make: (...args: never[]) => ChainablePart, most = make.length) => ({ about, make, most })

/** Sources of movement for `.modulate()`. `sine` is an instrument here, and `lfo` is a sine already. */
const SOURCES = { lfo, ramp, lorenz, ou, logistic }

/** The instruments of a live song, by the name you type. */
export const LIVE_INSTRUMENTS = {
  kick:     instrument('a short, round kick', playing(() => Kick())),
  kick909:  instrument('a hard kick with a click, like a TR-909', playing(() => Kick909())),
  kick808:  instrument('a deep kick that rings, like a TR-808', playing(() => Kick808())),
  hardstyle: instrument('a distorted kick with a long tail', playing(() => KickHardstyle())),
  hardcore: instrument('a harder, shorter one', playing(() => KickHardcore())),
  snare:    instrument('a snare', playing(() => Snare())),
  snare909: instrument('a snare with a lot of rattle, like a TR-909', playing(() => Snare909())),
  snare808: instrument('a snare like a TR-808', playing(() => Snare808())),
  clap:     instrument('a clap', playing(() => Clap909())),
  clap808:  instrument('a clap like a TR-808', playing(() => Clap808())),
  hat:      instrument('a closed hi-hat', playing(() => HiHat())),
  hat808:   instrument('a closed hi-hat like a TR-808', playing(() => Hihat808())),
  ohat:     instrument('an open hi-hat like a TR-808', playing(() => HihatOpen808())),
  hat909:   instrument('a closed hi-hat like a TR-909', playing(() => Hihat909())),
  ohat909:  instrument('an open hi-hat like a TR-909', playing(() => HihatOpen909())),
  crash:    instrument('a crash cymbal, for the first beat of a part', playing(() => Crash())),
  cymbal:   instrument('a cymbal like a TR-808, which rings for long', playing(() => Cymbal808())),
  ride:     instrument('a ride cymbal', playing(() => Ride())),
  tom:      instrument('a tom, which plays notes too', playing(() => Tom())),
  tom808:   instrument('a low, middle or high tom like a TR-808, which plays notes too', playing(() => Tom808())),
  conga:    instrument('a conga like a TR-808, which plays notes too', playing(() => Conga())),
  conga808: instrument('a low, middle or high conga like a TR-808, which plays notes too', playing(() => Conga808())),
  rim:      instrument('the edge of a snare, hit by a stick', playing(() => Rimshot())),
  rim808:   instrument('the same like a TR-808: a short, hard click', playing(() => Rimshot808())),
  claves:   instrument('two sticks of wood hit together, like a TR-808', playing(() => Claves808())),
  maracas:  instrument('maracas like a TR-808: a very short hiss', playing(() => Maracas808())),
  shaker:   instrument('a shaker', playing(() => Shaker())),
  tamb:     instrument('a tambourine', playing(() => Tambourine())),
  cowbell:  instrument('a cowbell like a TR-808', playing(() => Cowbell808())),
  sample:   instrument('a sound file: its path, then what it plays', (path: string, what?: Played) => playing(() => Sample(path))(what)),
  bass:     instrument('an acid bass like a TB-303', playing(() => Bass303())),
  bass808:  instrument('the long, deep bass of an 808 kick, as notes', playing(() => Bass808())),
  reese:    instrument('a dark bass of two saws that beat against each other', playing(() => Reese())),
  donk:     instrument('a short, hollow knock for offbeats', playing(() => Donk())),
  hoover:   instrument('the growling lead of early rave, which falls into its note', playing(() => Hoover())),
  synclead: instrument('a tearing lead whose overtones sweep down', playing(() => SyncLead())),
  piano:    instrument('a bright, short piano, as in house', playing(() => Piano())),
  bowed:    instrument('a string under a bow: violin, viola, cello or double bass', playing(() => Bowed())),
  blown:    instrument('a pipe that is blown: flute or clarinet', playing(() => Blown())),
  rain:     instrument('rain, from single drops to a downpour', playing(() => Rain())),
  stringmachine: instrument('the shimmering strings of a 1970s keyboard, for chords', playing(() => StringMachine())),
  wind:     instrument('wind in gusts, from a rush to a whistle', playing(() => Wind())),
  swarm:    instrument('eight saws that wander around the pitch, like bees', playing(() => Swarm())),
  folded:   instrument('a wave that folds back on itself: round to metallic', playing(() => Folded())),
  mallet:   instrument('a struck bar: marimba, vibraphone or glockenspiel', playing(() => Mallet())),
  noise:    instrument('noise through a filter, for risers and sweeps', playing(() => Noise())),
  synth:    instrument('a plain synth with a saw wave', playing(() => Synth('saw'))),
  square:   instrument('the same with a square wave: hollow', playing(() => Synth('square'))),
  tri:      instrument('the same with a triangle wave: soft', playing(() => Synth('tri'))),
  sine:     instrument('the same with a sine wave: pure', playing(() => Synth('sine'))),
  sub:      instrument('a thicker synth with detuned waves', playing(() => SubSynth())),
  fm:       instrument('a glassy or metallic FM synth', playing(() => FMSynth())),
  fm6:      instrument('six waves that bend each other, like a DX7: pianos, bells, basses and brass', playing(() => FM6())),
  supersaw: instrument('a wide stack of saws', playing(() => SuperSaw())),
  pad:      instrument('slow, soft chords', playing(() => Pad())),
  pluck:    instrument('a plucked string', playing(() => Pluck())),
  wub:      instrument('a bass whose filter goes up and down, twice a beat', playing(() => WobbleBass())),
  stab:     instrument('a short, bright chord sound', playing(() => Stab())),
  morph:    instrument('a wave that slowly turns into others', playing(() => WavetableSynth())),
  lead:     instrument('a hard digital lead', playing(() => DX7Lead())),
  keys:     instrument('an electric piano, like a Rhodes', playing(() => Rhodes())),
  wurli:    instrument('one with more bite, like a Wurlitzer', playing(() => Wurlitzer())),
  clav:     instrument('a funky string keyboard, like a Clavinet', playing(() => Clavinet())),
  organ:    instrument('an organ with drawbars, like a Hammond', playing(() => Hammond())),
  string:   instrument('a string plucked in the middle: soft', playing(() => KarplusSynth())),
  guitar:   instrument('an electric guitar', playing(() => Guitar())),
  acoustic: instrument('an acoustic guitar', playing(() => AcousticGuitar())),
  bassguitar: instrument('a bass guitar', playing(() => BassGuitar())),
  trumpet:  instrument('a trumpet', playing(() => Trumpet())),
  trombone: instrument('a trombone', playing(() => Trombone())),
  horn:     instrument('a French horn', playing(() => FrenchHorn())),
  flugel:   instrument('a flugelhorn: a softer trumpet', playing(() => Flugelhorn())),
  sax:      instrument('a saxophone', playing(() => Sax())),
  theremin: instrument('one voice that glides from note to note', playing(() => Theremin())),
  bus:      instrument('plays nothing by itself. Tracks go through it: the ones you name, and those with `.to()` or `.send()`', Bus, Infinity),
  arp:      instrument('plays the notes you give it one after another', (notes: string | (string | number)[], what?: Played) => playing(() => Arp(notes))(what)),
} as const

const refuse = (problem: string, fix: string): never => { throw ScoreError(`${problem}. ${fix}`, { received: undefined, fix, docs: '' }) }

// ── Commands without an instrument ────────────────────────────────────────────

type Command = { readonly name: string; readonly args: ReadonlyArray<unknown> }
type Commands = Readonly<Record<string, unknown>>

const NOT_COMMANDS: ReadonlySet<string> = new Set(['connect', 'disconnect', 'dispose', 'seed', '_as'])

const COMMANDS: ReadonlySet<string> = new Set([Bass303(), SubSynth(), FMSynth(), FM6()]
  .flatMap(part => Object.entries(part).filter(([, value]) => typeof value === 'function').map(([name]) => name))
  .concat(Object.keys(OPTIONS).flatMap(optionCommands).map(([name]) => name))
  .filter(name => !NOT_COMMANDS.has(name)))

/** Commands that take nothing, so they also work without brackets: `.every(4, rev)`. */
const BARE: ReadonlySet<string> = new Set(['rev', 'retrograde', 'palindrome', 'invert', 'halfTime', 'doubleTime', 'tripletTime', 'mute', 'solo', 'open'])

const run = (part: unknown, { name, args }: Command): unknown => {
  const command = isPart(part) ? (part as unknown as Commands)[name] : undefined
  if (typeof command === 'function') return (command as (...given: ReadonlyArray<unknown>) => unknown)(...args)
  return refuse(isPart(part) ? `${part._name ?? part.instrumentType} has no "${name}"` : `"${name}" needs a track`, 'docs/commands.md lists what every instrument can do.')
}

type Sound = ((part: unknown) => unknown) & { readonly _type: 'Sound' }

/** A function that puts commands on a part, and takes more commands itself: `cut(400).res(5)`. */
const sound = (commands: ReadonlyArray<Command>): Sound => new Proxy((part?: unknown): unknown =>
  // `rev()` means the same as `rev`.
  part === undefined ? sound(commands) : commands.reduce(run, part), {
  get: (target, key) => {
    if (key === '_type') return 'Sound'
    return typeof key === 'string' && COMMANDS.has(key)
      ? (...args: ReadonlyArray<unknown>) => sound([...commands, { name: key, args }])
      : Reflect.get(target, key) as unknown
  },
}) as Sound

const isMarked = (value: unknown, type: string): boolean =>
  typeof value === 'function' && (value as { readonly _type?: unknown })._type === type

/** A function of the scope that knows its name, to explain itself when it is used without brackets. */
const word = <F extends (...args: never[]) => unknown>(name: string, run: F): F => Object.assign(run, { _type: 'Word', word: name })

/** `open` also takes a value. */
const opening = (name: string): unknown => new Proxy(sound([{ name, args: [] }]), {
  apply: (command, _this, args: ReadonlyArray<unknown>) =>
    args[0] === undefined || isPart(args[0]) || Array.isArray(args[0]) ? Reflect.apply(command, undefined, args) as unknown : sound([{ name, args }]),
})

const freeCommand = (name: string): unknown => name === 'open' ? opening(name) : BARE.has(name)
  ? sound([{ name, args: [] }])
  : word(name, (...args: ReadonlyArray<unknown>) => sound([{ name, args }]))

// ── Words of a live song ──────────────────────────────────────────────────────

/** Lines that are about the whole song. A song with imports has none of them: there `Song()` takes the tempo, the key and the seed. */
export type LiveWords = {
  /**
   * Set the tempo.
   *
   * @param tempo - Beats a minute, from 10 to 1000. Four beats are a bar. 120 without this line.
   * @example
   * ```js
   * bpm(128)
   * kick('x*4')
   * ```
   */
  readonly bpm: (tempo: number) => void
  /**
   * Set the key, for notes written as numbers. `.scale()` gives one track another.
   *
   * @param key - A note and a scale. `'c major'` without this line.
   * @example
   * ```js
   * key('a minor')
   * bass('0 2 4 7')
   * ```
   */
  readonly key: (key: string) => void
  /**
   * Make everything that is left to chance the same each time the song starts.
   *
   * @param seed - A whole number of 0 or more. A song without this line picks a new one and shows it.
   * @example
   * ```js
   * seed(482913)
   * hat('x*16?')
   * ```
   */
  readonly seed: (seed: number) => void
  /**
   * Silence some tracks.
   *
   * @param tracks - Their names, in one text or one by one.
   * @example
   * ```js
   * kick('x*4')
   * hat('x*8')
   * mute('kick')
   * ```
   */
  readonly mute: (...tracks: ReadonlyArray<string>) => void
  /**
   * Silence all tracks but these.
   *
   * @param tracks - Their names, in one text or one by one.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2*8')
   * hat('x*8')
   * solo('kick bass')
   * ```
   */
  readonly solo: (...tracks: ReadonlyArray<string>) => void
  /**
   * Silence everything.
   *
   * @example
   * ```js
   * kick('x*4')
   * hush()
   * ```
   */
  readonly hush: () => void
  /**
   * The first section. The song goes through its sections in the order they are written, then starts again.
   *
   * @param bars - How long it is.
   * @param tracks - The names of the tracks that play. All of them without it.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2*8')
   * intro(8, 'kick')
   * drop(16)
   * ```
   */
  readonly intro: (bars: number, ...tracks: ReadonlyArray<string>) => void
  /**
   * A section that builds up to a drop. Like all five it only decides which tracks play: the rise comes from commands such as `.swell()`.
   *
   * @param bars - How long it is.
   * @param tracks - The names of the tracks that play. All of them without it.
   * @example
   * ```js
   * snare('x*16').swell(8)
   * kick('x*4')
   * build(8, 'snare')
   * drop(16, 'kick')
   * ```
   */
  readonly build: (bars: number, ...tracks: ReadonlyArray<string>) => void
  /**
   * The loudest section.
   *
   * @param bars - How long it is.
   * @param tracks - The names of the tracks that play. All of them without it.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2*8')
   * drop(16, 'kick bass')
   * ```
   */
  readonly drop: (bars: number, ...tracks: ReadonlyArray<string>) => void
  /**
   * A quiet section after a drop.
   *
   * @param bars - How long it is.
   * @param tracks - The names of the tracks that play. All of them without it.
   * @example
   * ```js
   * kick('x*4')
   * pad('<am f c g>')
   * drop(16)
   * breakdown(8, 'pad')
   * ```
   */
  readonly breakdown: (bars: number, ...tracks: ReadonlyArray<string>) => void
  /**
   * The last section.
   *
   * @param bars - How long it is.
   * @param tracks - The names of the tracks that play. All of them without it.
   * @example
   * ```js
   * kick('x*4')
   * bass('a2*8')
   * drop(16)
   * outro(8, 'kick')
   * ```
   */
  readonly outro: (bars: number, ...tracks: ReadonlyArray<string>) => void
}

// ── The stage ─────────────────────────────────────────────────────────────────

/** Collects what the lines of a live song make. */
export type Stage = {
  /** Everything a line can use, by name. */
  readonly scope: Readonly<Record<string, unknown>>
  /**
   * Take what a line made. An instrument becomes a track, and so does every one in a list. Anything else passes through.
   *
   * @param value - What the line made.
   * @param name - The name the line gave it, if any.
   * @returns The value, to go on with.
   */
  readonly add: (value: unknown, name?: string) => unknown
  /**
   * Take what a line made from a variable, as in `lead.vol(0.5)`.
   *
   * @param variable - What the variable holds.
   * @param value - What the line made.
   * @returns What the variable holds from now on: the changed track, or what it held before.
   */
  readonly change: (variable: unknown, value: unknown) => unknown
  /** The song so far. */
  readonly song: () => SongDefinition
}

type Track = {
  readonly name: string
  readonly part: ChainablePart
  readonly variable?: string
  /** The part after each line that changed it. */
  readonly versions: ReadonlyArray<PartDescriptor>
}
type Section = { readonly sectionType: SectionType; readonly bars: number; readonly names: ReadonlyArray<string> | undefined }

const SECTIONS = { intro: 'intro', build: 'buildup', drop: 'drop', breakdown: 'breakdown', outro: 'outro' } as const satisfies Readonly<Record<string, SectionType>>

const namesIn = (value: unknown): ReadonlyArray<string> => {
  if (typeof value === 'string') return value.split(/[\s,]+/).filter(name => name !== '')
  const name = isPart(value) ? value._name : (value as { readonly trackName?: unknown } | undefined)?.trackName
  return typeof name === 'string' ? [name] : refuse('A section needs the names of its tracks', 'Write them as text, e.g. drop(16, "kick bass").')
}

/** Tracks that a line silences, or lets play alone. */
type Hold = { readonly action: 'mute' | 'solo'; readonly names: ReadonlyArray<string> }

const isTrackName = (value: unknown): boolean => typeof value === 'string' || isMarked(value, 'Instrument')

/** `mute('kick')` is about a track, `mute(lead)` and `.every(4, mute)` are the command. */
const holding = (action: Hold['action'], hold: (names: ReadonlyArray<string>) => void): unknown =>
  new Proxy(sound([{ name: action, args: [] }]), {
    apply: (command, _this, args: ReadonlyArray<unknown>) => {
      if (args.length === 0 || !args.every(isTrackName)) return Reflect.apply(command, undefined, args) as unknown
      hold(args.flatMap(namesIn))
      return undefined
    },
  })

const held = (holds: ReadonlyArray<Hold>) => (track: Track): Track => {
  const isHeld = (wanted: Hold['action']): boolean => holds.some(({ action, names }) => action === wanted && names.includes(track.name))
  const quiet = isHeld('mute') ? track.part.mute() : track.part
  return { ...track, part: isHeld('solo') ? quiet.solo() : quiet }
}

const layersIn = (part: PartDescriptor): ReadonlyArray<PartDescriptor> => part._layers ?? []

/** Also the layers that only some bars have, and those inside a layer that is no track itself. */
const everyLayerIn = (part: PartDescriptor, isTrack: (layer: PartDescriptor) => boolean): ReadonlyArray<PartDescriptor> =>
  [...layersIn(part), ...(part._every ?? []).flatMap(({ change }) => layersIn(change(part)))]
    .flatMap(layer => isTrack(layer) ? [layer] : [layer, ...everyLayerIn(layer, isTrack)])

/** The tracks that play by themselves, and for each of the others the name of the one it is a layer of. */
type Layered = { readonly tracks: ReadonlyArray<Track>; readonly inside: ReadonlyMap<string, string> }

/** A track that is given to `.layer()` plays there, as later lines leave it, and no longer by itself. */
const withLayers = (tracks: ReadonlyArray<Track>): Layered => {
  const trackOf = (layer: PartDescriptor): Track | undefined => tracks.find(({ versions }) => versions.includes(layer))
  // A track may be a layer of itself, as it was before.
  const usedBy = new Map(tracks.map(track => [track, new Set(everyLayerIn(track.part, layer => trackOf(layer) !== undefined).map(trackOf).filter(other => other !== undefined && other !== track))]))
  const holds = (track: Track, wanted: Track, seen: ReadonlyArray<Track> = []): boolean =>
    [...usedBy.get(track) ?? []].some(other => other === wanted || (other !== undefined && !seen.includes(other) && holds(other, wanted, [...seen, other])))
  const round = tracks.find(track => holds(track, track))
  if (round !== undefined) refuse(`${round.name} is a layer of its own layer`, 'Only one of two tracks can have the other as a layer.')

  const latest = (part: PartDescriptor, inside: Track): PartDescriptor => {
    const layers = layersIn(part).map(layer => {
      const track = trackOf(layer)
      if (track === undefined) return latest(layer, inside)
      return track === inside ? layer : latest(track.part, track)
    })
    const later = part._every?.map(variation => ({ ...variation, change: (now: PartDescriptor) => latest(variation.change(now), inside) }))
    const isPlain = usedBy.get(inside)?.size === 0
    return isPlain ? part : part._as?.({ ...(layers.length === 0 ? {} : { _layers: layers }), ...(later === undefined ? {} : { _every: later }) }) ?? part
  }
  const taken = new Set([...usedBy.values()].flatMap(used => [...used]))
  return {
    tracks: tracks.filter(track => !taken.has(track)).map(track => ({ ...track, part: latest(track.part, track) as ChainablePart })),
    inside: new Map([...usedBy].flatMap(([track, used]) => [...used].flatMap(layer => layer === undefined ? [] : [[layer.name, track.name] as const]))),
  }
}

const sectionOf = (sectionType: SectionType, bars: unknown, tracks: ReadonlyArray<unknown>): Section =>
  Number.isInteger(bars) && Number(bars) > 0
    ? { sectionType, bars: Number(bars), names: tracks.length === 0 ? undefined : tracks.flatMap(namesIn) }
    : refuse('A section needs its length in bars', 'Write a whole number first, e.g. drop(16, "kick bass").')

const arranged = ({ tracks, inside }: Layered) => ({ sectionType, bars, names }: Section): SectionDefinition => {
  const layers = (names ?? []).flatMap(name => {
    const of = tracks.some(track => track.name === name) ? undefined : inside.get(name)
    return of === undefined ? [] : [{ name, of }]
  })
  const playing = names === undefined ? tracks : tracks.filter(({ name }) => names.includes(name))
  return {
    _type: 'SectionDefinition',
    sectionType,
    bars,
    tracks: playing.map(({ part }) => part) as unknown as SectionDefinition['tracks'],
    missing: (names ?? []).filter(name => !inside.has(name) && !tracks.some(track => track.name === name)),
    ...(layers.length === 0 ? {} : { layers }),
  }
}

const tempoFrom = (tempo: unknown): number => inRange(RANGES.tempo, tempo, { setting: 'bpm', example: 'bpm(128)' })

const seedFrom = (seed: unknown): number =>
  Number.isSafeInteger(seed) && Number(seed) >= 0 ? Number(seed) : refuse('seed needs a whole number of 0 or more', 'Write e.g. seed(42).')

const keyFrom = (key: unknown): string => {
  if (typeof key !== 'string') return refuse('key needs a note and a scale', "Write them as text, e.g. key('a minor').")
  readKey(key)
  return key
}

/** A line that goes on with a track, such as `lead.vol(0.5)`, changes it. Any other makes a new one. */
const withTrack = (tracks: ReadonlyArray<Track>, track: Track): ReadonlyArray<Track> =>
  tracks.some(({ part }) => part.id === track.part.id)
    ? tracks.map(known => known.part.id === track.part.id ? { ...known, ...track, versions: [...known.versions, ...track.versions] } : known)
    : [...tracks, track]

const explainStray = (value: unknown): void => {
  const { _type: type, trackName, word: name } = (value ?? {}) as { readonly _type?: unknown; readonly trackName?: string; readonly word?: string }
  if (isMarked(value, 'Word')) refuse(`${name ?? ''} needs brackets`, 'docs/commands.md shows how to write it.')
  if (isMarked(value, 'Instrument')) refuse(`${trackName ?? ''} needs brackets`, `Write what it plays, e.g. ${trackName ?? 'kick'}('x*4').`)
  if (type === 'ModulationDescriptor') refuse('A movement needs a track', "Give it one, e.g. bass('a2*8').modulate('cut', lfo(2)).")
  if (isMarked(value, 'Sound')) refuse('A command needs a track', "Put it after an instrument, e.g. bass('a2*8').cut(400), or give it a name: dark = cut(400).")
}

/** What some instruments cannot do without, which can also be an option. */
const NEEDED: Readonly<Partial<Record<string, readonly [option: string, example: string]>>> = {
  sample: ['path', "sample('clap.wav', { rate: .5 })"],
  arp:    ['notes', "arp('c4 e4 g4', { mode: 'down' })"],
}

type Options = Readonly<Record<string, unknown>>

/** What is between the brackets of an instrument: what it plays, and options. */
const readGiven = (trackName: string, given: ReadonlyArray<unknown>): { readonly args: ReadonlyArray<unknown>; readonly options: ReadonlyArray<Options> } => {
  const options = given.filter(isOptions) as ReadonlyArray<Options>
  const args = given.filter(one => !isOptions(one))
  const [name, example] = NEEDED[trackName] ?? []
  const [first, ...others] = options
  if (name === undefined || (given[0] !== undefined && !isOptions(given[0]))) return { args, options }
  const { [name]: needed, ...rest } = first ?? {}
  return needed === undefined
    ? refuse(`${trackName} needs its ${name}`, `Write it first, e.g. ${String(example)}.`)
    : { args: [needed, ...args], options: [rest, ...others] }
}

/**
 * Start collecting a live song.
 *
 * BOUNDARY — it remembers what the lines did, in order. The song it gives is plain data.
 *
 * @returns A stage with nothing on it, at 120 BPM.
 */
export const createStage = (): Stage => {
  const state: { bpm: number; seed?: number; key?: string; tracks: ReadonlyArray<Track>; sections: ReadonlyArray<Section>; holds: ReadonlyArray<Hold>; isHushed: boolean } =
    { bpm: 120, tracks: [], sections: [], holds: [], isHushed: false }

  const instruments = Object.entries(LIVE_INSTRUMENTS).map(([trackName, { make, most }]) => [trackName, Object.assign(
    (...given: ReadonlyArray<unknown>) => {
      const { args, options } = readGiven(trackName, given)
      if (args.length > most) refuse(`${trackName} takes ${String(most)} thing${most === 1 ? '' : 's'} between its brackets, not ${String(args.length)}`, 'Put everything it plays in one text, e.g. "x x*2", and options after it.')
      const part = (make as (...given: ReadonlyArray<unknown>) => ChainablePart)(...args).name(trackName)
      return options.length === 0 ? part : part.set(...options)
    },
    { _type: 'Instrument', trackName },
  )] as const)

  const sections = Object.entries(SECTIONS).map(([name, sectionType]) => [name, word(name, (bars: unknown, ...tracks: ReadonlyArray<unknown>) => {
    state.sections = [...state.sections, sectionOf(sectionType, bars, tracks)]
  })] as const)

  const holds = (['mute', 'solo'] as const).map(action => [action, holding(action, names => { state.holds = [...state.holds, { action, names }] })] as const)

  const settings: Readonly<Record<string, (value: unknown) => void>> = {
    bpm: word('bpm', tempo => { state.bpm = tempoFrom(tempo) }),
    seed: word('seed', seed => { state.seed = seedFrom(seed) }),
    key: word('key', key => { state.key = keyFrom(key) }),
  }

  const addPart = (made: ChainablePart, name?: string): ChainablePart => {
    const part = name === undefined || made._name === name ? made : made.name(name)
    const others = state.tracks.filter(({ variable }) => name === undefined || variable !== name)
    state.tracks = withTrack(others, { name: part._name ?? part.instrumentType, part, versions: [part], ...(name === undefined ? {} : { variable: name }) })
    return part
  }

  const add: Stage['add'] = (value, name) => {
    const setting = name === undefined ? undefined : settings[name]
    if (setting !== undefined) {
      setting(value)
      return setting
    }
    if (name === undefined) explainStray(value)
    if (Array.isArray(value)) return value.map((item: unknown) => isPart(item) ? addPart(item as ChainablePart) : item)
    return isPart(value) ? addPart(value as ChainablePart, name) : value
  }

  return {
    scope: {
      ...Object.fromEntries([...COMMANDS].map(name => [name, freeCommand(name)])),
      ...Object.fromEntries([...instruments, ...sections, ...holds]),
      hush: word('hush', () => { state.isHushed = true }),
      ...settings,
      chord,
      ...SOURCES,
    },

    add,

    change: (variable, value) => {
      const added = add(value)
      return isPart(variable) && isPart(added) && variable.id === added.id ? added : variable
    },

    song: () => {
      const { bpm, seed, key } = state
      const known = state.tracks.map(held(state.isHushed ? [{ action: 'mute', names: state.tracks.map(({ name }) => name) }] : state.holds))
      const missing = [...new Set(state.holds.flatMap(({ names }) => names))].filter(name => !known.some(track => track.name === name))
      const layered = withLayers(known)
      const parts = layered.tracks.map(({ part }) => part) as unknown as SongProps['tracks']
      // With every line commented out there is a song all the same: a silent one.
      const song = Song({ bpm, tracks: parts.length > 0 ? parts : [Kick()] as unknown as SongProps['tracks'], ...(seed === undefined ? {} : { seed }), ...(key === undefined ? {} : { key }) })
      return { ...song, tracks: parts, arrangement: state.sections.map(arranged(layered)), ...(missing.length === 0 ? {} : { missing }) }
    },
  }
}
