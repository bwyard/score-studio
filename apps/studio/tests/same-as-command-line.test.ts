import { afterAll, expect, it } from 'vitest'
import { commands } from 'vitest/browser'
import { performedIn } from '../../../packages/studio/tests/performed.ts'
import { roomMaker } from './rooms-of-the-app.js'

const { newRoom, close } = roomMaker()
afterAll(close)

it('sends the engine what the command line sends, for every example, every command and every name a song can import', async () => {
  const songs = await commands.songCases()
  const byApp = await songs.reduce<Promise<ReadonlyArray<ReadonlyArray<string>>>>(
    async (before, { name, code, folder, steps }) => [...await before, await performedIn(newRoom)({ code, folder }, steps).catch((error: unknown) => { throw new Error(`${name}: ${String(error)}`) })], Promise.resolve([]))
  const byCommandLine = await commands.commandLine(byApp)

  const different = songs.filter((_, i) => (byApp[i]?.length ?? 0) < 6 || JSON.stringify(byApp[i]) !== JSON.stringify(byCommandLine[i])).map(({ name }) => name)
  expect(songs.length).toBeGreaterThan(240)
  expect(different).toEqual([])
}, 180_000)
