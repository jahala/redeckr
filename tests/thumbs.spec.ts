import { expect, it } from 'vitest'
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
