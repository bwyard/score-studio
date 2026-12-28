import type { Locator } from '@playwright/test'
import { expect, inWorld, test } from './window.ts'
import type { Studio } from './window.ts'

const SONG = "kick('x*4').vol(.8)\nhat('x ~ x ~')\nline = synth('a2*8').cut(800)\n"

const textIn = async ({ code }: Studio): Promise<string> => (await code.locator('.cm-line').allInnerTexts()).map(line => line.replace(/\n$/, '')).join('\n')

/** Click on a sixteenth of a track. */
const click = async (lane: Locator, step: number): Promise<void> => {
  const { width, height } = (await lane.boundingBox())!
  await lane.click({ position: { x: (step + 0.5) / 16 * width, y: height / 2 } })
}

const steps = ({ page }: Studio, name: string): Locator => page.getByRole('listbox', { name: `Steps of ${name}` })
const slider = ({ page }: Studio, name: string): Locator => page.getByRole('slider', { name, exact: true })

test.beforeEach(async ({ studio }) => {
  await studio.write(SONG)
  await expect(steps(studio, 'hat')).toBeVisible()
})

test('a song shows its tracks and its knobs before it plays, and says nothing to the engine', async ({ studio }) => {
  await expect(studio.tracks.getByRole('listitem')).toHaveCount(3)
  await expect(slider(studio, 'Volume of kick')).toHaveAttribute('aria-valuetext', '0.8')
  await expect(slider(studio, 'Volume of hat')).toHaveAttribute('aria-valuetext', '0.25, as usual')
  await expect(slider(studio, 'decay of kick')).toBeVisible()
  await expect(studio.status).toHaveText('Stopped')
  expect(await studio.sent()).toEqual([])
  await studio.expectAccessible()
})

test('a click puts a hit in the code, and another takes it out', async ({ studio }) => {
  await click(steps(studio, 'hat'), 4)
  await expect.poll(() => textIn(studio)).toContain("hat('x x x ~')")
  await click(steps(studio, 'hat'), 0)
  await expect.poll(() => textIn(studio)).toContain("hat('~ x x ~')")
  await click(steps(studio, 'kick'), 2)
  await expect.poll(() => textIn(studio)).toContain("kick('x ~ x ~ x ~ ~ ~ x ~ ~ ~ x ~ ~ ~').vol(.8)")
})

test('clicks are heard from the next bar, and shown at once', async ({ studio }) => {
  await studio.play()
  await click(steps(studio, 'hat'), 4)
  await click(steps(studio, 'hat'), 12)
  await expect.poll(() => textIn(studio)).toContain("hat('x x x x')")
  await studio.expectWaiting()
  const lines = await studio.sent()
  const hat = (JSON.parse(lines.at(-1)!) as { tracks: { id: string; notes: { beat: number }[] }[] }).tracks.find(({ id }) => id === 'hat-1')!
  expect(hat.notes.map(({ beat }) => beat)).toEqual([0, 1, 2, 3])
})

test('steps can be switched with the keyboard', async ({ studio }) => {
  await steps(studio, 'hat').focus()
  await studio.page.keyboard.press('ArrowRight')
  await expect(steps(studio, 'hat').getByRole('option')).toHaveText('Beat 1.25, off')
  await studio.page.keyboard.press('Space')
  await expect(steps(studio, 'hat').getByRole('option')).toHaveText('Beat 1.25, on')
  await expect.poll(() => textIn(studio)).toContain("hat('x x ~ ~ ~ ~ ~ ~ x ~ ~ ~ ~ ~ ~ ~')")
})

test('a knob writes its number, and all of a drag is one step to undo', async ({ studio }) => {
  const { page } = studio
  await page.getByRole('button', { name: /^line/ }).click()
  const knob = slider(studio, 'cut of line')
  await expect(knob).toHaveAttribute('aria-valuetext', '800 Hz')
  const { x, y, width } = (await knob.boundingBox())!
  await page.mouse.move(x + width / 2, y + 20)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y, { steps: 4 })
  await page.waitForTimeout(700)
  await page.mouse.move(x + width / 2, y - 20, { steps: 4 })
  await page.mouse.up()
  await expect.poll(() => textIn(studio)).toMatch(/\.cut\(\d{4}\)/)

  await studio.code.focus()
  await page.keyboard.press('Control+z')
  await expect.poll(() => textIn(studio)).toContain('.cut(800)')
})

test('a drag writes numbers as the song did before it', async ({ studio }) => {
  await pull(studio, slider(studio, 'Volume of kick'))
  await studio.page.mouse.up()
  await expect.poll(() => textIn(studio)).toMatch(/^kick\('x\*4'\)\.vol\(\.\d+\)/)
})

test('Escape puts a knob back, in the code and in what plays', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  const fader = slider(studio, 'Volume of kick')
  const { x, y, width, height } = (await fader.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + 4, y + height / 2, { steps: 5 })
  await expect.poll(async () => (await studio.sent()).length).toBeGreaterThan(2)
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => textIn(studio)).toContain("kick('x*4').vol(.8)")
  await expect.poll(async () => (await studio.sent()).at(-1)).toContain('"gain":0.8')
})

/** Take a fader in its middle and pull it to the left, without letting go. */
const pull = async ({ page }: Studio, fader: Locator): Promise<void> => {
  const { x, y, width, height } = (await fader.boundingBox())!
  await page.mouse.move(x + width / 2, y + height / 2)
  await page.mouse.down()
  await page.mouse.move(x + 4, y + height / 2, { steps: 5 })
}

