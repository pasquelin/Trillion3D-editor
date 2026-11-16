import { describe, expect, it, vi } from 'vitest'
import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { foliageType, grassType } from '@/features/foliage/foliageDefaults'
import { emptyLevel } from '@/model/factory'
import { createCellEdit } from '@/model/foliageInstances'
import type { Level } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { parsedProject } from '@/testing/project-fixtures'
import { createFoliageSurface } from './foliageSurface'
import { playedLevel } from './gameSettings'

/**
 * A game's placed foliage under its project's word on the foliage — play in the editor and the
 * exported game alike (`playedLevel`): switched off, no model of it is asked of the engine; the
 * scene keeps every type and instance, and the terrain's grass.
 */

const PINE = 'Models/Pine/native/full/manifest.json'

/** An engine node as far as the surface touches it. */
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
  // as: the surface reads and writes no more of a node than these.
  return fake as unknown as Object3D
}

/** A scene with ten pines placed round the origin, and grass on the terrains' paint. */
function planted(): Level {
  const cells = createCellEdit({ chunks: [] })
  for (let at = 0; at < 10; at++)
    cells.add({ x: at, y: 0, z: 0, rx: 0, ry: 0, rz: 0, sx: 1, sy: 1, sz: 1, offset: 0, tag: 0 })
  const pine = foliageType({ id: 'pine', mesh: PINE, instances: { chunks: cells.chunks() } })
  return {
    ...emptyLevel('Main'),
    foliage: { types: [pine], volumes: [], grass: [grassType({ id: 'g' })] },
  }
}

/** A game's foliage, drawn as the session draws it, and the models it asks the engine for. */
function drawn(level: Level) {
  const load = vi.fn(async () => node())
  const surface = createFoliageSurface(node(), {
    // as: only its groups are asked of it.
    engine: { object: { group: node } } as unknown as Engine,
    scene: { load },
    assets: NO_ASSETS,
    eye: () => ({ x: 0, y: 0, z: 0 }),
    onChange: () => {},
    warn: () => {},
  })
  surface.sync(level.foliage)
  surface.frame()
  return { surface, load }
}

describe('a game’s placed foliage while the project switches the foliage off', () => {
  it('asks the engine for none of its models, the scene keeping every instance', async () => {
    const level = planted()
    const played = playedLevel(parsedProject({ foliage: false }), level)
    const { surface, load } = drawn(played)
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(load).not.toHaveBeenCalled()
    expect(surface.stats().placements).toBe(0)
    // Played as a scene without any; the scene keeps its pines, and the grass is played.
    expect(played.foliage?.types).toEqual([])
    expect(played.foliage?.grass).toHaveLength(1)
    expect(level.foliage?.types[0]?.instances.chunks).toHaveLength(1)
  })

  it('draws it once the project leaves the foliage on', async () => {
    const { load } = drawn(playedLevel(parsedProject({ terrain: false }), planted()))

    await vi.waitFor(() => expect(load).toHaveBeenCalled())
  })
})
