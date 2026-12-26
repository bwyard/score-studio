import { expect, test } from './window.ts'
import type { Studio } from './window.ts'

const divider = ({ page }: Studio) => page.getByRole('separator', { name: 'Width of the code' })
const tempo = ({ page }: Studio) => page.getByLabel('BPM')
const widthOf = async ({ code }: Studio): Promise<number> => (await code.boundingBox())!.width

test('the divider moves with the keyboard and the mouse, and stays where it was put', async ({ studio }) => {
  const { page } = studio
  const before = await widthOf(studio)
  await divider(studio).focus()
  await page.keyboard.press('ArrowLeft')
  await expect(divider(studio)).toHaveAttribute('aria-valuenow', '56')
  expect(await widthOf(studio)).toBeLessThan(before)
  await page.keyboard.press('Home')
  await expect(divider(studio)).toHaveAttribute('aria-valuenow', '30')
  await page.keyboard.press('Enter')
  await expect(divider(studio)).toHaveAttribute('aria-valuenow', '58')

  const box = (await divider(studio).boundingBox())!
  const { width } = page.viewportSize()!
  await page.mouse.move(box.x + box.width / 2, box.y + 50)
  await page.mouse.down()
  await page.mouse.move(width / 2, box.y + 60, { steps: 4 })
  await page.mouse.up()
  await expect(divider(studio)).toHaveAttribute('aria-valuenow', '50')

  await page.reload()
  await expect(divider(studio)).toHaveAttribute('aria-valuenow', '50')
})

test('the steps can be put away, and stay away', async ({ studio }) => {
  const { page } = studio
  const steps = page.getByRole('button', { name: 'Steps', exact: true })
  await steps.click()
  await expect(steps).toHaveAttribute('aria-pressed', 'false')
  await expect(divider(studio)).toBeHidden()
  await studio.play()
  await studio.nextBar()
  await expect(studio.tracks).toBeHidden()
  await page.reload()
  await expect(divider(studio)).toBeHidden()
  await steps.click()
  await expect(divider(studio)).toBeVisible()
})

test('in a narrow window there is one panel at a time', async ({ studio }) => {
  const { page } = studio
  await page.setViewportSize({ width: 390, height: 844 })
  await studio.play()
  await studio.nextBar()
  await expect(studio.tracks).toBeVisible()
  await page.getByRole('tab', { name: 'Steps' }).focus()
  await page.keyboard.press('ArrowRight')
  await expect(page.getByRole('complementary', { name: 'Guide' })).toBeVisible()
  await expect(studio.tracks).toBeHidden()
  await page.getByRole('tab', { name: 'Steps' }).click()
  await expect(studio.tracks).toBeVisible()
  await studio.expectAccessible()
})

test('a new tempo is written in the song and heard from the next bar', async ({ studio }) => {
  const { page } = studio
  await studio.write("bpm(120)\nkick('x*4')\n")
  await studio.play()
  await studio.nextBar()
  await studio.add('// not run yet')
  await tempo(studio).click()
  await page.keyboard.type('140')
  await page.keyboard.press('Enter')
  await expect(studio.code).toContainText('bpm(140)')
  await studio.expectWaiting()
  await studio.shows('BPM', 140)
  await studio.nextBar()
  await studio.shows('BPM', 140)
  expect((await studio.sent()).at(-1)).toContain('"bpm":140')
})

test('the tempo can be set before anything plays, and a wrong one is not taken', async ({ studio }) => {
  const { page } = studio
  await studio.write("kick('x*4')\n")
  await studio.shows('BPM', 120)
  await tempo(studio).click()
  await page.keyboard.type('4000')
  await page.keyboard.press('Enter')
  await expect(page.getByText('From 20 to 400')).toBeVisible()
  await studio.expectAccessible()
  await page.keyboard.press('Escape')
  await studio.shows('BPM', 120)
  await page.keyboard.press('ArrowUp')
  await page.keyboard.press('Enter')
  await expect(studio.code).toContainText('bpm(121)')
})

test('a tempo that the song works out is left to the code', async ({ studio }) => {
  await studio.write("bpm(60 * 2)\nkick('x*4')\n")
  await expect(tempo(studio)).toHaveAttribute('readonly')
})

test('the first of the four lights is the start of the bar', async ({ studio }) => {
  await studio.write("bpm(60)\nkick('x*4')\n")
  await expect(studio.page.locator('[data-beats] [data-lit=true]')).toHaveCount(0)
  await studio.play()
  await studio.nextBar()
  await expect(studio.page.locator('[data-beats] > :first-child')).toHaveAttribute('data-down', 'true')
  await expect(studio.page.locator('[data-beats] > :nth-child(2)')).toHaveAttribute('data-lit', 'true')
  await expect(studio.page.locator('[data-beats] [data-down=true]')).toHaveCount(0)
})
