import { rowsOf } from '@score/studio'
import type { Score, ScoreTrack, Spot } from '@score/studio'
import type { Box } from '@score/ui'
import { describe, expect, it, vi } from 'vitest'
import { page, userEvent } from 'vitest/browser'
import { render } from 'vitest-browser-svelte'
import '../src/app.css'
import Tracks from '../src/lib/sigils/Tracks.svelte'
import { paintLit, paintSteps } from '../src/paint-steps.js'
import { still } from './hands.js'

const track = (id: string, notes: ScoreTrack['notes'], more: Partial<ScoreTrack> = {}): ScoreTrack => ({ id, name: id, family: 'kick', silent: false, notes, ...more })
const scoreWith = (...tracks: ReadonlyArray<ScoreTrack>): Score => ({ bar: 0, bpm: 120, beats: 4, tracks })

type Painted = Box & { readonly ink: string }

const painted = (act: typeof paintSteps, score: Score, held?: ReadonlyMap<string, number>): ReadonlyArray<Painted> => {
  const boxes: Painted[] = []
  act({ pen: { width: 402, height: 100, box: (box, ink) => { boxes.push({ ...box, ink }) } }, rows: rowsOf(score, held), beats: score.beats })
  return boxes
}

const soundsIn = (boxes: ReadonlyArray<Painted>): ReadonlyArray<Painted> => boxes.filter(({ ink }) => ink.startsWith('sound') || ink === 'hushed')

describe('the picture of the steps', () => {
  it('shows a longer note wider and a louder one higher, all on the same ground', () => {
    const [short, long, quiet] = soundsIn(painted(paintSteps, scoreWith(track('a', [{ beat: 0 }, { beat: 1, length: 1 }, { beat: 3, level: 0.2 }]))))
    expect(long!.width).toBeGreaterThan(3 * short!.width)
    expect(long!.height).toBe(short!.height)
    expect(quiet!.height).toBeLessThan(0.7 * short!.height)
    expect(new Set([short, long, quiet].map(box => Math.round(box!.top + box!.height))).size).toBe(1)
  })

  it('stays inside, however loud a note is', () => {
    soundsIn(painted(paintSteps, scoreWith(track('a', [{ beat: 3.99, length: 50, level: 900 }]), track('b', [])))).forEach(({ top, height }) => {
      expect(top).toBeGreaterThanOrEqual(0)
      expect(top + height).toBeLessThanOrEqual(50)
    })
  })

  it('has the colour of the sound, and none for a track that nobody hears', () => {
    const inks = soundsIn(painted(paintSteps, scoreWith(track('a', [{ beat: 0 }], { family: 'bass' }), track('b', [{ beat: 0 }], { silent: true })))).map(({ ink }) => ink)
    expect(inks).toEqual(['sound-bass', 'hushed'])
  })

  it('goes on with a note of the bar before, lower than one that starts', () => {
    const [rest, next] = soundsIn(painted(paintSteps, scoreWith(track('a', [{ beat: 2 }])), new Map([['a', 9]])))
    expect(rest!.width).toBeGreaterThan(190)
    expect(rest!.height).toBeLessThan(next!.height)
  })

  it('lights up the start of what is hit, and nothing else', () => {
    const score = scoreWith(track('a', [{ beat: 0, length: 2 }, { beat: 2 }]), track('b', [{ beat: 0 }]))
    const lit = painted(picture => { paintLit(picture, new Map([['a', [0]]])) }, score)
    expect(lit).toHaveLength(1)
    expect(lit[0]).toMatchObject({ ink: 'lit' })
    expect(lit[0]!.width).toBeLessThan(20)
  })
})

