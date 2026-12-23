import { describe, expect, it, vi } from 'vitest'
import type { Object3D, World } from 'trillion3d'
import schema from '../../public/engine/schema.json'
import type { Engine } from '@/engine/loadEngine'
import { foliageType } from '@/features/foliage/foliageDefaults'
import type { FoliageInstances } from '@/model/foliage'
import { createCellEdit } from '@/model/foliageInstances'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import {
  ALL_DRAWN,
  createFoliageSurface,
  drawnShare,
  shareAt,
  spreadIndex,
  type DrawnSet,
  type FoliageDensity,
} from './foliageSurface'

/** What each Foliage quality level writes of the foliage family, as the engine's table says. */
const LEVEL_WRITES = schema.quality.levelWrites.foliage

/**
 * The foliage family as the engine resolves it while the Foliage group follows the preset: its
 * defaults, what the preset's level writes over them, and a project's or a scene's values over
 * that.
 */
const foliageAt = (
  presetLevel: keyof typeof LEVEL_WRITES,
  values: Partial<World['foliage']> = {},
): FoliageDensity => ({
  foliageDensityScale: 1,
  grassDensityScale: 1,
  ...LEVEL_WRITES[presetLevel],
  ...values,
})

/** An engine node as far as the surface touches it: shown or not, posed, held, destroyed. */
function node(): Object3D {
  const vector = { set: () => {} }
  const fake = {
    name: '',
    visible: true,
    position: vector,
    rotation: vector,
    scale: vector,
    add: () => {},
    destroy: () => {},
  }
  // The surface reads and writes no more of a node than these.
  return fake as unknown as Object3D
}

/** `count` instances in the cell at the origin, the eye's. */
function oneCell(count: number): FoliageInstances {
  const edit = createCellEdit({ chunks: [] })
  for (let at = 0; at < count; at++) {
    const [x, z] = [(at % 10) * 3, Math.floor(at / 10) * 3]
    edit.add({ x, y: 0, z, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 })
  }
  return { chunks: edit.chunks() }
}

/** A surface drawing 100 scalable foliage instances and 50 scalable grass ones, by `world`. */
function surfaceIn(world: { foliage: FoliageDensity }) {
  const surface = createFoliageSurface(node(), {
    // Only its groups are asked of it.
    engine: { object: { group: node } } as unknown as Engine,
    scene: { load: async () => node() },
    assets: NO_ASSETS,
    eye: () => ({ x: 16, y: 0, z: 16 }),
    onChange: () => {},
    warn: () => {},
    density: () => world.foliage,
  })
  surface.sync({
    types: [
      foliageType({
        id: 'fern',
        mesh: 'Models/Fern/manifest.json',
        instance: { enableDensityScaling: true },
        instances: oneCell(100),
      }),
    ],
    volumes: [],
  })
  surface.draw('grass', [
    {
      id: 'grass:meadow:0',
      name: 'Meadow',
      mesh: 'Models/Blade/manifest.json',
      enabled: true,
      cullDistance: { min: 0, max: 0 },
      instances: oneCell(50),
      densityScaling: 'grassDensityScale',
    },
  ])
  return surface
}

/** How many copies the surface shows once the placements it asked for have loaded. */
async function drawn(surface: ReturnType<typeof surfaceIn>, expected: number) {
  surface.frame()
  await vi.waitFor(() => expect(surface.stats().visible).toBe(expected))
}

describe('the density scaling by quality', () => {
  it('draws the share the Foliage quality level writes, of the foliage and of the grass', async () => {
    const world = { foliage: foliageAt('max') }
    const surface = surfaceIn(world)
    await drawn(surface, 150)
    world.foliage = foliageAt('balanced')
    await drawn(surface, 40 + 20)
    world.foliage = foliageAt('fine')
    await drawn(surface, 80 + 40)
    world.foliage = foliageAt('smooth')
    await drawn(surface, 0)
    surface.dispose()
  })

  it('draws the share a project or a scene sets over the preset’s, each kind its own field', async () => {
    const world = { foliage: foliageAt('balanced', { foliageDensityScale: 0.5 }) }
    const surface = surfaceIn(world)
    await drawn(surface, 50 + 20)
    world.foliage = foliageAt('balanced', { grassDensityScale: 0.2 })
    await drawn(surface, 40 + 10)
    // Over 1, the grass field grows it denser (`grassField`): the surface draws all it is given.
    world.foliage = foliageAt('balanced', { grassDensityScale: 3 })
    await drawn(surface, 40 + 50)
    surface.dispose()
  })

  it('thins only the sets that ask for it, by their own field, after their cull distances', () => {
    const near = { enabled: true, cullDistance: { min: 20, max: 40 } }
    const density = foliageAt('max', { foliageDensityScale: 0.4, grassDensityScale: 0.8 })
    const foliage: Pick<DrawnSet, 'enabled' | 'cullDistance' | 'densityScaling'> = {
      ...near,
      densityScaling: 'foliageDensityScale',
    }
    expect(drawnShare(near, 30, density)).toBeCloseTo(0.5)
    expect(drawnShare(foliage, 30, density)).toBeCloseTo(0.2)
    expect(drawnShare({ ...near, densityScaling: 'grassDensityScale' }, 30, density)).toBeCloseTo(
      0.4,
    )
    expect(drawnShare(foliage, 10, foliageAt('smooth'))).toBe(0)
    expect(drawnShare({ ...near, enabled: false }, 10, ALL_DRAWN)).toBe(0)
  })
})

