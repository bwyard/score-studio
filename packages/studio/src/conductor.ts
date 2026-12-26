import type { Answer, Problem, Score } from './generated/song-room.js'
import type { BarHeard, EngineEvent } from './generated/studio-engine.js'
import type { Asked, Position, RoomRequest, SongCode } from './requests.js'

/** A version of a song, as it was when somebody ran it. The number tells it from the others. */
export type Version = SongCode & { readonly version: number }

/** Where a problem comes from: an edit that does not play, the song that plays, or the sound itself. */
export type Trouble = Problem & { readonly from: 'edit' | 'song' | 'sound'; readonly version?: number }

/** A bar that was sent, and the version it is from. */
export type Sent = { readonly line: number; readonly score: Score; readonly version: number }

/** What comes out of the speakers. */
export type Heard = Sent & { readonly bar: number; readonly repeated: boolean }

/** A bar that a room was asked about and has not answered yet. */
type Open = { readonly request: number }

/** The version that plays. It has no room for a moment when the last one did not answer. */
type Player = {
  readonly room?: number
  readonly song: Version
  readonly now: string
  /** The bar that started last. */
  readonly bar: number
  readonly open: ReadonlyArray<Open>
  /** It sent something that nobody asked for, and would do it again. */
  readonly isClosed?: boolean
}

/** A version that is being tried while the other one plays. */
type Candidate = { readonly room: number; readonly request: number; readonly song: Version; readonly open: ReadonlyArray<Open> }

type Idle = { readonly is: 'stopped' }
type Opening = { readonly is: 'opening'; readonly room: number; readonly request: number; readonly song: Version }
type Playing = {
  readonly is: 'playing'
  readonly take: number
  readonly player: Player
  readonly candidate?: Candidate
  /** Lines that were sent to the engine. */
  readonly count: number
  /** Those that can still be heard. */
  readonly sent: ReadonlyArray<Sent>
  readonly heard?: Heard
  /** An edit that plays from the next bar, and its first line. */
  readonly waiting?: { readonly line: number; readonly bar: number; readonly version: number }
  /** What the song asks for that nobody will hear. */
  readonly unheard: ReadonlyArray<string>
  /** What the engine said. */
  readonly said: ReadonlyArray<string>
  /** The last line that was sent. */
  readonly plan: string
}

/** Everything about playing. */
export type Show = {
  readonly stage: Idle | Opening | Playing
  readonly trouble?: Trouble
  /** Counts everything that needs a number of its own. */
  readonly next: number
}

/** Something that happened. */
export type ShowEvent =
  /** Somebody wants to hear this version: from the start, or from the next bar when another one plays. */
  | { readonly type: 'run'; readonly song: SongCode & { readonly version: number } }
  | { readonly type: 'stop' }
  /** Silence now. */
  | { readonly type: 'panic' }
  | { readonly type: 'answered'; readonly room: number; readonly answer: Answer }
  /** A room did not answer in time, or said something that nobody asked it. */
  | { readonly type: 'lost'; readonly room: number; readonly request?: number; readonly why?: 'broken' }
  | { readonly type: 'engine'; readonly take: number; readonly event: EngineEvent }

/** Something to do. */
export type ShowEffect =
  /** Ask a room. A number that was not used before is a new room. */
  | { readonly type: 'ask'; readonly room: number; readonly asked: Asked; readonly within: number }
  | { readonly type: 'dismiss'; readonly room: number }
  | { readonly type: 'play'; readonly take: number; readonly lines: ReadonlyArray<string> }
  | { readonly type: 'send'; readonly take: number; readonly lines: ReadonlyArray<string> }
  | { readonly type: 'fade' }
  | { readonly type: 'silence' }

export type Step = readonly [Show, ReadonlyArray<ShowEffect>]

/** Before anything was played. */
export const SILENT: Show = { stage: { is: 'stopped' }, next: 0 }

