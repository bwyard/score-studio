import { createRawSnippet } from 'svelte'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-svelte'
import { Alert, Button, Divider, Input, Keys, LiveRegion, Toggle } from '../index.js'
import { expectAccessible } from './accessible.js'
import MenuHarness from './MenuHarness.svelte'
import PanelHarness from './PanelHarness.svelte'
import TooltipHarness from './TooltipHarness.svelte'

const words = (text: string) => createRawSnippet(() => ({ render: () => `<span>${text}</span>` }))

describe('Button', () => {
  it.each(['default', 'outline', 'ghost'] as const)('can be read and pressed when it is %s', async variant => {
    const onclick = vi.fn()
    await render(Button, { variant, onclick, children: words('Play') })

    await page.getByRole('button', { name: 'Play' }).click()

    expect(onclick).toHaveBeenCalledOnce()
    await expectAccessible()
  })

  it('shows where the keyboard is', async () => {
    await render(Button, { children: words('Play') })
    const button = page.getByRole('button', { name: 'Play' })
    const outline = (): string => getComputedStyle(button.element()).outlineStyle
    const before = outline()

    await userEvent.tab()

    await expect.element(button).toHaveFocus()
    expect(outline()).not.toBe(before)
  })

  it('does not send a form it happens to be in', async () => {
    await render(Button, { children: words('Play') })
    await expect.element(page.getByRole('button')).toHaveAttribute('type', 'button')
  })
})

describe('Input', () => {
  it('takes text, and shows where the keyboard is', async () => {
    const oninput = vi.fn()
    await render(Input, { 'aria-label': 'Search', type: 'search', oninput })
    const field = page.getByRole('searchbox', { name: 'Search' })
    const outline = (): string => getComputedStyle(field.element()).outlineStyle
    const before = outline()

    await userEvent.tab()
    await userEvent.keyboard('kick')

    await expect.element(field).toHaveValue('kick')
    expect(oninput).toHaveBeenCalledTimes(4)
    expect(outline()).not.toBe(before)
    await expectAccessible()
  })
})

describe('Toggle', () => {
  it.each([true, false])('says whether it is pressed: %s', async pressed => {
    await render(Toggle, { pressed, 'aria-label': 'Mute kick', children: words('M') })
    await expect.element(page.getByRole('button', { name: 'Mute kick' })).toHaveAttribute('aria-pressed', String(pressed))
    await expectAccessible()
  })
})

describe('Tooltip', () => {
  it('explains a button to the mouse and the keyboard, goes with Escape, and leaves the button working', async () => {
    const onclick = vi.fn()
    await render(TooltipHarness, { onclick })
    const button = page.getByRole('button', { name: 'Mute kick' })
    const words = page.getByText('Mute: silence this track')

    await userEvent.tab()
    await expect.element(button).toHaveFocus()
    await expect.element(words).toBeVisible()
    await expectAccessible()
    await userEvent.keyboard('{Escape}')
    await expect.element(words).not.toBeInTheDocument()

    await button.hover()
    await expect.element(words).toBeVisible()
    await button.click()
    expect(onclick).toHaveBeenCalledOnce()
  })
})

describe('Alert', () => {
  it.each(['default', 'destructive'] as const)('can be found by its name and read when it is %s', async variant => {
    await render(Alert, { variant, label: 'Problem', children: words('Line 3: there is no snar') })
    await expect.element(page.getByRole('region', { name: 'Problem' })).toHaveTextContent('Line 3: there is no snar')
    await expectAccessible()
  })
})

describe('LiveRegion', () => {
  it('has the text for a screen reader, and takes no room', async () => {
    await render(LiveRegion, { text: 'Playing' })
    await expect.element(page.getByRole('status')).toHaveTextContent('Playing')
    expect(page.getByRole('status').element().getBoundingClientRect().width).toBeLessThanOrEqual(1)
  })
})

describe('Keys', () => {
  it('shows every key', async () => {
    await render(Keys, { keys: ['Ctrl', 'Shift', 'S'] })
    expect([...document.querySelectorAll('kbd')].map(key => key.textContent)).toEqual(['Ctrl', 'Shift', 'S'])
    await expectAccessible()
  })
})

describe('DropdownMenu', () => {
  it('opens, moves and picks with the keyboard, and gives the focus back', async () => {
    const onpick = vi.fn()
    await render(MenuHarness, { onpick })
    await userEvent.tab()
    await userEvent.keyboard('{Enter}')
    await expect.element(page.getByRole('menuitem', { name: /^Open/ })).toHaveFocus()
    await expectAccessible()

    await userEvent.keyboard('{ArrowDown}')
    await expect.element(page.getByRole('menuitem', { name: 'Save' })).toHaveFocus()
    await userEvent.keyboard('{Enter}')

    expect(onpick).toHaveBeenCalledExactlyOnceWith('save')
    await expect.element(page.getByRole('button', { name: 'Song' })).toHaveFocus()
  })
})

describe('Panel', () => {
  it('says what it is, keeps the focus inside, and closes with Escape', async () => {
    const onclose = vi.fn()
    await render(PanelHarness, { onclose })
    await page.getByRole('button', { name: 'Examples' }).click()
    const panel = page.getByRole('dialog', { name: 'Examples' })
    await expect.element(panel).toHaveAccessibleDescription('Songs to look at')
    await expectAccessible()

    await userEvent.tab()
    await userEvent.tab()
    expect(panel.element().contains(document.activeElement)).toBe(true)
    await userEvent.keyboard('{Escape}')

    await expect.poll(() => onclose.mock.calls.length).toBe(1)
    await expect.element(panel).not.toBeInTheDocument()
  })
})

describe('Divider', () => {
  const props = { label: 'Width of the code', value: 50, least: 30, most: 75, usual: 58 }

  it('moves with the keyboard, no further than it can', async () => {
    const [onmove, onrest] = [vi.fn(), vi.fn()]
    await render(Divider, { ...props, value: 74, onmove, onrest })
    await userEvent.tab()
    await expect.element(page.getByRole('separator', { name: 'Width of the code' })).toHaveFocus()

    await userEvent.keyboard('{ArrowLeft}{ArrowRight}{Home}{End}{Enter}a')

    expect(onmove.mock.calls.flat()).toEqual([72, 75, 30, 75, 58])
    expect(onrest).toHaveBeenCalledTimes(5)
    await expectAccessible()
  })

  it('goes back with two clicks', async () => {
    const onmove = vi.fn()
    await render(Divider, { ...props, onmove })
    await page.getByRole('separator').dblClick()
    expect(onmove).toHaveBeenLastCalledWith(58)
  })
})
