// What the commands that read songs share.
import { registerHooks } from 'node:module'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Songs can live anywhere, so their @score imports are looked up from here.
registerHooks({
  resolve: (specifier, context, next) =>
    next(specifier, specifier.startsWith('@score/') ? { ...context, parentURL: import.meta.url } : context),
})

export const root = resolve(import.meta.dirname, '..')

export const importSong = async (path, version) => (await import(`${pathToFileURL(path).href}?edit=${version}`)).default