/** Milliseconds a song has to be read, and to work out one more bar. A song that takes longer has a loop without an end. */
const TIME_TO_READ = 4_000
const TIME_FOR_BAR = 2_000

const TOO_LONG = 'This takes too long. Look for a loop that never ends.'
const BROKEN = 'The song sent the app something it cannot use, so it was stopped. Take out code that changes how messages are sent.'

const MOST_SAID = 50

const askOf = (room: number, request: number, what: RoomRequest): ShowEffect =>
  ({ type: 'ask', room, asked: { request, what }, within: what.type === 'bar' ? TIME_FOR_BAR : TIME_TO_READ })

const dismiss = (...rooms: ReadonlyArray<number | undefined>): ReadonlyArray<ShowEffect> =>
  rooms.flatMap(room => room === undefined ? [] : [{ type: 'dismiss', room }])

/** Every room that is busy with a song. */
const roomsOf = (stage: Show['stage']): ReadonlyArray<number | undefined> => {
  if (stage.is === 'opening') return [stage.room]
  return stage.is === 'playing' ? [stage.player.room, stage.candidate?.room] : []
}

const without = <T extends object, K extends keyof T>(value: T, key: K): Omit<T, K> => {
  const { [key]: _, ...rest } = value
  return rest
}

const stopped = (show: Show, trouble?: Trouble): Show =>
  ({ stage: { is: 'stopped' }, next: show.next, ...(trouble === undefined ? {} : { trouble }) })

const positionOf = ({ now, bar }: Player): Position => ({ now, bar })

// ── Running a version ─────────────────────────────────────────────────────────

const open = (show: Show, song: Version): Step => {
  const [room, request] = [show.next, show.next + 1]
  return [
    { stage: { is: 'opening', room, request, song }, next: show.next + 2 },
    [...dismiss(...roomsOf(show.stage)), askOf(room, request, { type: 'start', song })],
  ]
}

/** The version that plays is left alone until the new one has proved that it works. */
const tryOut = (show: Show, stage: Playing, song: Version): Step => {
  const [room, request] = [show.next, show.next + 1]
  return [
    { ...show, next: show.next + 2, stage: { ...stage, candidate: { room, request, song, open: [] } } },
    [...dismiss(stage.candidate?.room), askOf(room, request, { type: 'change', from: positionOf(stage.player), song })],
  ]
}

const numbered = (count: number, version: number, { bars }: Answer): ReadonlyArray<Sent> =>
  bars.map(({ score }, i) => ({ line: count + i, score, version }))

const linesOf = ({ bars }: Answer): ReadonlyArray<string> => bars.map(({ plan }) => plan)

const begin = (show: Show, { room, song }: Opening, answer: Answer): Step => {
  const { now, problem } = answer
  if (problem !== undefined || now === undefined) return [stopped(show, { message: TOO_LONG, ...problem, from: 'edit', version: song.version }), dismiss(room)]
  const lines = linesOf(answer)
  const take = show.next
  return [
    {
      next: take + 1,
      stage: {
        is: 'playing', take, player: { room, song, now, bar: 0, open: [] }, count: lines.length, sent: numbered(0, song.version, answer),
        unheard: answer.unheard, said: [], plan: lines.at(-1) ?? '',
      },
    },
    [{ type: 'play', take, lines }],
  ]
}

const sendLines = (stage: Playing, version: number, answer: Answer): readonly [Playing, ReadonlyArray<ShowEffect>] => {
  const lines = linesOf(answer)
  if (lines.length === 0) return [stage, []]
  const next = { ...stage, count: stage.count + lines.length, sent: [...stage.sent, ...numbered(stage.count, version, answer)], plan: lines.at(-1) ?? '' }
  return [next, [{ type: 'send', take: stage.take, lines }]]
}

/** What it said about one track is still so for as long as that has the setting. Anything else was about a moment. */
const isLasting = (line: string): boolean => /^\S+: /.test(line)

