import { describe, expect, it } from 'vitest'
import { WATER_DENSITY } from '#engine/packages/sdk-core/src/physics/engine.ts'
import { WaterSurface } from '#engine/packages/sdk-core/src/fluids/waterSurface.ts'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, ActorOf } from '@/model/level'
import { WATER_DEFAULTS, WATER_PRESET_NAMES, WATER_PRESETS, type WaterActor } from '@/model/water'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createLevelSync } from './levelSync'

/** The Water on the engine's own nodes: what the actor's fields become, no GPU needed. */

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

type WaterMesh = ReturnType<typeof engine.object.mesh>
type ExclusionNode = ReturnType<typeof engine.object.waterExclusion>

function water(id: string, fields: Partial<WaterActor> = {}): WaterActor {
  const actor = createActor('water')
  if (actor.kind !== 'water') throw new Error('not a water')
  return { ...actor, ...fields, id }
}

function exclusion(fields: Partial<ActorOf<'waterExclusion'>>): Actor {
  const actor = createActor('waterExclusion')
  if (actor.kind !== 'waterExclusion') throw new Error('not an exclusion')
  return { ...actor, ...fields, id: 'box' }
}

/** The world's physics, which makes the surface of a water as the engine's does: with its class. */
function shown() {
  const root = engine.object.group()
  let spec: ConstructorParameters<typeof WaterSurface>[0] | null = null
  let surface: WaterSurface | null = null
  let sets = 0
  const physics = {
    get water() {
      return spec
    },
    set water(next) {
      sets++
      spec = next
      surface = next && new WaterSurface(next)
    },
    get waterSurface() {
      return surface
    },
  }
  // `as`: the two members of the physics the link reads.
  const world = { ...NO_WORLD, physics } as unknown as typeof NO_WORLD
  const sync = createLevelSync(engine, NO_MODELS, root, NO_ASSETS, { editor: true, world })
  return {
    physics,
    sets: () => sets,
    draw: (...actors: Actor[]) => sync.sync({ ...emptyLevel('Lake'), actors }),
    clear: () => sync.clear(),
    mesh: (id: string) => sync.objectOf(id) as WaterMesh, // what a water's build made
    box: () => sync.objectOf('box') as ExclusionNode, // what an exclusion's build made
  }
}

describe('a Water', () => {
  it('floats bodies at its height, its waves carrying the surface drawn', () => {
    const scene = shown()
    scene.draw(water('lake'))
    expect(scene.physics.water).toMatchObject({ level: 1, density: WATER_DEFAULTS.density })
    expect(scene.mesh('lake').waves).toBe(scene.physics.waterSurface)
    expect(scene.mesh('lake').waterBody).toMatchObject({ underwaterPostProcess: true })
  })

  it('has the density the engine gives a water', () => {
    expect(WATER_DEFAULTS.density).toBe(WATER_DENSITY)
  })

  it('takes every preset: the engine refuses none of their waves', () => {
    const scene = shown()
    for (const name of WATER_PRESET_NAMES)
      expect(() => scene.draw(water('lake', WATER_PRESETS[name].look))).not.toThrow()
  })

  it('keeps its mesh and its waves while only its look changes', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const [mesh, geometry] = [scene.mesh('lake'), scene.mesh('lake').geometry]
    scene.draw(water('lake', { tint: '#123456' }))
    expect(scene.mesh('lake')).toBe(mesh)
    expect(mesh.geometry).toBe(geometry)
    expect(scene.sets()).toBe(1)
    scene.draw(water('lake', { width: 40 }))
    expect(scene.mesh('lake')).toBe(mesh)
    expect(mesh.geometry).not.toBe(geometry)
  })

  it('at another height stays flat, as the world holds one water', () => {
    const scene = shown()
    const high = water('pool')
    high.transform = { ...high.transform, position: [0, 4, 0] }
    scene.draw(water('lake'), high)
    expect(scene.mesh('lake').waves).toBe(scene.physics.waterSurface)
    expect(scene.mesh('pool').waves).toBeNull()
  })

  it('leaves the physics with the last water, and with the scene', () => {
    const scene = shown()
    scene.draw(water('lake'))
    scene.draw()
    expect(scene.physics.water).toBeNull()
    scene.draw(water('lake'))
    scene.clear()
    expect(scene.physics.water).toBeNull()
  })
})

it('hands a Water Exclusion the waters it names, and their mode', () => {
  const scene = shown()
  scene.draw(water('lake'), exclusion({ mode: 'onlyListed', waters: ['lake', 'gone'] }))
  expect(scene.box().mode).toBe('onlyListed')
  expect(scene.box().bodies).toEqual([scene.mesh('lake')])
})
