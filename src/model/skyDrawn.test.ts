import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { Engine } from '@/engine/loadEngine'
import { createLevelSky } from '@/runtime/sky/levelSky'
import { emptyLevel } from './factory'
import type { Sky } from './level'
import { skyAsDrawn } from './skyDrawn'

describe('the sky as it is drawn', () => {
  it('takes the clouds out while the atmosphere is off', () => {
    expect(skyAsDrawn({ atmosphere: false, sun: true, clouds: { thicknessKm: 3 } })).toEqual({
      atmosphere: false,
      sun: true,
      clouds: false,
    })
  })

  it('leaves the clouds to a sky with its atmosphere', () => {
    const sky: Sky = { atmosphere: {}, clouds: { thicknessKm: 3 } }
    expect(skyAsDrawn(sky)).toBe(sky)
  })

  it('leaves a part nobody named: an unnamed atmosphere is on', () => {
    const sky: Sky = { clouds: true }
    expect(skyAsDrawn(sky)).toBe(sky)
  })

  it('leaves a sky said in one word', () => {
    expect(skyAsDrawn(true)).toBe(true)
    expect(skyAsDrawn(false)).toBe(false)
  })

  it('is what reaches the engine, in the editor and in a game', () => {
    const scene: { sky: unknown; background: unknown } = { sky: null, background: null }
    // `as`: writing a sky and a background reads no more of the engine and the world than this.
    const engine = { math: { color: (value: string) => value } } as unknown as Engine
    const world = { scene, invalidate: () => undefined } as unknown as World
    const sky = createLevelSky(engine, world, { warn: () => undefined } as unknown as Parameters<
      typeof createLevelSky
    >[2])

    sky.apply({ ...emptyLevel('Main').settings, sky: { atmosphere: false, clouds: true } })

    expect(scene.sky).toEqual({ atmosphere: false, clouds: false })
  })
})
