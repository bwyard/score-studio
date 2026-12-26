import { expect, it } from 'vitest'

type Three = readonly [number, number, number]
type Matrix = readonly [Three, Three, Three]

const SOUNDS = ['kick', 'snare', 'hat', 'bass', 'lead', 'keys', 'sample', 'other'] as const

/** What is left of a colour for somebody who has one kind of cone less (Machado, Oliveira and Fernandes, 2009). */
const EYES: Readonly<Record<string, Matrix>> = {
  all: [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
  'no red': [[0.152286, 1.052583, -0.204868], [0.114503, 0.786281, 0.099216], [-0.003882, -0.048116, 1.051998]],
  'no green': [[0.367322, 0.860646, -0.227968], [0.280085, 0.672501, 0.047413], [-0.01182, 0.04294, 0.968881]],
  'no blue': [[1.255528, -0.076749, -0.178779], [-0.078411, 0.930809, 0.147602], [0.004733, 0.691367, 0.3039]],
}

const TO_LMS: Matrix = [[0.4122214708, 0.5363325363, 0.0514459929], [0.2119034982, 0.6806995451, 0.1073969566], [0.0883024619, 0.2817188376, 0.6299787005]]
const TO_LAB: Matrix = [[0.2104542553, 0.793617785, -0.0040720468], [1.9779984951, -2.428592205, 0.4505937099], [0.0259040371, 0.7827717662, -0.808675766]]

const times = (rows: Matrix, [a, b, c]: Three): Three => rows.map(([x, y, z]) => x * a + y * b + z * c) as unknown as Three

/** The light a token gives, as the browser paints it. */
const lightOf = (token: string): Three => {
  const pen = new OffscreenCanvas(1, 1).getContext('2d')!
  pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(`--color-${token}`)
  pen.fillRect(0, 0, 1, 1)
  return Array.from(pen.getImageData(0, 0, 1, 1).data.slice(0, 3), value => {
    const part = value / 255
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4
  }) as unknown as Three
}

const seen = (light: Three, eyes: Matrix): Three => {
  const rest = times(eyes, light).map(part => Math.min(1, Math.max(0, part))) as unknown as Three
  return times(TO_LAB, times(TO_LMS, rest).map(Math.cbrt) as unknown as Three)
}

const apart = (a: Three, b: Three): number => 100 * Math.hypot(...a.map((part, i) => part - b[i]!))

const contrast = (one: Three, other: Three): number => {
  const [most, least] = [one, other].map(([r, g, b]) => 0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05).toSorted((a, b) => b - a) as [number, number]
  return most / least
}

it.each(SOUNDS)('can be seen on the background and behind dark letters: %s', name => {
  const light = lightOf(`sound-${name}`)
  expect(contrast(light, lightOf('background'))).toBeGreaterThan(4.5)
  expect(contrast(light, lightOf('primary-foreground'))).toBeGreaterThan(4.5)
})

/** Two colours are told apart from 8 on. */
it.each(Object.entries(EYES))('can be told apart with these eyes: %s', (_, eyes) => {
  const colours = SOUNDS.map(name => [name, seen(lightOf(`sound-${name}`), eyes)] as const)
  const close = colours.flatMap(([a, one], i) => colours.slice(i + 1).filter(([, other]) => apart(one, other) < 8).map(([b]) => `${a} and ${b}`))
  expect(close).toEqual([])
})
