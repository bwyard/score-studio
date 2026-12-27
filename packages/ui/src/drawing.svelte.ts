import type { Attachment } from 'svelte/attachments'
import { MediaQuery } from 'svelte/reactivity'

/** What a picture is drawn with. Everything is in CSS pixels, from the top left. */
export type Pen = {
  readonly width: number
  readonly height: number
  /** Fill a box with a colour of the theme, by its name without `--color-`. */
  readonly box: (box: Box, ink: string, roundness?: number) => void
}

/** A part of a picture. */
export type Box = { readonly left: number; readonly top: number; readonly width: number; readonly height: number }

/** A browser draws nothing at all on a canvas that is larger. */
const LARGEST = 8192

type Size = Pick<Pen, 'width' | 'height'>

/** Asking for a colour makes the browser look at all styles again, so each is asked for once. */
const inksOf = (canvas: HTMLCanvasElement): ((name: string) => string) => {
  const style = getComputedStyle(canvas)
  const known: Record<string, string> = {}
  return name => known[name] ??= style.getPropertyValue(`--color-${name}`)
}

const penFor = (context: CanvasRenderingContext2D, size: Size, inkOf: (name: string) => string): Pen => ({
  ...size,
  box: ({ left, top, width, height }, ink, roundness = 0) => {
    context.fillStyle = inkOf(ink)
    context.beginPath()
    context.roundRect(left, top, width, height, Math.min(roundness, width / 2, height / 2))
    context.fill()
  },
})

/**
 * Draw on a canvas, and draw again when its size, its colours or anything that the picture reads changes.
 *
 * BOUNDARY — it paints pixels.
 *
 * @param paint - Draws the whole picture on an empty canvas.
 * @returns What to attach to a canvas that gets its size from CSS.
 */
export const drawing = (paint: (pen: Pen) => void): Attachment<HTMLCanvasElement> => canvas => {
  const context = canvas.getContext('2d')
  const hasSystemColours = new MediaQuery('forced-colors: active')
  let size = $state.raw<Size>()
  // Asking the canvas itself would make the browser lay out the page once more for every step that lights up.
  const watcher = new ResizeObserver(([entry]) => { if (entry !== undefined) size = entry.contentRect })
  watcher.observe(canvas)

  const inkOf = $derived({ of: inksOf(canvas), hasSystemColours: hasSystemColours.current }.of)

  $effect(() => {
    if (context === null || size === undefined) return
    const { width, height } = size
    const scale = Math.min(devicePixelRatio, LARGEST / Math.max(width, height, 1))
    const pixels = { width: Math.round(width * scale), height: Math.round(height * scale) }
    if (canvas.width !== pixels.width || canvas.height !== pixels.height) Object.assign(canvas, pixels)
    context.setTransform(scale, 0, 0, scale, 0, 0)
    context.clearRect(0, 0, width, height)
    paint(penFor(context, { width, height }, inkOf))
  })
  return () => { watcher.disconnect() }
}
