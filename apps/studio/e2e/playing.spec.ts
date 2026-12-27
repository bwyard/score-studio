import { expect, inWorld, test } from './window.ts'

const plansFrom = (lines: ReadonlyArray<string>, start: number) =>
  lines.slice(start).map(line => JSON.parse(line) as { readonly bar: number; readonly bpm: number })

const LATER_FAILURE = `import { Song, Kick } from '@score/dsl'
const kick = Kick({ pattern: (step, bar) => {
  if (bar === 4) throw new Error('nothing for bar five')
  return step % 4 === 0 ? 1 : 0
} })
export default Song({ bpm: 120, tracks: [kick] })
`

test('plays the song that is there, follows it, and stops', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await expect(studio.tracks.getByRole('listitem')).toHaveCount(4)

  await studio.page.getByRole('button', { name: 'Stop' }).click()

  await expect(studio.status).toHaveText('Stopped')
  await expect(studio.tracks.getByRole('listitem')).toHaveCount(4)
  await expect(studio.tracks.locator('[data-now=true]')).toHaveCount(0)
  expect(await studio.commands()).toContain('stop')
})

test('plays an edit from the next bar, without a gap', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  const before = (await studio.sent()).length

  await studio.add("pad('am').swell(4)\n")
  await studio.run()

  await expect(studio.status).toHaveText('Edit plays from bar 2')
  expect(plansFrom(await studio.sent(), before)[0]?.bar).toBe(1)
  await studio.nextBar()
  await expect(studio.status).toHaveText('Playing')
  await expect(studio.tracks).toContainText('pad')
  expect(await studio.commands()).not.toContain('stop')
  expect((await studio.commands()).filter(command => command === 'play')).toHaveLength(1)
})

test('explains a mistake at its line while the music goes on, until it is put right', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()

  await studio.add("snar('x*2')")
  await studio.run()

  await expect(studio.problem).toContainText('There is no snar.')
  await expect(studio.problem).toContainText('The version before it plays on.')
  await expect(studio.code.locator('.cm-wrong')).toHaveText("snar('x*2')")
  await studio.nextBar()
  await studio.nextBar()
  await studio.shows('Bar', 3)

  await studio.page.keyboard.press('Home')
  await studio.page.keyboard.press('Shift+End')
  await studio.page.keyboard.press('Delete')
  await studio.page.keyboard.insertText("snare('x*2')")
  await studio.run()

  await expect(studio.problem).toBeHidden()
  await expect(studio.code.locator('.cm-wrong')).toHaveCount(0)
})

test('explains a sentence that is not finished', async ({ studio }) => {
  await studio.play()
  await studio.add("hat('x*8'")
  await studio.run()
  await expect(studio.problem).toContainText('This version does not play')
  await expect(studio.code.locator('.cm-wrong')).toHaveCount(1)
})

test('takes somebody to the line of the mistake', async ({ studio }) => {
  await studio.write("bpm(120)\nkik('x*4')\n" + '// more\n'.repeat(80))
  await studio.run()
  await studio.problem.getByRole('button', { name: 'Go to line 2' }).click()
  await expect(studio.code).toBeFocused()
  await studio.page.keyboard.insertText('// ')
  await expect(studio.code).toContainText("// kik('x*4')")
})

test('stops a song that never ends, and the version before it plays on', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.add('while (true) {}\n')
  await studio.run()
  await studio.nextBar()

  await expect(studio.problem).toContainText('Look for a loop that never ends.', { timeout: 10_000 })
  const before = (await studio.sent()).length
  await studio.nextBar()
  await expect.poll(async () => (await studio.sent()).length).toBeGreaterThan(before)
  await expect(studio.status).toHaveText('Playing')
})

test('repeats the last bar when a later one fails, and goes on after it', async ({ studio }) => {
  await studio.write(LATER_FAILURE)
  await studio.play()
  await studio.nextBar()
  await studio.nextBar()
  await studio.nextBar()

  await expect(studio.problem).toContainText('nothing for bar five')
  await expect(studio.problem).toContainText('The last bar repeats')
  await expect(studio.code.locator('.cm-wrong')).toContainText('nothing for bar five')
  await expect(studio.status).toHaveText('Playing')
})

test('says so when the speakers are gone, and plays again', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await inWorld(studio.page, world => { world.say({ type: 'ended', reason: 'The headphones were unplugged.' }) })

  await expect(studio.status).toHaveText('Stopped')
  await expect(studio.problem).toContainText('The headphones were unplugged.')
  await studio.play()
  await expect(studio.problem).toBeHidden()
})

