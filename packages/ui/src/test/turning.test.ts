import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-svelte'
import { Fader, Knob } from '../index.js'
import { expectAccessible } from './accessible.js'

const told = () => ({ onturn: vi.fn(), onstep: vi.fn(), onrest: vi.fn() })
type Told = ReturnType<typeof told>

const drawn = {
  knob: (to: Told, more = {}) => render(Knob, { name: 'cut', label: 'cut of kick', share: 0.5, value: '800 Hz', ...to, ...more }),
  fader: (to: Told, more = {}) => render(Fader, { label: 'Volume of kick', share: 0.5, value: '0.5', ...to, ...more }),
}
const both = ['knob', 'fader'] as const

const slider = () => page.getByRole('slider')

/** The mouse, from the middle of the control. */
const hand = () => {
  const element = slider().element()
  const { left, top, width, height } = element.getBoundingClientRect()
  const [x, y] = [left + width / 2, top + height / 2]
  const tell = (type: string, [right, up]: readonly [number, number], more: PointerEventInit = {}): void => {
    element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerId: 1, clientX: x + right, clientY: y - up, ...more }))
  }
  // The browser only captures a pointer that is really there.
  element.setPointerCapture = () => undefined
  return {
    width,
    take: (more?: PointerEventInit) => { tell('pointerdown', [0, 0], more) },
    move: (right: number, up: number, more?: PointerEventInit) => { tell('pointermove', [right, up], more) },
    letGo: () => { tell('lostpointercapture', [0, 0]) },
  }
}

describe.each(both)('a %s', kind => {
  it('says what it is, and keeps nobody out', async () => {
    await drawn[kind](told())
    await expect.element(slider()).toHaveAttribute('aria-valuenow', '50')
    await expect.element(slider()).toHaveAttribute('aria-valuetext', kind === 'knob' ? '800 Hz' : '0.5')
    await expectAccessible()
  })

  it('says when nobody set it', async () => {
    await drawn[kind](told(), { isUsual: true })
    await expect.element(slider()).toHaveAttribute('aria-valuetext', expect.stringMatching(/, as usual$/))
    await expectAccessible()
  })

  it('takes steps from the keyboard, and leaves other keys alone', async () => {
    const to = told()
    await drawn[kind](to)
    await userEvent.tab()
    await expect.element(slider()).toHaveFocus()
    await userEvent.keyboard('{ArrowUp}{ArrowLeft}{PageUp}{Home}x{Escape}{Control>}{ArrowUp}{/Control}')
    expect(to.onstep.mock.calls.map(([by]) => Math.sign(by as number))).toEqual([1, -1, 1, -1])
    expect(to.onturn).not.toHaveBeenCalled()
    expect(to.onrest).not.toHaveBeenCalled()
  })

  it('is one turn from when it is taken until it is let go', async () => {
    const to = told()
    await drawn[kind](to)
    const { take, move, letGo } = hand()
    move(10, 10)
    expect(to.onturn).not.toHaveBeenCalled()
    take()
    move(5, 5)
    move(10, 10)
    letGo()
    move(50, 50)
    expect(to.onturn.mock.calls.length).toBeGreaterThan(1)
    expect(to.onrest.mock.calls).toEqual([[true]])
    expect(to.onturn.mock.calls.length).toBeLessThan(4)
  })

  it('goes back with Escape while it is held, once', async () => {
    const to = told()
    await drawn[kind](to)
    const { take, move, letGo } = hand()
    take()
    move(5, 5)
    await userEvent.keyboard('{Escape}')
    letGo()
    expect(to.onrest.mock.calls).toEqual([[false]])
  })

  it('is let go when it goes away while it is held, and only then', async () => {
    const to = told()
    const { unmount } = await drawn[kind](to)
    hand().take()
    await unmount()
    expect(to.onrest.mock.calls).toEqual([[true]])

    const free = told()
    await (await drawn[kind](free)).unmount()
    expect(free.onrest).not.toHaveBeenCalled()
  })

  it('stays between its ends', async () => {
    const to = told()
    await drawn[kind](to)
    const { take, move } = hand()
    take()
    move(5000, 5000)
    expect(to.onturn).toHaveBeenLastCalledWith(1)
    move(-5000, -5000)
    expect(to.onturn).toHaveBeenLastCalledWith(0)
  })

  it('is only taken with the first button', async () => {
    const to = told()
    await drawn[kind](to)
    const { take, move } = hand()
    take({ button: 2 })
    move(20, 20)
    expect(to.onturn).not.toHaveBeenCalled()
  })
})

it('a knob turns up from where it is, and slower with Shift', async () => {
  const to = told()
  await drawn.knob(to)
  const { take, move } = hand()
  take()
  expect(to.onturn).not.toHaveBeenCalled()
  move(0, 16)
  expect(to.onturn).toHaveBeenLastCalledWith(expect.closeTo(0.6))
  move(0, 32, { shiftKey: true })
  expect(to.onturn).toHaveBeenLastCalledWith(expect.closeTo(0.6125))
})

it('a fader goes to where it is clicked', async () => {
  const to = told()
  await drawn.fader(to, { share: 0.1 })
  const { take, move, width } = hand()
  take()
  expect(to.onturn).toHaveBeenLastCalledWith(expect.closeTo(0.5))
  move(width / 4, 0)
  expect(to.onturn).toHaveBeenLastCalledWith(expect.closeTo(0.75))
})
