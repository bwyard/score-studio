import type { Locator } from '@playwright/test'
import { expect, test } from './window.ts'
import type { Studio } from './window.ts'

const list = ({ page }: Studio): Locator => page.locator('.cm-tooltip').getByRole('listbox')
const guide = ({ page }: Studio): Locator => page.getByRole('complementary', { name: 'Guide' })
const guideButton = ({ page }: Studio): Locator => page.getByRole('button', { name: 'Guide', exact: true }).or(page.getByRole('tab', { name: 'Guide' }))
const lastLine = ({ code }: Studio): Locator => code.locator('.cm-line').last()

test('Enter is a new line until somebody goes to a word of the list', async ({ studio }) => {
  const { page } = studio
  await studio.write('')
  await page.keyboard.type('kic')
  await expect(list(studio)).toBeVisible()
  await expect(list(studio).getByRole('option', { selected: true })).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(studio.code.locator('.cm-line')).toHaveText(['kic', ''])

  await page.keyboard.type('kic')
  await expect(list(studio)).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(list(studio).getByRole('option', { selected: true })).toContainText('kick')
  await page.keyboard.press('Enter')
  await expect(lastLine(studio)).toHaveText(/^kick\(.*\)$/)
  await expect(list(studio)).toBeHidden()
})

test('a screen reader follows the list from the code', async ({ studio }) => {
  const { page } = studio
  await studio.write('')
  await page.keyboard.type('kic')
  await expect(studio.code).toHaveAttribute('aria-controls', (await list(studio).getAttribute('id'))!)
  await expect(page.locator('.cm-announced')).toHaveText(/^\d+ suggestions?$/)
  await page.keyboard.press('ArrowDown')
  const id = await list(studio).getByRole('option', { selected: true }).getAttribute('id')
  await expect(studio.code).toHaveAttribute('aria-activedescendant', id!)
})

test('the arrow keys reach the end of a list that scrolls', async ({ studio }) => {
  const { page } = studio
  await page.setViewportSize({ width: 720, height: 390 })
  await studio.write("bass('a2').")
  await page.keyboard.press('Control+Space')
  const last = list(studio).getByRole('option').last()
  await expect(last).toBeVisible()
  await expect(last).not.toBeInViewport()
  await page.keyboard.press('ArrowUp')
  await expect(last).toHaveAttribute('aria-selected', 'true')
  await expect(last).toBeInViewport()
})

test('Escape closes the list and keeps what was typed', async ({ studio }) => {
  await studio.write('')
  await studio.page.keyboard.type('sna')
  await expect(list(studio)).toBeVisible()
  await studio.page.keyboard.press('Escape')
  await expect(list(studio)).toBeHidden()
  await expect(lastLine(studio)).toHaveText('sna')
})

test('a word is imported in a song with imports', async ({ studio }) => {
  const { page } = studio
  await studio.write("import { Song } from '@score/dsl'\nexport default Song({ tracks: [] })\nconst part = ")
  await page.keyboard.type('Snar')
  await expect(list(studio)).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await expect(studio.code.locator('.cm-line').first()).toHaveText("import { Song, Snare } from '@score/dsl'")
  await expect(lastLine(studio)).toHaveText(/^const part = Snare\(/)
})

test('the list never covers Run and Stop', async ({ studio }) => {
  const song = (await studio.code.locator('.cm-line').allTextContents()).join('\n')
  await studio.play()
  await studio.nextBar()
  for (const [width, height] of [[390, 844], [720, 390], [1440, 900]] as const) {
    await studio.page.setViewportSize({ width, height })
    await studio.write(song)
    await studio.page.keyboard.type("bass('a2').c")
    await expect(list(studio)).toBeVisible()
    await studio.page.keyboard.press('ArrowDown')
    const run = await studio.page.getByRole('button', { name: 'Run' }).boundingBox()
    // The editor keeps the list far away until it has scrolled to the cursor.
    await expect.poll(async () => (await list(studio).boundingBox())!.y).toBeGreaterThanOrEqual(run!.y + run!.height)
    await studio.page.keyboard.press('Escape')
  }
})

test('pointing at a word tells what it does, and the guide has the rest', async ({ studio }) => {
  await studio.code.getByText('synth').first().hover()
  const more = studio.page.getByRole('button', { name: 'Read more' })
  await expect(studio.page.getByText('A plain synth with a saw wave.')).toBeVisible()
  await more.click()
  await expect(guide(studio).getByRole('heading', { name: 'synth' })).toBeFocused()
})

test('F2 tells and says what the word by the cursor does', async ({ studio }) => {
  const { page } = studio
  await studio.write("kick('x*4').degrade(.3)")
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('F2')
  await expect(page.getByRole('button', { name: 'Read more' })).toBeVisible()
  await expect(page.locator('.cm-announced')).toContainText('.degrade')
  await expect(studio.code).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('button', { name: 'Read more' })).toBeHidden()
})

