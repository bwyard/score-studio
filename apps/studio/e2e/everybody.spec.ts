import type { Page } from '@playwright/test'
import { expect, test } from './window.ts'
import type { Studio } from './window.ts'

const states: Readonly<Record<string, (studio: Studio) => Promise<void>>> = {
  stopped: async () => undefined,
  playing: async studio => {
    await studio.play()
    await studio.nextBar()
  },
  'an edit that waits': async studio => {
    await studio.play()
    await studio.nextBar()
    await studio.add("pad('am')\n")
    await studio.run()
    await expect(studio.status).toContainText('plays from bar')
  },
  'a mistake while it plays': async studio => {
    await studio.play()
    await studio.nextBar()
    await studio.add('snar()\n')
    await studio.run()
    await expect(studio.problem).toBeVisible()
  },
  'the menu': async studio => {
    await studio.page.getByRole('button', { name: /^Song menu/ }).click()
    await expect(studio.page.getByRole('menuitem', { name: 'New song' })).toBeVisible()
  },
  'the examples': async studio => {
    await studio.pick('Examples…')
    await expect(studio.page.getByRole('dialog')).toBeVisible()
  },
  'the keys': async studio => {
    await studio.page.keyboard.press('F1')
    await expect(studio.page.getByRole('dialog')).toBeVisible()
  },
  'the question about changes': async studio => {
    await studio.add('// more')
    await studio.page.keyboard.press('Control+n')
    await expect(studio.page.getByRole('dialog')).toBeVisible()
  },
  'finding a word': async studio => {
    await studio.page.keyboard.press('Control+f')
    await expect(studio.page.getByPlaceholder('Find')).toBeVisible()
  },
}

const isTooWide = (page: Page): Promise<boolean> => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)

// 720 by 390 is a window of 1440 by 780 at 200%.
for (const [width, height] of [[390, 844], [720, 390], [1440, 900]] as const) {
  test.describe(`${String(width)} by ${String(height)}`, () => {
    test.use({ viewport: { width, height } })
    for (const [state, reach] of Object.entries(states)) {
      test(`${state} fits and keeps nobody out`, async ({ studio }) => {
        await reach(studio)
        await studio.expectAccessible()
        expect(await isTooWide(studio.page)).toBe(false)
      })
    }
  })
}

test('everything can be reached with the keyboard, and Tab leaves the code', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  await studio.nextBar()
  await studio.code.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Mute kick' })).toBeFocused()
  await page.getByRole('button', { name: 'Run' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(studio.status).toHaveText('Stopped')
})

test('a mistake is read out once, and not again with every letter', async ({ studio }) => {
  const region = studio.page.getByRole('status')
  await studio.page.evaluate(() => {
    const heard: string[] = []
    Object.assign(window, { heard })
    new MutationObserver(() => { heard.push(document.querySelector('[role=status]')?.textContent ?? '') })
      .observe(document.querySelector('[role=status]')!, { childList: true, characterData: true, subtree: true })
  })
  await studio.add('snar()')
  await studio.run()
  await expect(region).toContainText('There is no snar.')
  await studio.page.keyboard.type(' // hello')
  await expect(studio.code).toContainText('// hello')
  const heard = await studio.page.evaluate(() => (window as unknown as { heard: string[] }).heard)
  expect(heard.filter(text => text.includes('snar'))).toHaveLength(1)
})

test.describe('with the colours of the system', () => {
  test.use({ contextOptions: { forcedColors: 'active' } })
  test('steps that light up can still be told apart', async ({ studio, browserName }) => {
    test.skip(browserName === 'webkit', 'WebKit has no forced colours.')
    await studio.write("bpm(30)\nkick('x ~ ~ ~')\n")
    await studio.play()
    await studio.nextBar()
    const [lit, plain] = await studio.code.locator('.cm-lit').evaluate(element =>
      [element, element.parentElement!].map(one => getComputedStyle(one).backgroundColor))
    expect(lit).not.toBe(plain)
  })
})