test('Escape after a run while a knob is held keeps what was run', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  await studio.add("clap('~ x ~ x')\n")
  await pull(studio, slider(studio, 'Volume of kick'))
  await page.keyboard.press('Control+Enter')
  await studio.expectWaiting()
  await expect.poll(async () => (await studio.sent()).at(-1)).toContain('clap')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => textIn(studio)).toContain("kick('x*4').vol(.8)")
  await expect.poll(async () => (await studio.sent()).at(-1)).toContain('"gain":0.8')
  expect((await studio.sent()).at(-1)).toContain('clap')
})

test('a knob that goes away while it is held is let go, so later typing is safe', async ({ studio }) => {
  const { page } = studio
  const knob = slider(studio, 'decay of kick')
  const { x, y, width } = (await knob.boundingBox())!
  await page.mouse.move(x + width / 2, y + 20)
  await page.mouse.down()
  await page.mouse.move(x + width / 2, y, { steps: 4 })
  await page.keyboard.press('Shift+F2')
  await expect(knob).toBeHidden()
  await page.mouse.up()
  await studio.add('// typed later')

  await pull(studio, slider(studio, 'Volume of kick'))
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect.poll(() => textIn(studio)).toContain("kick('x*4').vol(.8)")
  await expect.poll(() => textIn(studio)).toContain('// typed later')
})

test('a knob goes on working while the music goes on for many bars', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  const fader = slider(studio, 'Volume of hat')
  await fader.focus()
  for (const _ of Array.from({ length: 45 })) await page.keyboard.press('ArrowRight')
  await studio.nextBar()
  await expect(fader).toHaveAttribute('aria-valuetext', /^1\.\d+$/)
  await expect(studio.problem).toBeHidden()
})

test('a knob is heard also when a step in front of it is clicked right after it', async ({ studio }) => {
  await studio.play()
  await slider(studio, 'Volume of line').focus()
  await studio.page.keyboard.press('Home')
  await click(steps(studio, 'kick'), 2)
  await expect.poll(() => textIn(studio)).toContain('.vol(0)')
  await studio.expectWaiting()
  await expect.poll(async () => {
    const { tracks } = JSON.parse((await studio.sent()).at(-1)!) as { tracks: { id: string; gain?: number; notes: unknown[] }[] }
    return tracks.map(({ id, gain, notes }) => [id, gain, notes.length])
  }).toEqual([['kick-1', 0.8, 5], ['hat-1', undefined, 2], [expect.stringContaining('line'), 0, 8]])
})

test('what somebody typed and did not run stays as it is when a knob is turned', async ({ studio }) => {
  await studio.play()
  await studio.add("snare('~ x")
  await slider(studio, 'Volume of kick').focus()
  await studio.page.keyboard.press('Home')
  await expect.poll(() => textIn(studio)).toContain("kick('x*4').vol(0)")
  await expect.poll(() => textIn(studio)).toContain("snare('~ x")
  await expect(studio.problem).toBeHidden()
  await studio.expectWaiting()
})

test('a knob that is turned is heard, so the window never asks to run it', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  await studio.nextBar()
  await studio.status.evaluate(status => {
    const said: string[] = []
    Object.assign(window, { said })
    new MutationObserver(() => { said.push(status.textContent ?? '') }).observe(status, { childList: true, characterData: true, subtree: true })
  })
  await pull(studio, slider(studio, 'Volume of kick'))
  await page.mouse.up()
  await studio.expectWaiting()
  await studio.nextBar()
  await expect(studio.status).toHaveText('Playing')
  // The window looks at the text again a moment after a change.
  await page.waitForTimeout(700)
  await expect(studio.status).toHaveText('Playing')
  expect(await page.evaluate(() => (window as unknown as { said: string[] }).said)).not.toContainEqual(expect.stringContaining('Run plays your edit'))
})

test('what somebody typed still asks to be run after a knob was turned', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.add("clap('~ x ~ x')\n")
  await slider(studio, 'Volume of kick').focus()
  await studio.page.keyboard.press('Home')
  await studio.expectWaiting()
  await studio.nextBar()
  await studio.page.waitForTimeout(700)
  await expect(studio.status).toHaveText('Run plays your edit')
})

test('a knob never writes over what the code works out', async ({ studio }) => {
  await studio.write("line = synth('a2*8').cut(lfo(1))\n")
  await studio.page.getByRole('button', { name: 'cut of line, set in the code. Go there.' }).click()
  await expect(studio.code).toBeFocused()
  await expect.poll(() => textIn(studio)).toContain('.cut(lfo(1))')
})

test('a track whose code was taken out or replaced says so while it is still heard', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.write("hat('x ~ x ~')\n")
  await expect(studio.page.getByText('The code of this track was taken out or replaced. Run the song to go on from the new code.')).toBeVisible()
  await studio.run()
  await studio.expectWaiting()
  await studio.nextBar()
  await expect(slider(studio, 'decay of hat')).toBeVisible()
})

test('a track is added with one click, and its steps with the next', async ({ studio }) => {
  const { page } = studio
  await page.getByRole('button', { name: 'Add a track' }).click()
  await page.getByRole('menuitem', { name: /^clap\b/ }).click()
  await expect.poll(() => textIn(studio)).toContain("\nclap('~ ~ ~ ~')")
  await click(steps(studio, 'clap'), 4)
  await expect.poll(() => textIn(studio)).toContain("\nclap('~ x ~ ~')")
  await studio.expectAccessible()
})

test('a track is muted before the song plays', async ({ studio }) => {
  await studio.page.getByRole('button', { name: 'Mute kick' }).click()
  await expect.poll(() => textIn(studio)).toContain("mute('kick')")
  await expect(studio.page.getByRole('button', { name: 'Mute kick' })).toHaveAttribute('aria-pressed', 'true')
  expect(await inWorld(studio.page, ({ calls }) => calls.filter(({ command }) => command === 'play').length)).toBe(0)
})
