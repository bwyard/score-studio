import type { OpenedSong } from '@score/studio'

/** A song that comes with the app. */
export type Example = OpenedSong & { readonly about: string }

/**
 * Find what a song says about itself at its top.
 *
 * @param text - The song.
 * @returns The first words after its name, or nothing.
 */
export const aboutIn = (text: string): string => {
  const [first = '', second = ''] = text.split('\n').map(line => /^\/\/(.*)/.exec(line)?.[1]?.trim() ?? '')
  const rest = first.replace(/^[\w-]+\.js\s*[—:-]?\s*/, '')
  return rest === '' ? second : rest.charAt(0).toUpperCase() + rest.slice(1)
}

const texts = import.meta.glob<string>('../../../examples/*.js', { query: '?raw', import: 'default', eager: true })

const NEW_SONG = 'new-song.js'

/** Every song in the examples folder. */
export const EXAMPLES: ReadonlyArray<Example> = Object.entries(texts)
  .map(([path, text]) => ({ name: path.slice(path.lastIndexOf('/') + 1), text: text.replaceAll('\r\n', '\n') }))
  .map(({ name, text }) => ({ name, text, about: aboutIn(text) }))

/** What a new song says. */
export const newSong = (): OpenedSong => {
  const { name, text } = EXAMPLES.find(example => example.name === NEW_SONG) ?? { name: NEW_SONG, text: '' }
  return { name, text }
}
