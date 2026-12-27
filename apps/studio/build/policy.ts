import { readFileSync } from 'node:fs'

type Settings = { readonly app: { readonly security: { readonly csp: Readonly<Record<string, string>> } } }

/** The policy that Tauri puts on every page, as a header. */
export const policy = (): string => {
  const { app } = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8')) as Settings
  return Object.entries(app.security.csp).map(([what, from]) => `${what} ${from}`).join('; ')
}
