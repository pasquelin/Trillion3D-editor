import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { World } from 'trillion3d'
import { createSkyboxContent, DEFAULT_SUN } from '@shared/domain/skybox'
import type { Engine } from '@/engine/loadEngine'
import { emptyLevel } from '@/model/factory'
import type { LevelSettings } from '@/model/level'
import { createLevelSky } from './levelSky'

/** What hangs, as the test holds it: the backdrop and its file are the engine's, tested apart. */
const held = vi.hoisted(() => ({
  made: [] as {
    loaded: (string | null)[]
    told: string[]
    settleGrade: boolean | undefined
    disposed: boolean
    cube: unknown
    intensity: number | null
    visible: boolean | null
    part: unknown
    onLight: () => void
    onBackdrop: () => void
    /** Called as it is disposed, before what it hung goes. */
    onDispose?: () => void
  }[],
  suns: [] as { applied: unknown[]; disposed: boolean }[],
  /** Whether a sun refuses what it is dressed in. */
  refuses: false,
}))

vi.mock('./hungPanorama', () => ({
  createHungPanorama: (
    _engine: unknown,
    options: {
      onLight: () => void
      onBackdrop: () => void
      watch?: (listen: (path: string) => void) => () => void
      settleGrade?: boolean
    },
  ) => {
    const one = {
      loaded: [] as (string | null)[],
      told: [] as string[],
      settleGrade: options.settleGrade,
      disposed: false,
      cube: null as unknown,
      intensity: null as number | null,
      visible: null as boolean | null,
      part: null as unknown,
      onLight: options.onLight,
      onBackdrop: options.onBackdrop,
      onDispose: undefined as (() => void) | undefined,
    }
    held.made.push(one)
    const stopWatching = options.watch?.(path => one.told.push(path))
    return {
      backdrop: {
        part: () => one.part,
        setIntensity: (value: number) => (one.intensity = value),
        setVisible: (value: boolean) => (one.visible = value),
      },
      load(wanted: string | null) {
        one.loaded.push(wanted)
        return true
      },
      grade: vi.fn(),
      cube: () => one.cube,
      settled: async () => undefined,
      dispose: () => {
        one.onDispose?.()
        stopWatching?.()
        one.disposed = true
        // What it hung goes with it, as the panorama's own does.
        one.part = null
        one.cube = null
      },
    }
  },
}))

vi.mock('./skySun', () => ({
  createSkySun: () => {
    const sun = { applied: [] as unknown[], disposed: false }
    held.suns.push(sun)
    return {
      apply: (value: unknown) => {
        if (held.refuses) throw new Error('sun refused')
        sun.applied.push(value)
      },
      dispose: () => (sun.disposed = true),
    }
  },
}))

const SKY = 'Skyboxes/Dusk.gltf'
const PICTURE = 'Images/dusk.png'
const CUBE = { size: 2, texels: new Float32Array(72) }

function setup(read: (path: string) => unknown = () => createSkyboxContent()) {
  const scene = { sky: null as unknown, background: null as unknown, add: vi.fn() }
  const frames: (() => void)[] = []
  const world = {
    scene,
    camera: { getWorldPosition: () => ({ x: 1, y: 2, z: 3 }) },
    invalidate: vi.fn(),
    beforeFrame: (hook: () => void) => {
      frames.push(hook)
      return () => frames.splice(frames.indexOf(hook), 1)
    },
  }
  const warn = vi.fn()
  const watchers: ((path: string) => void)[] = []
  const reads = vi.fn(async (path: string) => read(path))
  // `as`: the sky reads no more of the engine and the world than this while what hangs is mocked.
  const sky = createLevelSky(
    { math: { color: (value: string) => value } } as unknown as Engine,
    world as unknown as World,
    {
      assets: { url: async path => path, read: reads },
      warn,
      watch: listen => {
        watchers.push(listen)
        return () => watchers.splice(watchers.indexOf(listen), 1)
      },
    },
  )
  return { sky, scene, warn, watchers, frames, reads, world }
}

const settings = (patch: Partial<LevelSettings>): LevelSettings => ({
  ...emptyLevel('Main').settings,
  ...patch,
})