describe('the tracks', () => {
  const place = (from: number) => [{ from, to: from + 1 }]
  const kick = track('kick', [{ beat: 0, places: place(6) }, { beat: 2, places: place(10) }])
  const hat = track('hat', [{ beat: 1, places: place(20) }], { family: 'hat', silent: true })
  const empty = track('empty', [])
  const bar = { score: scoreWith(kick, empty, hat), version: 1, since: 0 }

  const show = async (more: object = {}) => {
    const onpick = vi.fn<(spot: Spot) => void>()
    const screen = await render(Tracks, { bar, beat: 0, lit: new Map(), hands: still, canAdd: false, onpick, ongo: () => undefined, ...more })
    Object.assign((screen.container as HTMLElement).style, { width: '600px', height: '420px', display: 'grid' })
    return { screen, picked: () => onpick.mock.calls.map(([{ row, step, cell }]) => [row.track.id, step, cell?.beat]) }
  }

  const lane = (name: string) => page.getByRole('listbox', { name: `Notes of ${name}` })

  it('say how much they play, or that they are silent', async () => {
    await show()
    const words = page.getByRole('listitem').elements().map(row => row.textContent.replace(/\s+/g, ' ').trim())
    expect(words).toEqual([expect.stringContaining('kick, 2 notes'), expect.stringContaining('empty, 0 notes'), expect.stringContaining('hat, silent')])
  })

  it('go from note to note and from track to track with the arrow keys, and Enter picks', async () => {
    const { picked } = await show()
    // The name of the track comes first.
    await userEvent.tab()
    await userEvent.tab()
    await expect.element(lane('kick')).toHaveFocus()
    await expect.element(lane('kick').getByRole('option')).toHaveTextContent('Beat 1')

    await userEvent.keyboard('{ArrowRight}')
    await expect.element(lane('kick').getByRole('option')).toHaveTextContent('Beat 3')
    await userEvent.keyboard('{ArrowRight}{Enter}{Home}{Enter}{ArrowDown}')
    await expect.element(lane('hat')).toHaveFocus()
    await userEvent.keyboard('{ArrowDown}{Enter}{ArrowUp}')
    await expect.element(lane('kick')).toHaveFocus()

    expect(picked()).toEqual([['kick', 8, 2], ['kick', 0, 0], ['hat', 4, 1]])
  })

  it('tell where somebody clicked, on a note and beside one', async () => {
    const { picked } = await show()
    const { width } = lane('kick').element().getBoundingClientRect()
    await lane('kick').click({ position: { x: width / 2 + 4, y: 10 } })
    await lane('kick').click({ position: { x: width * 0.8, y: 10 } })
    expect(picked()).toEqual([['kick', 8, 2], ['kick', 12, undefined]])
  })

  it('are painted with the colour of their sound', async () => {
    await show()
    const { ink, box } = await vi.waitFor(() => {
      const canvas = page.getByRole('region', { name: 'Tracks' }).element().querySelector('canvas')!
      const { height } = canvas
      const pixel = canvas.getContext('2d')!.getImageData(5, Math.round(height / 6), 1, 1).data
      expect(pixel[3]).toBe(255)
      return { ink: Array.from(pixel), box: canvas }
    })
    const pen = new OffscreenCanvas(1, 1).getContext('2d')!
    pen.fillStyle = getComputedStyle(box).getPropertyValue('--color-sound-kick')
    pen.fillRect(0, 0, 1, 1)
    expect(ink).toEqual(Array.from(pen.getImageData(0, 0, 1, 1).data))
  })

  it('grow with the room, and scroll when there is not enough', async () => {
    await show()
    const heights = () => page.getByRole('listitem').elements().map(row => Math.round(row.getBoundingClientRect().height))
    expect(new Set(heights()).size).toBe(1)
    expect(heights()[0]).toBeGreaterThan(60)
    const list = page.getByRole('region', { name: 'Tracks' }).element()
    ;(list.parentElement?.parentElement as HTMLElement).style.height = '160px'
    await vi.waitFor(() => { expect(heights()[0]).toBe(36) })
    expect(list.scrollHeight).toBeGreaterThan(list.clientHeight)
  })
})
