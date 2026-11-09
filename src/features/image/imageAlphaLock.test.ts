// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import {
  blendsWritten,
  reworkShown,
  texturesFromHere,
} from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { KEEPING_ALPHA, REPLACING } from '@/engines/canvas/strokeBlends'

/**
 * The transparency lock as an agent meets it: the actions drive a real engine — against the Pixi
 * double — and every write they ask for on a locked layer keeps each alpha: laid atop, or, for the
 * blur, worked out so by its last pass and laid in place.
 */

const { act } = pictureOnEngine({ size: 64 })

describe('an agent painting a layer whose transparency is locked', () => {
  it('keeps each pixel’s alpha through a stroke, a fill and a blur', async () => {
    await act('image.setLayer', { locked: { alpha: true } })
    const asks: [string, Record<string, unknown>, string][] = [
      ['image.paintStroke', { points: [{ x: 20, y: 20 }] }, KEEPING_ALPHA],
      ['image.fill', { color: '#00ff00' }, KEEPING_ALPHA],
      ['image.blurStroke', { points: [{ x: 20, y: 20 }] }, REPLACING],
    ]

    for (const [name, input, blend] of asks) {
      texturesFromHere()
      await act(name, input)
      // Each write keeps the alpha each pixel had, in the write itself.
      const blends = blendsWritten()
      expect(blends.length).toBeGreaterThan(0)
      expect(new Set(blends)).toEqual(new Set([blend]))
    }
    // The blur's last pass lays the straight colour at the old alpha.
    // `as`: the double's filters are the plain objects `Filter.from` built, holding what was written.
    const last = reworkShown()?.filters.at(-1) as
      { resources: { weighUniforms?: { uniforms: { uStraight: number } } } } | undefined
    expect(last?.resources.weighUniforms?.uniforms.uStraight).toBe(1)
  })
})
