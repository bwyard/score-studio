import type { BarPlan } from '@score/bar-plan'

/** Where a full path starts: a drive or a shared folder on Windows, or the root of everything. */
const WINDOWS_ROOT = /^(?:[\\/]{2}[^\\/]+[\\/]+[^\\/]+|[a-z]:)/i

type Style = { readonly separator: string; readonly between: RegExp; readonly rootOf: (path: string) => string }

const WINDOWS: Style = { separator: '\\', between: /[\\/]+/, rootOf: path => WINDOWS_ROOT.exec(path)?.[0] ?? '' }
const POSIX: Style = { separator: '/', between: /\/+/, rootOf: () => '' }

const tidy = ({ separator, between }: Style, root: string, path: string): string => {
  const names = path.split(between).reduce<ReadonlyArray<string>>((sofar, name) => {
    if (name === '' || name === '.') return sofar
    return name === '..' ? sofar.slice(0, -1) : [...sofar, name]
  }, [])
  return root + separator + names.join(separator)
}

/**
 * Find a file from a folder, as the operating system of that folder would. It works without one, in a window.
 *
 * @param folder - A full path.
 * @param path - A full path, or one that starts from the folder.
 * @returns The full path of the file.
 *
 * @example
 * ```ts
 * pathFrom('/songs/set', '../clap.wav') // → '/songs/clap.wav'
 * ```
 */
export const pathFrom = (folder: string, path: string): string => {
  const style = WINDOWS.rootOf(folder) === '' ? POSIX : WINDOWS
  const [root, own] = [style.rootOf(folder), style.rootOf(path)]
  if (own !== '') return tidy(style, own.replaceAll('/', style.separator), path.slice(own.length))
  const isFull = style.between.exec(path)?.index === 0
  return tidy(style, root.replaceAll('/', style.separator), isFull ? path : `${folder.slice(root.length)}/${path}`)
}

/**
 * Songs name sound files from where the song is, but the engine runs somewhere else.
 *
 * @param folder - The song's folder.
 * @returns A function that gives a bar with the full path of every sound file in it.
 */
export const withFilesFrom = (folder: string) => (plan: BarPlan): BarPlan => {
  const found = <T extends { readonly params?: Readonly<Record<string, unknown>> }>(one: T): T =>
    typeof one.params?.['path'] === 'string' ? { ...one, params: { ...one.params, path: pathFrom(folder, one.params['path']) } } : one
  return {
    ...plan,
    tracks: plan.tracks.map(track => track.instrument === 'sample' ? { ...found(track), notes: track.notes.map(found) } : track),
  }
}
