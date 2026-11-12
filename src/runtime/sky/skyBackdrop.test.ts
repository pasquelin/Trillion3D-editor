import { describe, expect, it, vi } from 'vitest'
import type { Texture } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createSkyBackdrop, createSkyWrites, type BackdropPart } from './skyBackdrop'
import type { PanoramaSource } from './panoramaSource'
import { testEngine } from '@/testing/engine-fixtures'

// The engine's texture, reduced to its identity: the writes compare it, never read it.
const picture = {} as Texture
const part = (rotation: number): BackdropPart => ({
  map: picture,
  intensity: 1,
  rotation,
  visible: true,
})

describe('the writes of a sky', () => {
  it('write once for changes made together, and only what moved', () => {
    const cube = {}
    let rotation = 0
    const written = vi.fn()
    const writes = createSkyWrites(() => {
      if (writes.due({ intensity: 1 }, cube, part(rotation))) written(rotation)
    })

    writes.request()
    writes.request()
    writes.together(() => {
      rotation = 10
      writes.request()
      rotation = 20
      writes.request()
    })

    expect(written.mock.calls).toEqual([[0], [20]])
  })

  it('write what moved before a change that threw', () => {
    let rotation = 0
    const written = vi.fn()
    const writes = createSkyWrites(() => {
      if (writes.due(null, null, part(rotation))) written(rotation)
    })
    writes.request()
    expect(() =>
      writes.together(() => {
        rotation = 5
        throw new RangeError('a sun field')
      }),
    ).toThrow(RangeError)
    expect(written.mock.calls).toEqual([[0], [5]])
  })

  it('write again for another cube of the same numbers, and after forgetting', () => {
    let cube = {}
    const written = vi.fn()
    const writes = createSkyWrites(() => {
      if (writes.due(null, cube, null)) written()
    })
    writes.request()
    cube = {}
    writes.request()
    writes.forget()
    writes.request()
    expect(written).toHaveBeenCalledTimes(3)
  })
})

describe('the backdrop of a picture of range', () => {
  const rangeSource = (value: number, width = 2): PanoramaSource => ({
    kind: 'picture',
    image: { width, height: 1, pixels: new Float32Array(width * 4).fill(value) },
    release: () => undefined,
  })

  function setup() {
    const made: {
      pixels: Float32Array
      format: unknown
      flipY: boolean
      needsUpdate: boolean
      disposed: boolean
    }[] = []
    const engine = {
      texture: {
        data: (pixels: Float32Array, _width: number, _height: number, format: unknown) => {
          const texture = {
            pixels,
            format,
            // As the engine makes a data texture: read unturned.
            flipY: false,
            needsUpdate: false,
            disposed: false,
            dispose: () => void (texture.disposed = true),
          }
          made.push(texture)
          return texture
        },
      },
    }
    const onChange = vi.fn()
    // `as`: the backdrop reads only `texture.data` of the engine while a picture of range hangs.
    const backdrop = createSkyBackdrop(engine as unknown as Engine, { onFrame: () => {}, onChange })
    return { backdrop, made, onChange }
  }

  // What the stand-in below copies, and the turn the backdrop gives depends on: the engine's own.
  it('is handed a data texture the engine reads unturned', () => {
    expect(testEngine.texture.data(new Float32Array(4), 1, 1, 'rgba32f').flipY).toBe(false)
  })

  it('hands the engine float texels past white, with no canvas between', () => {
    const { backdrop, made } = setup()
    backdrop.hang(rangeSource(4))
    expect(made).toHaveLength(1)
    expect(made[0].format).toBe('rgba32f')
    // Turned as the canvas backdrop is: the picture's top row is the sky's top.
    expect(made[0].flipY).toBe(true)
    expect(Array.from(made[0].pixels.slice(0, 4))).toEqual([4, 4, 4, 1])
    expect(backdrop.part()?.map).toBe(made[0])
  })

  it('writes a retouch in place for a picture of the same size, and builds anew for another', () => {
    const { backdrop, made } = setup()
    backdrop.hang(rangeSource(2))
    made[0].needsUpdate = false
    backdrop.hang(rangeSource(8))
    expect(made).toHaveLength(1)
    expect(made[0].needsUpdate).toBe(true)
    expect(made[0].pixels[0]).toBe(8)

    backdrop.hang(rangeSource(1, 1))
    expect(made).toHaveLength(2)
    expect(made[0].disposed).toBe(true)
  })

  it('lets the texels go with the backdrop', () => {
    const { backdrop, made } = setup()
    backdrop.hang(rangeSource(2))
    backdrop.dispose()
    expect(made[0].disposed).toBe(true)
  })
})
