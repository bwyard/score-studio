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
  'a song with imports, which has no buttons in its tracks': async studio => {
    await studio.pick('Examples…')
    await studio.page.getByText('01-minimal-techno', { exact: true }).click()
    await studio.play()
    await studio.nextBar()
    await expect(studio.tracks).toBeVisible()
  },
  'words about a button': async studio => {
    await studio.play()
    await studio.nextBar()
    await studio.page.getByRole('button', { name: 'Mute kick' }).hover()
    await expect(studio.page.getByText('Mute: Silence this track')).toBeVisible()
  },
  'words about Silence': async studio => {
    await studio.play()
    await studio.page.getByRole('button', { name: 'Silence' }).hover()
    await expect(studio.page.getByText('Cuts the sound off at once')).toBeVisible()
  },
  'a file that another program changed': async studio => {
    await studio.choose({ name: 'set.js', folder: '/songs', text: "kick('x*4')" })
    await studio.pick('Open…')
    await studio.add('// mine')
    await studio.page.evaluate(() => { window.world.changeFile() })
    await studio.page.keyboard.press('Control+s')
    await expect(studio.page.getByRole('dialog')).toBeVisible()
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
  'words to write': async studio => {
    await studio.play()
    await studio.nextBar()
    await studio.add('bass(\'a2\')')
    await studio.page.keyboard.type('.c')
    await expect(studio.page.locator('.cm-tooltip').getByRole('listbox')).toBeVisible()
    await studio.page.keyboard.press('ArrowDown')
    await expect(studio.page.getByText('Low is dark, high is open.')).toBeVisible()
  },
  'what a word does': async studio => {
    await studio.write("kick('x*4').vol(.5)")
    await studio.page.keyboard.press('ArrowLeft')
    await studio.page.keyboard.press('F2')
    await expect(studio.page.getByRole('button', { name: 'Read more' })).toBeVisible()
  },
  'the guide': async studio => {
    await studio.play()
    await studio.nextBar()
    await studio.page.getByRole('button', { name: 'Guide', exact: true }).or(studio.page.getByRole('tab', { name: 'Guide' })).click()
    await expect(studio.page.getByRole('searchbox')).toBeFocused()
  },
  'a word in the guide': async studio => {
    await studio.page.getByRole('button', { name: 'Guide', exact: true }).or(studio.page.getByRole('tab', { name: 'Guide' })).click()
    await studio.page.keyboard.type('filter')
    await studio.page.getByRole('complementary').getByRole('button', { name: /^\.cut / }).first().click()
    await studio.page.getByText('More about it').click()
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

// How much fits depends on the fonts of the computer, so only the ends are certain.
for (const [height, isThere] of [[600, false], [740, undefined], [780, undefined], [844, undefined], [900, true]] as const) {
  test(`what a word does is in whole lines or not there, in a window ${String(height)} high`, async ({ studio }) => {
    const { page } = studio
    await page.setViewportSize({ width: 390, height })
    await studio.play()
    await studio.nextBar()
    await studio.add("bass('a2')")
    // The top of the window gets another height with it.
    await expect(studio.notSaved).toBeVisible()
    await page.keyboard.type('.c')
    await expect(page.locator('.cm-tooltip').getByRole('listbox')).toBeVisible()
    await page.keyboard.press('ArrowDown')
    const box = page.locator('.cm-completionInfo')
    await expect(box).toHaveAttribute('style', /display: none|--lines/)
    if (isThere !== undefined) await expect(box).toBeVisible({ visible: isThere })
    await studio.expectAccessible()
    if (!await box.isVisible()) return
    const lines = await box.locator('.cm-about').evaluate(element => element.clientHeight / 20)
    expect(lines).toBeGreaterThan(0)
    expect(Number.isInteger(lines)).toBe(true)
    await expect(box).toBeInViewport({ ratio: 1 })
  })
}

test('everything can be reached with the keyboard, and Tab leaves the code', async ({ studio }) => {
  const { page } = studio
  await studio.play()
  await studio.nextBar()
  await studio.code.focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('separator', { name: 'Width of the code' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: /^kick\b/ })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('listbox', { name: 'Steps of kick' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('slider', { name: 'Volume of kick' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Mute kick' })).toBeFocused()
  await page.getByRole('button', { name: 'Run' }).focus()
  await page.keyboard.press('Tab')
  await expect(page.getByRole('button', { name: 'Stop' })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(studio.status).toHaveText('Stopped')
})

test('the tracks of a song with imports scroll with the keyboard', async ({ studio }) => {
  const { page } = studio
  await page.setViewportSize({ width: 720, height: 390 })
  await studio.write(`import { Song, Kick } from '@score/dsl'
export default Song({ bpm: 120, tracks: Array.from({ length: 24 }, () => Kick(4)) })
`)
  await studio.play()
  await studio.nextBar()
  await studio.code.focus()
  await page.keyboard.press('Tab')
  await page.keyboard.press('Tab')
  await expect(page.getByRole('tab', { name: 'Steps' })).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(studio.tracks.getByRole('button').first()).toBeFocused()
  await expect(async () => {
    await page.keyboard.press('PageDown')
    await expect(studio.tracks.getByRole('listitem').last()).toBeInViewport({ timeout: 100 })
  }).toPass({ timeout: 5_000 })
})

test('more than one track is in sight at 200%, also with a mistake', async ({ studio }) => {
  await studio.page.setViewportSize({ width: 720, height: 390 })
  await studio.play()
  await studio.nextBar()
  await studio.add('snar()\n')
  await studio.run()
  await expect(studio.problem).toBeVisible()
  const rows = studio.tracks.getByRole('listitem')
  await expect(rows.nth(0)).toBeInViewport({ ratio: 1 })
  await expect(rows.nth(2)).toBeInViewport({ ratio: 1 })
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

  // An outline without a colour gets one here, so then everything would look as if it has the focus.
  test('only what has the focus has a line around it', async ({ studio }) => {
    await studio.write("bpm(30)\nkick('x ~ x ~')\nhat('x*4')\n")
    await studio.play()
    await studio.nextBar()
    const lane = studio.page.getByRole('listbox', { name: 'Steps of kick' })
    await lane.focus()
    await studio.page.keyboard.press('ArrowRight')
    const outlined = await studio.page.locator('main *').evaluateAll(all =>
      all.filter(one => getComputedStyle(one).outlineStyle !== 'none').map(one => one.getAttribute('aria-label') ?? one.getAttribute('role')))
    expect(outlined).toEqual(['Steps of kick', 'option'])
  })
})
