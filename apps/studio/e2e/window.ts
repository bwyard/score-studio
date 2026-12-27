import AxeBuilder from '@axe-core/playwright'
import { expect, test as base } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'
import type { OpenedSong } from '@score/studio'
import { fakeTauri } from './fake-tauri.ts'
import type { World } from './fake-tauri.ts'

/** The window, with what a person does in it. */
export type Studio = {
  readonly page: Page
  readonly code: Locator
  readonly status: Locator
  readonly problem: Locator
  readonly tracks: Locator
  readonly notSaved: Locator
  /** A number of where the music is, as `BPM 120`. */
  readonly shows: (name: 'Bar' | 'BPM', value: number) => Promise<void>
  readonly play: () => Promise<void>
  /** Run the edit with the keyboard, without leaving the code. */
  readonly run: () => Promise<void>
  /** Write another song over the one that is there. */
  readonly write: (code: string) => Promise<void>
  /** Add something at the end of the song. */
  readonly add: (code: string) => Promise<void>
  readonly pick: (item: string) => Promise<void>
  /** The next bar is heard. */
  readonly nextBar: () => Promise<void>
  /** The bars the engine got, in order. */
  readonly sent: () => Promise<ReadonlyArray<string>>
  readonly commands: () => Promise<ReadonlyArray<string>>
  readonly choose: (file: OpenedSong | undefined) => Promise<void>
  /** The edit that was run is ready for the next bar. */
  readonly expectWaiting: () => Promise<void>
  /** A screen reader was told this, at any time since the window opened. */
  readonly expectTold: (words: RegExp) => Promise<void>
  /** Nothing moves any more after it. */
  readonly expectAccessible: () => Promise<void>
}

export const inWorld = <T>(page: Page, act: (world: World) => T): Promise<T> =>
  page.evaluate(`(${act.toString()})(window.world)`)

/** Keeps what the editor tells a screen reader, because the editor takes it away again after a moment. */
const keepWhatIsTold = (code: Element): void => {
  const told: string[] = []
  Object.assign(window, { told })
  new MutationObserver(changes => {
    told.push(...changes
      .filter(({ target }) => target instanceof Element && target.matches('.cm-announced'))
      .flatMap(({ addedNodes }) => [...addedNodes].map(({ textContent }) => textContent ?? '')))
  }).observe(code.getRootNode(), { childList: true, subtree: true })
}

const sentIn = ({ calls }: World): string[] => calls.flatMap(({ given }) => (given['lines'] ?? []) as string[])

const studioIn = (page: Page): Studio => {
  const code = page.getByRole('textbox', { name: 'Song' })
  const press = (keys: string): Promise<void> => page.keyboard.press(keys)
  // Not over a selection: Chromium then styles the text itself, which the policy blocks and complains about.
  const paste = (text: string): Promise<void> => page.keyboard.insertText(text)
  return {
    page,
    code,
    status: page.locator('p[data-status]'),
    problem: page.getByRole('region', { name: 'Problem' }),
    tracks: page.getByRole('region', { name: 'Tracks' }),
    notSaved: page.getByText('Not saved', { exact: true }),
    shows: (name, value) => name === 'BPM' ? expect(page.getByLabel('BPM')).toHaveValue(String(value)) : expect(page.getByText(new RegExp(`^${name}\\s*${String(value)}$`))).toBeVisible(),
    play: async () => {
      await page.getByRole('button', { name: 'Play' }).click()
      await expect(page.locator('p[data-status]')).toHaveText('Playing')
    },
    run: async () => {
      await code.focus()
      await press('Control+Enter')
    },
    write: async text => {
      await code.focus()
      await press('ControlOrMeta+a')
      await press('Delete')
      await paste(text)
    },
    add: async text => {
      await code.focus()
      await press('ControlOrMeta+End')
      await paste(text)
    },
    pick: async item => {
      await page.getByRole('button', { name: /^Song menu/ }).click()
      await page.getByRole('menuitem', { name: new RegExp(`^${item}( Ctrl| F[0-9]|$)`) }).click()
    },
    nextBar: () => inWorld(page, world => { world.playBar() }),
    sent: () => inWorld(page, sentIn),
    commands: () => inWorld(page, ({ calls }) => calls.map(({ command }) => command)),
    choose: file => page.evaluate(chosen => { window.world.choose(chosen) }, file),
    expectWaiting: () => expect(page.locator('p[data-status]')).toContainText('Edit plays from bar'),
    expectTold: words => expect.poll(() => page.evaluate(() => (window as unknown as { told: string[] }).told)).toContainEqual(expect.stringMatching(words)),
    expectAccessible: async () => {
      // The lights stay as they are, because the check fails when a step it looks at goes away.
      await page.evaluate(() => new Promise<void>(done => {
        const next = window.requestAnimationFrame.bind(window)
        window.requestAnimationFrame = () => 0
        next(() => { done() })
      }))
      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice']).analyze()
      const found = violations.flatMap(({ id, nodes }) => nodes.map(({ html }) => `${id}: ${html}`))
      // The keyboard stays in the code, and its arrow keys scroll the list. A test of its own proves that.
      expect(found.filter(text => !/^scrollable-region-focusable: <ul [^>]*role="listbox"/.test(text))).toEqual([])
    },
  }
}

/** Every test gets the window as it starts, and fails when the page breaks its policy or an error is lost. */
export const test = base.extend<{ studio: Studio }>({
  studio: async ({ page }, use) => {
    const complaints: string[] = []
    page.on('pageerror', error => complaints.push(String(error)))
    page.on('console', message => { if (message.type() === 'error') complaints.push(message.text()) })
    await page.addInitScript(fakeTauri)
    await page.goto('/')
    const studio = studioIn(page)
    await expect(studio.code).toBeFocused()
    await studio.code.evaluate(keepWhatIsTold)
    await use(studio)
    expect(complaints).toEqual([])
  },
})

export { expect }
