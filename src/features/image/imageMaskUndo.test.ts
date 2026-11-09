// @vitest-environment jsdom
import '@/testing/setup-fixtures'
// First: it doubles Pixi before the actions below pull the engine in.
import { canvasGpu, texturesFromHere } from '@/engines/canvas/canvasEngineTest-fixtures'
import { pictureOnEngine, WALL } from './pictureOnEngine-fixtures'
import { describe, expect, it } from 'vitest'
import { canvasEntryOf } from '@/stores/canvases'

/**
 * A mask through the edits that take its layer out of the stack and the ⌘Z that brings it back,
 * as an agent drives them — the actions on a real engine, against the Pixi double. Dropped with
 * its layer, the mask came back white: what it hid showed again, and applying it baked nothing.
 */

const { act } = pictureOnEngine()

/** A layer `top` over the picture, given a mask: the texture built for that mask. */
async function maskedTop() {
  await act('image.addLayer', { name: 'top' })
  const textures = texturesFromHere()
  await act('image.addMask', { fill: 'hide' })
  const mask = textures.find(texture => texture.width === 32 && texture.height === 32)
  if (!mask) throw new Error('no mask built')
  return mask
}

/** Whether a live sprite in the tree shows `texture`: the surface is in the picture. */
const shown = (texture: object) =>
  canvasGpu().sprites.some(
    sprite => sprite.texture === texture && sprite.parent !== null && !sprite.destroyed,
  )

describe('a mask whose layer leaves the stack', () => {
  it.each([
    ['image.flatten', {}],
    ['image.mergeDown', {}],
    ['image.removeLayer', {}],
  ])('comes back with its own pixels when %s is undone', async (name, input) => {
    const mask = await maskedTop()

    await act(name, input)
    const gone = !shown(mask)
    await act('image.undo')

    expect(gone).toBe(true)
    expect(mask.destroyed).toBe(false)
    expect(shown(mask)).toBe(true)
  })
})

/** The texture a node draws, by id: a built texture carries its own, a view of one its source's. */
function shownBy(node: { texture?: unknown }): number | null {
  // `as`: the double's sprites keep what they draw — a built texture, or a view of one.
  const texture = node.texture as { id?: number; source?: { id?: number } } | null | undefined
  return texture?.id ?? texture?.source?.id ?? null
}

/** The textures each pass copied the texture built `id`-th into, handed alone as a copy is. */
const copiesOf = (id: number): number[] =>
  canvasGpu()
    .passes.filter(pass => pass.target !== id && shownBy(pass.container) === id)
    .map(pass => pass.target)

/** Whether a live sprite of the tree shows the texture built `id`-th. */
const shownId = (id: number): boolean =>
  canvasGpu().sprites.some(
    sprite => shownBy(sprite) === id && sprite.parent !== null && !sprite.destroyed,
  )

describe('a mask on the layer a merge draws into', () => {
  // The merged layer keeps no mask; one that leaves while its layer stays is let go, and ⌘Z
  // brought it back white: what it hid showed again.
  it('comes back with its own pixels at ⌘Z, and the merge again at ⇧⌘Z', async () => {
    const mask = await maskedTop()
    await act('image.addLayer', { name: 'ink' })
    const merged = async () => {
      texturesFromHere()
      await act('image.mergeDown')
      return canvasEntryOf(WALL)?.state.layers.map(layer => layer.id)
    }
    const first = await merged()
    const kept = copiesOf(mask.id)
    expect(kept).toHaveLength(1)

    texturesFromHere()
    await act('image.undo')
    const [copy] = kept
    if (copy === undefined) throw new Error('nothing kept')
    const pouredInto = copiesOf(copy)
    expect(pouredInto).toHaveLength(1)
    const back = pouredInto[0] ?? -1
    expect(shownId(back)).toBe(true)

    texturesFromHere()
    await act('image.redo')
    expect(canvasEntryOf(WALL)?.state.layers.map(layer => layer.id)).toEqual(first)
    expect(copiesOf(back)).toHaveLength(1)
  })
})