const takeOver = (show: Show, stage: Playing, candidate: Candidate, answer: Answer): Step => {
  const { room, song } = candidate
  const { now, problem, from = 0 } = answer
  const rest = without(stage, 'candidate')
  if (problem !== undefined || now === undefined) {
    return [{ ...show, stage: rest, trouble: { message: TOO_LONG, ...problem, from: 'edit', version: song.version } }, dismiss(room)]
  }
  const [sent, effects] = sendLines(rest, song.version, answer)
  // The bars that were worked out before the edit come first.
  const first = Math.max(0, answer.bars.map(({ score }) => score.bar).lastIndexOf(from))
  return [
    {
      next: show.next,
      stage: {
        ...sent,
        player: { room, song, now, bar: stage.player.bar, open: candidate.open },
        waiting: { line: stage.count + first, bar: from, version: song.version },
        unheard: answer.unheard,
        said: stage.said.filter(isLasting),
      },
    },
    [...dismiss(stage.player.room), ...effects],
  ]
}

// ── Following the engine ──────────────────────────────────────────────────────

const answeredBar = (show: Show, stage: Playing, answer: Answer): Step => {
  const { player } = stage
  const [sent, effects] = sendLines(stage, player.song.version, answer)
  const next: Playing = {
    ...sent,
    player: { ...player, now: answer.now ?? player.now, open: player.open.filter(({ request }) => request !== answer.request) },
  }
  if (answer.problem !== undefined) {
    return [{ ...show, stage: next, trouble: show.trouble ?? { ...answer.problem, from: 'song', version: player.song.version } }, effects]
  }
  const isOver = effects.length > 0 && show.trouble?.from === 'song'
  return [{ ...(isOver ? without(show, 'trouble') : show), stage: next }, effects]
}

const answered = (show: Show, room: number, answer: Answer): Step => {
  const { stage } = show
  if (stage.is === 'opening') return stage.room === room ? begin(show, stage, answer) : [show, []]
  if (stage.is === 'stopped') return [show, []]
  const { candidate, player } = stage
  if (candidate?.room === room && candidate.request === answer.request) return takeOver(show, stage, candidate, answer)
  return player.room === room ? answeredBar(show, stage, answer) : [show, []]
}

/** A version whose last room did not answer goes on in a new one. */
const askPlayer = (show: Show, stage: Playing, bar: number): Step => {
  const { player } = stage
  if (player.isClosed === true) return [{ ...show, stage: { ...stage, player: { ...player, bar } } }, []]
  const [room, request] = [player.room ?? show.next, show.next + 1]
  const next: Player = { ...player, room, bar, open: [...player.open, { request }] }
  const what: RoomRequest = player.room === undefined ? { type: 'resume', from: positionOf(next), song: next.song } : { type: 'bar', bar }
  return [{ ...show, next: show.next + 2, stage: { ...stage, player: next } }, [askOf(room, request, what)]]
}

/** A version that is being tried has to know where the song is as well. */
const askCandidate = (show: Show, bar: number): Step => {
  const { stage, next: request } = show
  if (stage.is !== 'playing' || stage.candidate === undefined) return [show, []]
  const { candidate } = stage
  return [
    { ...show, next: request + 1, stage: { ...stage, candidate: { ...candidate, open: [...candidate.open, { request }] } } },
    [askOf(candidate.room, request, { type: 'bar', bar })],
  ]
}

const barStarted = (show: Show, stage: Playing, bar: number): Step => {
  const [asked, mine] = askPlayer(show, stage, bar)
  const [next, theirs] = askCandidate(asked, bar)
  return [next, [...mine, ...theirs]]
}

const barHeard = (show: Show, stage: Playing, { bar, line, repeated }: BarHeard): Show => {
  const found = stage.sent.find(sent => sent.line === line)
  if (found === undefined) return show
  const isHere = stage.waiting !== undefined && line >= stage.waiting.line
  return {
    ...show,
    stage: {
      ...(isHere ? without(stage, 'waiting') : stage),
      heard: { ...found, bar, repeated },
      sent: stage.sent.filter(sent => sent.line >= line),
    },
  }
}

