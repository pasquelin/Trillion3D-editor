// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import { texturesFromHere } from './canvasEngineTest-fixtures'
// After the fixtures, which double Pixi before the spares pull it in.
import { textureIn } from './surfaceFormat'
import { TextureSpares } from './textureSpares'

/** The pool against the Pixi double: what it keeps, hands back and lets go. */

const SMALL = { width: 16, height: 16 }
/** A texture of bytes, 16² — a kibibyte. */
const KIB = 16 * 16 * 4

describe('the spare textures', () => {
  it('hands back one of the size and format asked, and makes one of another', () => {
    const textures = texturesFromHere()
    const spares = new TextureSpares()
    const given = textureIn(SMALL, 'bgra8unorm')
    spares.give(given)

    expect(spares.take(SMALL, 'rgba16float')).not.toBe(given)
    expect(spares.take(SMALL)).toBe(given)
    expect(textures).toHaveLength(2)
  })

  it('lets the oldest go past its room', () => {
    const textures = texturesFromHere()
    const spares = new TextureSpares(2 * KIB)
    for (let made = 0; made < 3; made += 1) spares.give(textureIn(SMALL, 'bgra8unorm'))

    expect(textures.map(texture => texture.destroyed)).toEqual([true, false, false])
  })

  // Evicting every spare first would empty the pool for nothing it could keep.
  it('lets a texture heavier than its whole room go alone, the spares kept', () => {
    const textures = texturesFromHere()
    const spares = new TextureSpares(2 * KIB)
    spares.give(textureIn(SMALL, 'bgra8unorm'))
    spares.give(textureIn({ width: 64, height: 64 }, 'bgra8unorm'))

    expect(textures.map(texture => texture.destroyed)).toEqual([false, true])
    expect(spares.take(SMALL)).toBe(textures[0])
  })
})
