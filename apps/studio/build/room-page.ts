import { fileURLToPath } from 'node:url'
import { build } from 'vite'
import type { Plugin } from 'vite'
import { songPackages } from './packages.ts'

const entry = fileURLToPath(new URL('../src/room/frame.ts', import.meta.url))

/** One plain script, because a page without an address cannot load modules. The worker is inside it. */
const roomScript = async (): Promise<string> => {
  const result = await build({
    configFile: false,
    logLevel: 'warn',
    publicDir: false,
    resolve: { alias: songPackages },
    build: { write: false, lib: { entry, formats: ['iife'], name: 'room' } },
  })
  const outputs = [result].flat().flatMap(made => 'output' in made ? made.output : [])
  const script = outputs.find(made => made.type === 'chunk')
  if (script === undefined) throw new Error('The room has no script.')
  return script.code
}

/** Makes `room.js`, for the page that songs run in. */
export const roomPage = (): Plugin => ({
  name: 'score-room',
  configureServer: server => {
    server.middlewares.use('/room.js', (_, response, next) => {
      roomScript().then(code => { response.setHeader('content-type', 'text/javascript').end(code) }, next)
    })
  },
  async generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'room.js', source: await roomScript() })
  },
})