describe('the share of a cell drawn at a distance', () => {
  it('draws all before Start, thins to none at End, and never culls at 0', () => {
    expect(shareAt(10, 20, 40)).toBe(1)
    expect(shareAt(30, 20, 40)).toBeCloseTo(0.5)
    expect(shareAt(40, 20, 40)).toBe(0)
    expect(shareAt(5000, 0, 0)).toBe(1)
  })
})

describe('the order a cell’s models draw its instances in', () => {
  it('draws each instance once, the first ones spread over the whole cell', () => {
    for (const count of [1, 2, 99, 1000, 7919 * 2]) {
      const order = Array.from({ length: count }, (_, index) => spreadIndex(index, count))
      expect(new Set(order).size).toBe(count)
    }
    // A cell in rows thinned to a quarter keeps instances from all of it, not its first rows.
    const quarter = Array.from({ length: 250 }, (_, index) => spreadIndex(index, 1000))
    expect(quarter.filter(at => at >= 750).length).toBeGreaterThan(40)
  })
})

describe('the shadows of the grass copies', () => {
  /** A copy of a model: its root and one mesh under it, each telling whether it casts. */
  function copy() {
    const parts = [{ castShadow: true }, { castShadow: true }]
    const made = Object.assign(node(), {
      parts,
      traverse: (visit: (one: { castShadow: boolean }) => void) => parts.forEach(visit),
    })
    return made
  }

  it('takes the shadows off every copy of a variety that casts none, and gives them back', async () => {
    const made: ReturnType<typeof copy>[] = []
    const surface = createFoliageSurface(node(), {
      // Only its groups are asked of it.
      engine: { object: { group: node } } as unknown as Engine,
      scene: {
        load: async () => {
          const one = copy()
          made.push(one)
          return one
        },
      },
      assets: NO_ASSETS,
      eye: () => ({ x: 16, y: 0, z: 16 }),
      onChange: () => {},
      warn: () => {},
    })
    const set = (castShadow: boolean): DrawnSet => ({
      id: 'grass:meadow:0',
      name: 'Meadow',
      mesh: 'Models/Blade/manifest.json',
      enabled: true,
      cullDistance: { min: 0, max: 0 },
      instances: oneCell(3),
      castShadow,
    })
    surface.draw('grass', [set(false)])
    surface.frame()
    await vi.waitFor(() => expect(surface.stats().visible).toBe(3))
    expect(made.flatMap(one => one.parts.map(part => part.castShadow))).toEqual(
      Array(6).fill(false),
    )
    // Cast again: copies made anew, each as its model says.
    surface.draw('grass', [set(true)])
    surface.frame()
    await vi.waitFor(() => expect(made).toHaveLength(6))
    expect(made.slice(3).every(one => one.parts.every(part => part.castShadow))).toBe(true)
    surface.dispose()
  })
})

it('says why a cell could not be posed', async () => {
  const warn = vi.fn()
  const surface = createFoliageSurface(node(), {
    // Only its groups are asked of it.
    engine: { object: { group: node } } as unknown as Engine,
    // `as`: a placement that refuses its pose.
    scene: { load: async () => ({ ...node(), position: null }) as unknown as Object3D },
    assets: NO_ASSETS,
    eye: () => ({ x: 16, y: 0, z: 16 }),
    onChange: () => {},
    warn,
  })
  surface.sync({
    types: [foliageType({ id: 'fern', mesh: 'Models/Fern/manifest.json', instances: oneCell(1) })],
    volumes: [],
  })
  await vi.waitFor(() => expect(warn).toHaveBeenCalledWith(expect.stringContaining('Fern')))
})