test('plays the last of many quick edits', async ({ studio }) => {
  await studio.write("bpm(100)\nkick('x*4')\n")
  await studio.play()
  await studio.nextBar()
  for (const bpm of Array.from({ length: 20 }, (_, i) => 101 + i)) {
    await studio.write(`bpm(${String(bpm)})\nkick('x*4')\n`)
    await studio.run()
  }
  await expect(studio.status).toHaveText('Edit plays from bar 2')
  await expect.poll(async () => plansFrom(await studio.sent(), 0).at(-1)?.bpm).toBe(120)
  await studio.nextBar()
  await studio.shows('BPM', 120)
})

test('is silent at once with a key, whatever lies over the song', async ({ studio }) => {
  await studio.play()
  await studio.page.keyboard.press('F1')
  await expect(studio.page.getByRole('dialog', { name: 'Keys' })).toBeVisible()
  await studio.page.keyboard.press('Control+Shift+Period')
  await expect(studio.status).toHaveText('Stopped')
  expect(await studio.commands()).toContain('silence')
})

test('stops and is silent with the same keys on every keyboard', async ({ studio }) => {
  await studio.play()
  await studio.page.keyboard.press('F8')
  await expect(studio.status).toHaveText('Stopped')
  expect(await studio.commands()).not.toContain('silence')
  await studio.play()
  await studio.page.keyboard.press('Shift+F8')
  await expect(studio.status).toHaveText('Stopped')
  expect(await studio.commands()).toContain('silence')
})

test('words about a button cover no other button', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.page.getByRole('button', { name: 'Solo snare' }).hover()
  const words = await studio.page.getByText('Solo: Hear only this track').boundingBox()
  const others = await Promise.all((await studio.tracks.getByRole('button').all()).map(button => button.boundingBox()))
  const covered = others.filter(box => box !== null && words !== null
    && box.x < words.x + words.width && words.x < box.x + box.width && box.y < words.y + words.height && words.y < box.y + box.height)
  expect(words).not.toBeNull()
  expect(others.length).toBeGreaterThan(5)
  expect(covered).toEqual([])
})

test('is silent at once with a button that everybody can see', async ({ studio }) => {
  await expect(studio.page.getByRole('button', { name: 'Silence' })).toBeDisabled()
  await studio.play()
  await studio.add('// more')
  await expect(studio.status).toHaveText('Run plays your edit')
  await studio.page.getByRole('button', { name: 'Silence' }).click()
  await expect(studio.status).toHaveText('Stopped')
  expect(await studio.commands()).toContain('silence')
})

test('plays a correction of a song that hangs in a later bar', async ({ studio }) => {
  const song = (extra: string): string => LATER_FAILURE.replace("if (bar === 4) throw new Error('nothing for bar five')", extra)
  await studio.write(song('while (bar >= 4) {}'))
  await studio.play()
  await studio.nextBar()
  await studio.nextBar()
  await studio.nextBar()
  await expect(studio.problem).toContainText('Look for a loop that never ends.', { timeout: 10_000 })
  await studio.nextBar()

  await studio.write(song(''))
  await studio.run()

  await expect(studio.status).toHaveText('Edit plays from bar 5')
  await expect(studio.problem).toBeHidden()
  await studio.nextBar()
  await expect(studio.status).toHaveText('Playing')
})

test('lets the versions go that nobody hears any more', async ({ studio }) => {
  await studio.write("bpm(100)\nkick('x*4')\n")
  await studio.play()
  await studio.nextBar()
  for (const bpm of [101, 102, 103, 104, 105, 106]) {
    await studio.write(`bpm(${String(bpm)})\nkick('x*4')\n`)
    await studio.run()
    await studio.expectWaiting()
    await studio.nextBar()
    await studio.shows('BPM', bpm)
  }
  // The one that plays, and one that is ready for the next edit.
  await expect.poll(() => studio.page.workers().length).toBe(2)
})

test('says that a song cannot use the network', async ({ studio }) => {
  await studio.write("kick('x*4')\nfetch('a')\n")
  await studio.run()
  await expect(studio.problem).toContainText('A song cannot use the network, so there is no fetch.')
})

test('lists what nobody will hear', async ({ studio }) => {
  await studio.play()
  await inWorld(studio.page, world => { world.say({ type: 'said', text: "kick: the engine has no 'wobble' yet" }) })
  await inWorld(studio.page, world => { world.say({ type: 'said', text: 'A bar came too late.' }) })
  await studio.page.getByText('in this song').click()
  await expect(studio.page.getByText('A bar came too late.')).toBeVisible()
})
