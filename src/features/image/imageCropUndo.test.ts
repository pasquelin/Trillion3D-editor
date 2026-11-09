// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import { canvasGpu } from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine, WALL } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { allLayers } from '@/engines/canvas/canvasState'
import { canvasEntryOf } from '@/stores/canvases'

/**
 * A picture's undo against the card's one budget (`cardBudget.ts`), as an agent drives it — the
 * actions on a real engine, against the Pixi double, at the largest picture there is, 2048². Every
 * step either gives its pixels back or says it cannot: none brings a layer back empty.
 */

const { act } = pictureOnEngine({ size: 2048 })

const sizeOf = () => {
  const state = canvasEntryOf(WALL)?.state
  return state && `${state.width}×${state.height}`
}

/** Whether a live sprite of the tree shows `texture`: a surface in the picture. */
const shown = (texture: object) =>
  canvasGpu().sprites.some(
    sprite => sprite.texture === texture && sprite.parent !== null && !sprite.destroyed,
  )

const layerIds = () => allLayers(canvasEntryOf(WALL)?.state.layers ?? []).map(layer => layer.id)

/** A picture of `count` layers: the one it opens with, and the rest added. */
async function layers(count: number): Promise<void> {
  for (let n = 1; n < count; n += 1) await act('image.addLayer', { name: `Layer ${n + 1}` })
}

describe('crops of a 2048² picture of five layers', () => {
  // One crop's copies are 80 MiB: six of them fit the budget, and each undo pours its own back.
  it('all come undone, each giving back the frame it cut', async () => {
    await layers(5)
    const sizes: (string | undefined)[] = []
    for (let crop = 1; crop <= 6; crop += 1) {
      sizes.push(sizeOf())
      await act('image.crop', { x: 32, y: 32, width: 2048 - crop * 128, height: 2048 - crop * 128 })
    }

    for (let crop = 6; crop >= 1; crop -= 1) {
      expect(await act('image.undo')).toMatchObject({ undone: true })
      expect(sizeOf()).toBe(sizes[crop - 1])
    }
  })
})

describe('a flatten of a 2048² picture undone', () => {
  // Held in a small pool of their own, sixteen of the twenty surfaces were let go, and the undo
  // gave those layers back empty, saying nothing.
  it('gives every one of twenty layers back the very surface it left with', async () => {
    await layers(20)
    const before = layerIds()
    // The surfaces the twenty layers are drawn on, the only pictures of that size shown.
    const surfaces = canvasGpu().textures.filter(texture => shown(texture))
    expect(surfaces).toHaveLength(20)

    await act('image.flatten')
    expect(surfaces.filter(texture => shown(texture))).toEqual([])
    expect(await act('image.undo')).toMatchObject({ undone: true })

    expect(layerIds()).toEqual(before)
    expect(surfaces.filter(texture => !texture.destroyed && shown(texture))).toHaveLength(20)
  })

  // Fifty layers flattened are past the budget: kept while the flatten is the newest step, let go
  // once a crop follows it — the undo of the crop works, and the history then stops honestly.
  it('stops the history at a flatten whose layers no longer fit, rather than empty them', async () => {
    await layers(50)
    const before = sizeOf()
    await act('image.flatten')
    await act('image.crop', { x: 0, y: 0, width: 1024, height: 1024 })

    expect(await act('image.undo')).toMatchObject({ undone: true })
    expect(sizeOf()).toBe(before)
    expect(await act('image.undo')).toMatchObject({ undone: false, stopped: expect.anything() })
    expect(layerIds()).toHaveLength(1)
  })
})
