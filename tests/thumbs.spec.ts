import { expect, it } from 'vitest'
import { dotsAcross, filling } from '../src/ui/look'
import { fitted } from '../src/ui/thumbs'

it.each([
  ['an upright page', 210, 297, 0, 210 / 297, 1],
  ['the same page on its side', 210, 297, 90, 297 / 210, 210 / 297],
  ['a slide', 1600, 900, 180, 16 / 9, 1],
  ['a slide turned upright', 1600, 900, 270, 9 / 16, 16 / 9],
  ['a till receipt, held to twice its width', 100, 500, 0, 1 / 2, 0.4],
  ['a panorama turned upright, held to the same', 500, 100, 90, 1 / 2, 2],
] as const)('gives %s the space it needs, and fills it', (_, width, height, rotation, shape, across) => {
  const found = fitted(width, height, rotation)
  expect(found.shape).toBeCloseTo(shape)
  expect(found.across).toBeCloseTo(across)
})

it.each([
  ['an upright page by its height', 210, 297, 0, 495, 700],
  ['the same page on its side by its width', 210, 297, 90, 636, 900],
  ['a slide by its width', 1600, 900, 180, 900, 506],
] as const)('fills a stage of 900 by 700 with %s', (_, width, height, rotation, across, down) => {
  const found = filling({ width: 900, height: 700 }, { width, height }, rotation)
  expect(Math.round(found.width)).toBe(across)
  expect(Math.round(found.height)).toBe(down)
})

it('draws as many dots as the screen shows, and no more than a phone allows', () => {
  expect(dotsAcross({ width: 500, height: 700 }, 2)).toBe(1000)
  const across = dotsAcross({ width: 2000, height: 3000 }, 3)
  expect(across * across * 1.5).toBeLessThanOrEqual(16_000_000)
  expect(across * across * 1.5).toBeGreaterThan(15_900_000)
})