test('the guide is closed at first, and a key and a button open it', async ({ studio }) => {
  const { page } = studio
  await expect(guide(studio)).toBeHidden()
  await page.keyboard.press('Shift+F2')
  await expect(guide(studio)).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(guide(studio)).toBeHidden()
  await expect(studio.code).toBeFocused()
  await guideButton(studio).click()
  await expect(guide(studio)).toBeVisible()
  await expect(guideButton(studio)).toHaveAttribute('aria-expanded', 'true')
  await page.getByRole('button', { name: 'Close the guide' }).click()
  await expect(studio.code).toBeFocused()
})

test('a word that somebody searched goes in where the cursor is', async ({ studio }) => {
  const { page } = studio
  await studio.write("kick('x*4')")
  await guideButton(studio).click()
  await page.getByRole('searchbox').fill('louder')
  await expect(guide(studio).getByRole('status')).toHaveText(/^\d+ found$/)
  await guide(studio).getByRole('button', { name: /^\.vol / }).click()
  await expect(guide(studio)).toContainText('Set how loud it is.')
  await guide(studio).getByRole('button', { name: 'Insert .vol' }).click()
  await expect(lastLine(studio)).toHaveText(/^kick\('x\*4'\)\.vol\(/)
  await expect(studio.code).toBeFocused()
})

test('a dot that is there already is not written again', async ({ studio }) => {
  await studio.write("kick('x*4').")
  await guideButton(studio).click()
  await studio.page.getByRole('searchbox').fill('louder')
  await guide(studio).getByRole('button', { name: /^\.vol / }).click()
  await guide(studio).getByRole('button', { name: 'Insert .vol' }).click()
  await expect(lastLine(studio)).toHaveText(/^kick\('x\*4'\)\.vol\(/)
})

test('a command needs a sound, and one undo takes it back', async ({ studio }) => {
  const { page } = studio
  await guideButton(studio).click()
  await page.getByRole('searchbox').fill('filter')
  await guide(studio).getByRole('button', { name: /^\.cut / }).click()
  const insert = guide(studio).getByRole('button', { name: 'Insert .cut' })
  const before = await studio.code.locator('.cm-line').allTextContents()
  await insert.click()
  await expect(guide(studio).getByRole('alert')).toHaveText('Put the cursor on a sound first.')
  await expect(studio.code.locator('.cm-line').first()).toHaveText('// A song to start from')

  await studio.code.getByText('kick').first().click()
  await insert.click()
  await expect(guide(studio).getByRole('alert')).toBeHidden()
  await expect(studio.code).toContainText("kick('x*4').cut().vol(.85)")
  await page.keyboard.press('ControlOrMeta+z')
  await expect(studio.code.locator('.cm-line')).toHaveText(before)
})

test('playing an edit closes the list', async ({ studio }) => {
  await studio.play()
  await studio.nextBar()
  await studio.add("bass('a2')")
  await studio.page.keyboard.type('.c')
  await expect(list(studio)).toBeVisible()
  await studio.page.keyboard.press('Control+Enter')
  await expect(list(studio)).toBeHidden()
})

test('Tab leaves the code while nothing in the list is picked', async ({ studio }) => {
  const { page } = studio
  await studio.write('')
  await page.keyboard.type('kic')
  await expect(list(studio)).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(studio.code).not.toBeFocused()
  await expect(lastLine(studio)).toHaveText('kic')
  await expect(list(studio)).toBeHidden()
  await studio.code.focus()
  await page.keyboard.press('Control+Space')
  await expect(list(studio)).toBeVisible()
  await page.keyboard.press('ArrowDown')
  await expect(list(studio).getByRole('option', { selected: true })).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(studio.code).toBeFocused()
  await expect(lastLine(studio)).toHaveText(/^kick\(/)
})

test('the arrow keys go to a word of the list right after a letter', async ({ studio }) => {
  const { page } = studio
  await studio.write("bass('a2')")
  await page.keyboard.type('.')
  await expect(list(studio)).toBeVisible()
  await page.keyboard.type('c')
  await page.keyboard.press('ArrowDown')
  await expect(list(studio).getByRole('option', { selected: true })).toHaveText(/^c/)
})

test('F2 behind a command tells about that command', async ({ studio }) => {
  await studio.write("kick('x*4').vol(.5)")
  await studio.page.keyboard.press('F2')
  await expect(studio.page.locator('.cm-announced')).toContainText('.vol')
})

test('details never cover the list, however small the window is', async ({ studio }) => {
  const { page } = studio
  // The tracks leave less room for the code.
  await studio.play()
  await studio.nextBar()
  await studio.add("bass('a2')")
  for (const [width, height] of [[360, 380], [360, 420], [360, 640], [390, 844], [720, 390], [1440, 900]] as const) {
    await page.setViewportSize({ width, height })
    await studio.code.focus()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('.c')
    await expect(list(studio)).toBeVisible()
    await page.keyboard.press('ArrowDown')
    await expect(list(studio).getByRole('option', { selected: true })).toBeVisible()
    // It gets its place a moment after it is there.
    await expect(page.locator('.cm-completionInfo')).toHaveAttribute('style', /./)
    const [words, details] = [await list(studio).boundingBox(), await page.locator('.cm-completionInfo').boundingBox()]
    const isApart = details === null || details.y + details.height <= words!.y + 2 || details.y >= words!.y + words!.height - 2
      || details.x >= words!.x + words!.width - 2 || details.x + details.width <= words!.x + 2
    expect(isApart, String(width) + ' by ' + String(height)).toBe(true)
    expect(details?.height ?? 60).toBeGreaterThanOrEqual(60)
    await page.keyboard.press('Escape')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('Backspace')
  }
})

test('the guide shows more than one word at 200%, also while it plays', async ({ studio }) => {
  const { page } = studio
  await page.setViewportSize({ width: 720, height: 390 })
  await studio.play()
  await studio.nextBar()
  await guideButton(studio).click()
  await page.getByRole('searchbox').fill('louder')
  await expect(guide(studio).getByRole('listitem').nth(2)).toBeInViewport({ ratio: 1 })
})

test('an example goes on a line of its own, and plays', async ({ studio }) => {
  const { page } = studio
  await studio.write("kick('x*4')")
  await guideButton(studio).click()
  await page.getByRole('searchbox').fill('cut')
  await guide(studio).getByRole('button', { name: /^\.cut / }).click()
  await guide(studio).getByRole('button', { name: /^Insert bass/ }).first().click()
  await expect(studio.code.locator('.cm-line')).toHaveText(["kick('x*4')", /^bass\(/])
  await studio.play()
  await studio.nextBar()
  await expect(studio.tracks).toContainText('bass')
})
