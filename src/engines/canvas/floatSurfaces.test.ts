// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { type Renderer, TexturePool, VERSION } from 'pixi.js'
import { poolHeld, renderInFormat } from './floatSurfaces'
import { formatOf, surfaceFormatOf, texelBytes, weightOf } from './surfaceFormat'

/**
 * The pool of passing textures every filter draws through, kept apart by format: Pixi's own, for
 * the whole window, in bytes — and a float picture's engine drawing its passes in floats. Pixi's
 * real pool, no GPU: a pooled texture is a source and its numbers until something draws it.
 */

/** A renderer whose drawing takes a texture of the pool and gives it back, as a filter does. */
function poolingRenderer() {
  const taken: string[] = []
  const renderer = {
    render: () => {
      const texture = TexturePool.getOptimalTexture(16, 16, 1, false)
      taken.push(texture.source.format)
      TexturePool.returnTexture(texture)
    },
  }
  return { taken, renderer }
}

describe('Pixi’s pool, reached into', () => {
  // Pinned: another Pixi may move what `poolHeld` checks; read it again before moving this.
  it('is the pool of Pixi 8.20.1, whose inside a float picture’s passes are kept apart in', () => {
    expect(VERSION).toBe('8.20.1')
    expect(poolHeld()).toBe(true)
  })

  it('refuses float pictures once its table is gone', () => {
    // `as`: the private table, taken away as a Pixi that renamed it would.
    const pool = TexturePool as unknown as { _texturePool: unknown }
    const table = pool._texturePool
    pool._texturePool = undefined
    try {
      expect(poolHeld()).toBe(false)
    } finally {
      pool._texturePool = table
    }
  })
})

describe('a float picture’s passes', () => {
  it('draw in textures of its floats, while the window’s pool stays in bytes', () => {
    const { taken, renderer } = poolingRenderer()
    // `as`: the engine asks of a renderer only its `render`, which this one is.
    renderInFormat(renderer as unknown as Renderer, 'rgba32float')

    renderer.render()
    const outside = TexturePool.getOptimalTexture(16, 16, 1, false)

    expect(taken).toEqual(['rgba32float'])
    expect(outside.source.format).toBe('bgra8unorm')
    TexturePool.returnTexture(outside)
  })

  it('give back a texture to the pool of its own format, whoever gives it back', () => {
    const { renderer } = poolingRenderer()
    let kept: ReturnType<typeof TexturePool.getOptimalTexture> | null = null
    renderer.render = () => {
      kept = TexturePool.getOptimalTexture(32, 32, 1, false)
    }
    // `as`: as above.
    renderInFormat(renderer as unknown as Renderer, 'rgba16float')
    renderer.render()
    if (!kept) throw new Error('nothing taken')
    // Given back outside its engine's drawing: it must not be handed to a picture of bytes.
    TexturePool.returnTexture(kept)

    const bytes = TexturePool.getOptimalTexture(32, 32, 1, false)
    expect(bytes).not.toBe(kept)
    expect(bytes.source.format).toBe('bgra8unorm')
    let again: unknown = null
    renderer.render = () => {
      again = TexturePool.getOptimalTexture(32, 32, 1, false)
    }
    // `as`: as above.
    renderInFormat(renderer as unknown as Renderer, 'rgba16float')
    renderer.render()
    expect(again).toBe(kept)
  })

  it('leave a picture of bytes drawing as it did', () => {
    const { taken, renderer } = poolingRenderer()
    const render = renderer.render
    // `as`: as above.
    renderInFormat(renderer as unknown as Renderer, 'bgra8unorm')

    renderer.render()
    expect(renderer.render).toBe(render)
    expect(taken).toEqual(['bgra8unorm'])
  })
})

describe('what a float picture weighs', () => {
  it('is two or four times a picture of bytes, texel by texel', () => {
    expect([surfaceFormatOf(undefined), surfaceFormatOf('half'), surfaceFormatOf('float')]).toEqual(
      ['bgra8unorm', 'rgba16float', 'rgba32float'],
    )
    expect(texelBytes('rgba16float')).toBe(2 * texelBytes('bgra8unorm'))
    expect(texelBytes('rgba32float')).toBe(4 * texelBytes('bgra8unorm'))
  })

  it('is read off a texture’s own format, bytes for any other', () => {
    const pooled = TexturePool.getOptimalTexture(4, 4, 1, false)
    expect(formatOf(pooled)).toBe('bgra8unorm')
    expect(weightOf(pooled)).toBe(4 * 4 * 4)
    TexturePool.returnTexture(pooled)
  })
})