const engineSpoke = (show: Show, stage: Playing, event: EngineEvent): Step => {
  switch (event.type) {
    case 'bar':   return barStarted(show, stage, event.bar)
    case 'heard': return [barHeard(show, stage, event), []]
    case 'said':  return [{ ...show, stage: { ...stage, said: [...stage.said.filter(line => line !== event.text), event.text].slice(-MOST_SAID) } }, []]
    case 'ended': return [
      stopped(show, event.reason === undefined ? show.trouble : { message: event.reason, from: 'sound' }),
      dismiss(...roomsOf(stage)),
    ]
  }
}

type Lost = Extract<ShowEvent, { readonly type: 'lost' }>

const reasonOf = ({ why }: Lost): string => why === 'broken' ? BROKEN : TOO_LONG

/** The music goes on whatever happens to a room: the engine repeats the last bar until there is another one. */
const lost = (show: Show, event: Lost): Step => {
  const { room } = event
  const message = reasonOf(event)
  const { stage } = show
  const trouble = (from: Trouble['from'], { version }: Version): Trouble => ({ message, from, version })
  if (stage.is === 'opening' && stage.room === room) return [stopped(show, trouble('edit', stage.song)), dismiss(room)]
  if (stage.is !== 'playing') return [show, []]
  const { candidate, player } = stage
  if (candidate?.room === room) return [{ ...show, stage: without(stage, 'candidate'), trouble: trouble('edit', candidate.song) }, dismiss(room)]
  if (player.room !== room) return [show, []]
  const left = { ...without(player, 'room'), open: [], isClosed: event.why === 'broken' }
  return [{ ...show, stage: { ...stage, player: left }, trouble: show.trouble ?? trouble('song', player.song) }, dismiss(room)]
}

const end = (show: Show, how: 'fade' | 'silence'): Step => [
  stopped(show),
  [...dismiss(...roomsOf(show.stage)), ...(show.stage.is === 'playing' || how === 'silence' ? [{ type: how }] : [])],
]

/**
 * What to do about something that happened while songs are played and edited.
 *
 * Every version of a song runs in a room of its own. An edit is tried in a new room, which goes on from where the song
 * is, and only takes over when it works. So a mistake or a loop without an end never gets near the music.
 *
 * @param show - How things are.
 * @param event - What happened.
 * @returns How things are now, and what has to be done.
 */
export const conduct = (show: Show, event: ShowEvent): Step => {
  const { stage } = show
  switch (event.type) {
    case 'run':      return stage.is === 'playing' ? tryOut(show, stage, event.song) : open(show, event.song)
    case 'stop':     return end(show, 'fade')
    case 'panic':    return end(show, 'silence')
    case 'answered': return answered(show, event.room, event.answer)
    case 'lost':     return lost(show, event)
    case 'engine':   return stage.is === 'playing' && stage.take === event.take ? engineSpoke(show, stage, event.event) : [show, []]
  }
}

/**
 * What the engine and the song leave out, in the newest version.
 *
 * The engine says each thing once, so what it said is only still so while the song has that setting.
 *
 * @param show - How things are.
 * @returns Lines to show.
 */
export const leftOut = ({ stage }: Show): ReadonlyArray<string> => {
  if (stage.is !== 'playing') return []
  const isStillSo = (line: string): boolean => {
    const quoted = [/^(\S+): /.exec(line)?.[1] ?? '', ...Array.from(line.matchAll(/'([^']+)'/g), ([, word = '']) => word)]
    return !isLasting(line) || quoted.every(word => stage.plan.includes(JSON.stringify(word)))
  }
  return [...stage.unheard, ...stage.said.filter(isStillSo)]
}
