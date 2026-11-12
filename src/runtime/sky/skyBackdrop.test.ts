import { describe, expect, it, vi } from 'vitest'
import type { Texture } from 'trillion3d'
import { createSkyWrites, type BackdropPart } from './skyBackdrop'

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
