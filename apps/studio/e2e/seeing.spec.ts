import type { Locator } from '@playwright/test'
import { expect, inWorld, test } from './window.ts'

const litIn = (texts: ReadonlyArray<string>): string => texts.join(' ')

test('lights up the steps that are heard, also after somebody typed above them', async ({ studio }) => {
  await studio.write("bpm(60)\nkick('x ~ ~ ~')\nsynth('a2 ~ ~ ~')\n")
  await studio.play()
  await studio.page.keyboard.press('Shift+Tab')
  await studio.code.focus()
  await studio.page.keyboard.press('Control+Home')
  await studio.page.keyboard.insertText('// a new line\n')
  await expect(studio.code.locator('.cm-lit')).toHaveCount(0)

  await studio.nextBar()

  await expect.poll(async () => litIn(await studio.code.locator('.cm-lit').allTextContents())).toBe('x a2')
  await expect(studio.code.locator('.cm-lit')).toHaveCount(0)
})

test('lights up the step in the row of its track, and nothing else in it', async ({ studio }) => {
  await studio.write("bpm(60)\nkick('x ~ ~ ~')\n")
  await studio.play()
  await studio.nextBar()
  const lit = studio.tracks.locator('[data-lit]')
  await expect(lit).toHaveAttribute('data-lit', 'kick-1')
  await expect(lit).toHaveAttribute('data-lit', '')
  await expect(studio.tracks.getByRole('listitem')).toHaveAttribute('data-silent', 'false')
})

test('lights up nothing before it is heard', async ({ studio }) => {
  await studio.play()
  await expect(studio.code.locator('.cm-lit')).toHaveCount(0)
})

test.describe('for somebody who wants less motion', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })

  test('lights a whole bar at once, and nothing moves', async ({ studio }) => {
    await studio.write("bpm(60)\nkick('x ~ x ~')\n")
    await studio.play()
    await studio.nextBar()
    await expect(studio.code.locator('.cm-lit')).toHaveCount(2)
    expect(await studio.page.evaluate(() => document.getAnimations().length)).toBe(0)
    await expect(studio.tracks.locator('[data-lit]')).toHaveAttribute('data-lit', '')
  })
})

test('mutes a track by writing it in the song, and takes it out again', async ({ studio }) => {
  const { page } = studio
  await studio.write("bpm(120)\nkick('x*4')\nhat('x*8')\n")
  await studio.play()
  await studio.nextBar()
  const mute = page.getByRole('button', { name: 'Mute hat' })

  await mute.click()

  await expect(studio.code).toContainText("mute('hat')")
  await expect(mute).toHaveAttribute('aria-pressed', 'true')
  await studio.expectWaiting()
  await studio.nextBar()
  await expect(studio.tracks.getByRole('listitem').filter({ hasText: 'hat' })).toContainText('silent')

  await mute.click()
  await expect(studio.code).not.toContainText('mute')
  await expect(mute).toHaveAttribute('aria-pressed', 'false')
})

test('solos a track without playing an edit that is not finished', async ({ studio }) => {
  const { page } = studio
  await studio.write("bpm(120)\nkick('x*4')\nhat('x*8')\n")
  await studio.play()
  await studio.nextBar()
  await studio.add("snare('x")

  await page.getByRole('button', { name: 'Solo kick' }).click()

  await expect(studio.status).toHaveText('Edit plays from bar 2')
  await expect(studio.problem).toBeHidden()
  await expect(studio.code).toContainText("solo('kick')")
  await expect(studio.code).toContainText("snare('x")
  expect((await inWorld(page, ({ calls }) => calls.filter(({ command }) => command === 'send').length))).toBeGreaterThan(0)
})

test('has no mute for a song with imports, which has no word for it', async ({ studio }) => {
  await studio.pick('Examples…')
  await studio.page.getByText('01-minimal-techno', { exact: true }).click()
  await studio.play()
  await studio.nextBar()
  await expect(studio.tracks).toBeVisible()
  await expect(studio.tracks.getByRole('button', { name: /^(Mute|Solo) / })).toHaveCount(0)
})

test('a click on a step puts the cursor on its note, also after somebody typed', async ({ studio }) => {
  const { page } = studio
  await studio.write("bpm(60)\nbass('a2 ~ c3 ~')\nhat('x' + ' ~')\n")
  await studio.play()
  await studio.nextBar()
  await studio.code.focus()
  await page.keyboard.press('Control+Home')
  await page.keyboard.insertText('// new\n')
  const lane = page.getByRole('listbox', { name: 'Notes of bass' })
  const { width } = (await lane.boundingBox())!
  await lane.click({ position: { x: width / 2 + 4, y: 8 } })
  await expect(studio.code).toBeFocused()
  await page.keyboard.insertText('?')
  await expect(studio.code).toContainText("bass('a2 ~ ?c3 ~')")

  // A function made this one, so there is only its track.
  await page.getByRole('listbox', { name: 'Notes of hat' }).focus()
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('?')
  await expect(studio.code).toContainText("?hat('x' + ' ~')")
})

test('the guide leaves room for the steps', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  await studio.nextBar()
  await page.getByRole('button', { name: 'Guide', exact: true }).click()
  await expect(page.getByRole('searchbox')).toBeInViewport()
  for (const row of await studio.tracks.getByRole('listitem').all()) await expect(row).toBeInViewport({ ratio: 1 })
})

test('a sound has one colour, in the code and in its row', async ({ studio }) => {
  await studio.write("bpm(60)\nkick('x ~ ~ ~')\nlow = bass('a2 ~ ~ ~')\n")
  await studio.play()
  await studio.nextBar()
  const coloursOf = (parts: Locator): Promise<string[]> => parts.evaluateAll(all => all.map(part => getComputedStyle(part).backgroundColor))
  await expect(studio.code.locator('.cm-lit')).toHaveCount(2)
  const lit = await coloursOf(studio.code.locator('.cm-lit'))
  expect(lit).toEqual(await coloursOf(studio.tracks.locator('[data-sound]')))
  expect(new Set(lit).size).toBe(2)
})