describe('a level’s sky', () => {
  beforeEach(() => {
    held.refuses = false
    held.made.length = 0
    held.suns.length = 0
  })
  afterEach(() => vi.restoreAllMocks())

  it('writes the parts and the background, and builds nothing, for a level hanging nothing', async () => {
    const { sky, scene, reads } = setup()
    sky.apply(settings({ sky: true, background: '#123456' }))
    await sky.settled()
    expect(scene.sky).toBe(true)
    expect(scene.background).toBe('#123456')
    expect(held.made).toEqual([])
    expect(reads).not.toHaveBeenCalled()
  })

  it('writes the sky once for a level that did not move: it rebuilds the module', async () => {
    const { sky, world } = setup()
    const level = settings({ sky: true })
    sky.apply(level)
    const written = world.invalidate.mock.calls.length
    sky.apply(level)
    expect(world.invalidate.mock.calls.length).toBe(written)
  })

  it('says what a view takes away: the Fog show flag', () => {
    const { sky, scene } = setup()
    sky.apply(settings({ sky: true }), { heightFog: false })
    expect(scene.sky).toEqual({ heightFog: false })
  })

  it('hangs a picture as it is, reading no document for it', async () => {
    const { sky, reads } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: { sun: false } }))
    await sky.settled()
    expect(reads).not.toHaveBeenCalled()
    expect(held.made[0].loaded).toEqual([PICTURE])
    expect(held.made[0].intensity).toBe(1)
    expect(held.made[0].visible).toBe(true)
    expect(held.suns[0].applied.at(-1)).toBeNull()
  })

  it('takes what a sky document says, and hangs the picture it names', async () => {
    const { sky } = setup(() => ({
      ...createSkyboxContent(),
      source: { path: PICTURE },
      environment: { intensity: 2, showBackground: false },
    }))
    sky.apply(settings({ skybox: SKY, sky: { sun: false } }))
    await sky.settled()
    expect(held.made[0].loaded).toEqual([PICTURE])
    expect(held.made[0].intensity).toBe(2)
    expect(held.made[0].visible).toBe(false)
    expect(held.suns[0].applied.at(-1)).toEqual(DEFAULT_SUN)
  })

  it('lets the module’s sun stand alone, and lights the document’s once it is off', async () => {
    const { sky } = setup()
    sky.apply(settings({ skybox: SKY, sky: true }))
    await sky.settled()
    expect(held.suns[0].applied.at(-1)).toBeNull()
    sky.apply(settings({ skybox: SKY, sky: { sun: false } }))
    expect(held.suns[0].applied.at(-1)).toEqual(DEFAULT_SUN)
  })

  it('gives the sky light the cube once it lands, and the level’s parts before', async () => {
    const { sky, scene } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: { heightFog: false } }))
    await sky.settled()
    expect(scene.sky).toEqual({ heightFog: false })

    held.made[0].cube = CUBE
    held.made[0].onLight()
    expect(scene.sky).toMatchObject({
      heightFog: false,
      skyLight: { sourceType: 'specifiedCubemap', cubemap: CUBE },
    })
  })

  it('logs a file it cannot read and leaves the level drawing', async () => {
    const { sky, scene, warn } = setup(() => {
      throw new Error('gone')
    })
    sky.apply(settings({ skybox: SKY, sky: true }))
    await sky.settled()
    expect(warn).toHaveBeenCalledOnce()
    expect(warn.mock.calls[0][0]).toContain(SKY)
    expect(held.made).toEqual([])
    expect(scene.sky).toBe(true)
  })

  it('reads again when the tab or the file of its sky moves, or its folder, and no other', async () => {
    const { sky, watchers, reads } = setup()
    sky.apply(settings({ skybox: SKY }))
    await sky.settled()
    expect(reads).toHaveBeenCalledTimes(1)
    watchers[0]('Skyboxes/Other.gltf')
    watchers[0]('Sky')
    expect(reads).toHaveBeenCalledTimes(1)
    watchers[0](SKY)
    await sky.settled()
    expect(reads).toHaveBeenCalledTimes(2)
    // A folder taken away is told by its own path.
    watchers[0]('Skyboxes')
    await sky.settled()
    expect(reads).toHaveBeenCalledTimes(3)
  })

  it('follows what an open tab says, live', async () => {
    let intensity = 1
    const { sky, watchers } = setup(() => ({
      ...createSkyboxContent(),
      environment: { intensity, showBackground: true },
    }))
    sky.apply(settings({ skybox: SKY }))
    await sky.settled()
    intensity = 3
    watchers[0](SKY)
    await sky.settled()
    expect(held.made).toHaveLength(1)
    expect(held.made[0].intensity).toBe(3)
  })

  it('hands what hangs the files it hears, and a grade that waits for the hand', async () => {
    const { sky, watchers } = setup()
    sky.apply(settings({ skybox: PICTURE }))
    await sky.settled()
    for (const listen of watchers) listen(PICTURE)
    expect(held.made[0].told).toEqual([PICTURE])
    expect(held.made[0].settleGrade).toBe(true)
  })

  it('lets everything go when the setting empties, and writes the parts back', async () => {
    const { sky, scene } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: { sun: false } }))
    await sky.settled()
    held.made[0].cube = CUBE
    held.made[0].onLight()

    sky.apply(settings({ skybox: null, sky: { sun: false } }))
    await sky.settled()
    expect(held.made[0].disposed).toBe(true)
    expect(held.suns[0].disposed).toBe(true)
    expect(scene.sky).toEqual({ sun: false })
  })

  it('writes what hangs as the module’s backdrop, the module on for it alone', async () => {
    const { sky, scene } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: false }))
    await sky.settled()
    const part = { map: {}, intensity: 1, rotation: -90, visible: true }
    held.made[0].part = part
    held.made[0].onBackdrop()
    expect(scene.sky).toEqual({
      atmosphere: false,
      sun: false,
      skyLight: false,
      heightFog: false,
      clouds: false,
      backdrop: part,
    })

    held.made[0].part = null
    held.made[0].onBackdrop()
    expect(scene.sky).toBe(false)
  })

  it('takes its picture and its cube off the sky as it goes: the world may outlive it', async () => {
    const { sky, scene } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: { sun: false } }))
    await sky.settled()
    held.made[0].cube = CUBE
    held.made[0].part = { map: {}, intensity: 1, rotation: -90, visible: true }
    held.made[0].onLight()
    expect(scene.sky).toHaveProperty('backdrop')

    sky.dispose()
    expect(scene.sky).toEqual({ sun: false })
  })

  it('writes its sky bare before what it hung goes: the sky never names a texture freed', async () => {
    const { sky, scene } = setup()
    sky.apply(settings({ skybox: PICTURE, sky: { sun: false } }))
    await sky.settled()
    held.made[0].cube = CUBE
    held.made[0].part = { map: {}, intensity: 1, rotation: -90, visible: true }
    held.made[0].onLight()
    let worn: unknown = null
    held.made[0].onDispose = () => (worn = scene.sky)

    sky.dispose()
    expect(worn).toEqual({ sun: false })
  })

  it('swaps one file for another without building it all again', async () => {
    const { sky } = setup()
    sky.apply(settings({ skybox: PICTURE }))
    await sky.settled()
    sky.apply(settings({ skybox: 'Images/noon.png' }))
    await sky.settled()
    expect(held.made).toHaveLength(1)
    expect(held.made[0].loaded).toEqual([PICTURE, 'Images/noon.png'])
  })

  it('lets go on dispose, and a read landing after it lands nowhere', async () => {
    const { sky, watchers } = setup()
    sky.apply(settings({ skybox: PICTURE }))
    await sky.settled()
    sky.apply(settings({ skybox: SKY }))
    sky.dispose()
    await sky.settled()
    expect(held.made[0].disposed).toBe(true)
    expect(held.suns[0].disposed).toBe(true)
    expect(watchers).toEqual([])
  })

  it('builds nothing when the world went while what hangs was being fetched', async () => {
    const { sky } = setup()
    sky.apply(settings({ skybox: PICTURE }))
    sky.dispose()
    await sky.settled()
    expect(held.made.every(one => one.disposed)).toBe(true)
  })

  it('says why a sky could not be hung, and settles all the same', async () => {
    const { sky, warn } = setup()
    held.refuses = true
    sky.apply(settings({ skybox: SKY }))
    await sky.settled()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('sun refused'))
  })
})
