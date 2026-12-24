import type { TrackPlan } from '@score/bar-plan'
import { Bus } from '@score/dsl'
import type { ChainablePart, PartDescriptor } from '@score/dsl'
import { EXACTLY, followed } from './names.js'
import type { SourceTrack } from './tracks.js'

/** Whether a part is a bus, which plays nothing of its own. So is a part with layers, once they are apart. */
export const isBusPart = ({ instrumentType }: PartDescriptor): boolean => instrumentType === 'bus'

const busesIn = (tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> => tracks.filter(({ called }) => called === 'bus')

/** Buses that need no line of their own. A song that writes one with the same name gets its own. */
const READY: Readonly<Record<string, () => ChainablePart>> = {
  room: () => Bus().name('room').room(1),
  hall: () => Bus().name('hall').hall(1),
  echo: () => Bus().name('echo').echo(),
}

const targetsOf = ({ _out: out, _sends: sends = [] }: PartDescriptor): ReadonlyArray<string | PartDescriptor> =>
  [...(out === undefined ? [] : [out]), ...sends.map(({ bus }) => bus)]

/** The ready-made buses that a song plays into without writing them. */
export const readyBuses = (tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<PartDescriptor> => {
  const written = new Set(busesIn(tracks).map(({ part }) => part._name))
  // Also those that only other bars use, so that their echoes go on.
  const wanted = new Set(tracks.flatMap(track => [track.part, ...track.variants()]).flatMap(targetsOf))
  return Object.entries(READY).filter(([name]) => wanted.has(name) && !written.has(name)).map(([, make]) => make())
}

const without = ({ id }: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> =>
  tracks.filter(other => other.id !== id)

const holds = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>) => (bus: SourceTrack): boolean =>
  (bus.part._members ?? []).some(member => followed(member, without(bus, tracks)).includes(track.id))

/** Where a track goes instead of the output: where `.to()` says, else the first bus that takes it in. */
const outOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): string | undefined => {
  if (track.into !== undefined) return track.into
  const buses = busesIn(tracks)
  return track.part._out === undefined ? buses.find(holds(track, tracks))?.id : followed(track.part._out, buses, EXACTLY)[0]
}

/** The buses a track plays into and sends to. */
export const routesOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): Pick<TrackPlan, 'out' | 'sends'> => {
  const out = outOf(track, tracks)
  const buses = busesIn(tracks)
  const sends = (track.part._sends ?? []).flatMap(({ bus, amount }) => followed(bus, buses, EXACTLY).slice(0, 1).map(to => ({ to, amount })))
  return { ...(out === undefined ? {} : { out }), ...(sends.length === 0 ? {} : { sends }) }
}

/** The buses that a track goes through completely, one after another. */
export const groupsOf = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> => {
  const visit = (found: ReadonlyArray<SourceTrack>, from: SourceTrack): ReadonlyArray<SourceTrack> => {
    const out = outOf(from, tracks)
    const bus = tracks.find(({ id }) => id === out)
    return bus === undefined || found.includes(bus) ? found : visit([...found, bus], bus)
  }
  return visit([], track)
}

/** A track and, for a layer, everything it is in, from the inside out. */
export const withOuter = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> => {
  const around = track.into === undefined ? undefined : tracks.find(({ id }) => id === track.into)
  return around === undefined ? [track] : [track, ...withOuter(around, tracks)]
}

/** Every bus the sound of a track gets to, also through another bus. */
export const busesAfter = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<SourceTrack> => {
  const visit = (found: ReadonlyArray<SourceTrack>, from: SourceTrack): ReadonlyArray<SourceTrack> => {
    const { out, sends = [] } = routesOf(from, tracks)
    const next = tracks.filter(({ id }) => id === out || sends.some(({ to }) => to === id))
    return next.reduce((sofar, bus) => sofar.includes(bus) ? sofar : visit([...sofar, bus], bus), found)
  }
  return visit([], track)
}

/** Tracks that a bus names, but that go somewhere else. */
const takenElsewhere = (bus: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> =>
  tracks.filter(track => bus.called === 'bus' && track !== bus && holds(track, tracks)(bus)).flatMap(track => {
    const out = outOf(track, tracks)
    return out === undefined || out === bus.id ? [] : [`${track.moment.track} already goes to ${out}, so it does not come here`]
  })

/** What the routes of a track name that is not there, and what a bus names but does not get. */
export const missingRoutes = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): ReadonlyArray<string> => {
  const { part } = track
  const buses = busesIn(tracks)
  const missing = (names: ReadonlyArray<string | PartDescriptor>, among: ReadonlyArray<SourceTrack>, ways?: typeof EXACTLY) =>
    names.filter(name => followed(name, among, ways).length === 0).map(name => typeof name === 'string' ? name : name._name ?? name.instrumentType)
  return [
    ...missing(targetsOf(part), buses, EXACTLY).map(name => `there is no bus called '${name}'`),
    ...missing(part._members ?? [], without(track, tracks)).map(name => `there is no '${name}' track to take in`),
    ...(track.into === undefined || part._out === undefined ? [] : ['.to() does nothing on a layer, which goes where the whole goes']),
    ...takenElsewhere(track, tracks),
  ]
}

/** Buses after everything that plays into them, as the engine needs them. */
export const inOrder = (tracks: ReadonlyArray<TrackPlan>): ReadonlyArray<TrackPlan> => {
  const buses = tracks.filter(({ instrument }) => instrument === 'bus')
  const next = ({ out, sends = [] }: TrackPlan): ReadonlyArray<TrackPlan> =>
    buses.filter(({ id }) => id === out || sends.some(({ to }) => to === id))
  // Each bus goes in front of the ones already placed, after everything it plays into has been.
  const place = (placed: ReadonlyArray<TrackPlan>, bus: TrackPlan, path: ReadonlyArray<string> = []): ReadonlyArray<TrackPlan> => {
    if (path.includes(bus.id) || placed.includes(bus)) return placed
    return [bus, ...next(bus).reduce((sofar, one) => place(sofar, one, [...path, bus.id]), placed)]
  }
  return [...tracks.filter(({ instrument }) => instrument !== 'bus'), ...buses.reduceRight((placed, bus) => place(placed, bus), [] as ReadonlyArray<TrackPlan>)]
}

/** True for a bus that nothing ever goes through completely, so what comes in is heard on its own as well. */
export const onlyGetsSends = (track: SourceTrack, tracks: ReadonlyArray<SourceTrack>): boolean =>
  isBusPart(track.part) && !tracks.some(other =>
    [other.part, ...other.variants()].some(part => outOf({ ...other, part }, tracks) === track.id))
