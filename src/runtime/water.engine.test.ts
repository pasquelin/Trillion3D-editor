import { describe, expect, it, vi } from 'vitest'
import { WATER_DENSITY } from '#engine/packages/sdk-core/src/physics/engine.ts'
import { WaterSurface } from '#engine/packages/sdk-core/src/fluids/waterSurface.ts'
import { createActor, emptyLevel } from '@/model/factory'
import * as hierarchy from '@/model/hierarchy'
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
    root,
    physics,
    sets: () => sets,
    draw: (...actors: Actor[]) => sync.sync({ ...emptyLevel('Lake'), actors }),
    follow: () => sync.followWaters(),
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

  it('keeps its waves on the pivot that moves several actors, beside the scene root', () => {
    const scene = shown()
    const [view, pivot] = [engine.object.group(), engine.object.group()]
    view.add(scene.root)
    view.add(pivot)
    scene.draw(water('lake'))
    pivot.attach(scene.mesh('lake'))
    scene.follow()
    expect(scene.physics.water?.level).toBe(1)
    expect(scene.mesh('lake').waves).toBe(scene.physics.waterSurface)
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

describe('a Water a script moves', () => {
  it('has the bodies float where it is now, and sets nothing while it stays', () => {
    const scene = shown()
    scene.draw(water('lake'))
    scene.follow()
    expect(scene.sets()).toBe(1)
    scene.mesh('lake').position.y = 5
    scene.follow()
    expect(scene.physics.water?.level).toBe(5)
    expect(scene.mesh('lake').waves).toBe(scene.physics.waterSurface)
    scene.follow()
    expect(scene.sets()).toBe(2)
  })

  it('goes on with its waves where they are, and sets no water for less than a millimetre', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const phases = () => scene.physics.waterSurface?.wavesNow().map(wave => wave.phase) ?? []
    scene.physics.waterSurface?.setTime(1.7)
    const before = phases()
    scene.mesh('lake').position.y += 0.5
    scene.follow()
    expect(scene.sets()).toBe(2)
    phases().forEach((phase, rank) => expect(phase).toBeCloseTo(before[rank] ?? NaN))
    // A slow tide adds up.
    for (let step = 0; step < 4; step++) {
      scene.mesh('lake').position.y += 0.0004
      scene.follow()
    }
    expect(scene.sets()).toBe(3)
  })

  it('gives its place to the next one once hidden, by itself or a parent, and takes it back', () => {
    const scene = shown()
    const house: Actor = { ...createActor('group'), id: 'house' }
    const pool = water('pool')
    pool.transform = { ...pool.transform, position: [0, 4, 0] }
    scene.draw(house, water('lake', { parentId: 'house' }), pool)
    const group = scene.mesh('lake').parent
    if (!group) throw new Error('not hung')
    group.visible = false
    scene.follow()
    expect(scene.physics.water?.level).toBe(4)
    expect(scene.mesh('lake').waves).toBeNull()
    group.visible = true
    scene.follow()
    expect(scene.physics.water?.level).toBe(1)
  })

  it('leaves the physics once destroyed', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const lake = scene.mesh('lake')
    lake.removeFromParent()
    scene.follow()
    expect(scene.physics.water).toBeNull()
    lake.destroy()
    expect(() => scene.follow()).not.toThrow()
  })

  it('is cut again when stretched past what draws its waves, not at each step', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const lake = scene.mesh('lake')
    const { geometry } = lake
    lake.scale.x = 1.2
    scene.follow()
    expect(lake.geometry).toBe(geometry)
    lake.scale.x = 3
    scene.follow()
    expect(lake.geometry).not.toBe(geometry)
  })
})

describe('the surface of a Water', () => {
  const points = (mesh: WaterMesh) => mesh.geometry.getAttribute('position')?.count ?? 0

  it('counts the scale of the actor and of its parents', () => {
    const scene = shown()
    scene.draw(water('lake', { width: 40, length: 40 }))
    const wide = points(scene.mesh('lake'))
    const house: Actor = { ...createActor('group'), id: 'house' }
    house.transform = { ...house.transform, scale: [2, 1, 2] }
    scene.draw(house, water('lake', { parentId: 'house' }))
    expect(points(scene.mesh('lake'))).toBe(wide)
  })

  it('has no wave it cannot draw, nor do the bodies float in one', () => {
    const scene = shown()
    scene.draw(water('lake', { width: 100 }))
    expect(scene.physics.water?.waves).toHaveLength(2)
    scene.draw(water('lake', { width: 1000 }))
    expect(scene.physics.water?.waves).toHaveLength(0)
    // One of the same height wears the same waves: the longest side of them all counts.
    scene.draw(water('lake'), water('sea', { width: 100 }))
    expect(scene.physics.water?.waves).toHaveLength(2)
  })

  it('is one quad where no wave carries it', () => {
    const scene = shown()
    scene.draw(water('lake', { waveHeight: 0 }), water('pool', { visible: false }))
    expect([points(scene.mesh('lake')), points(scene.mesh('pool'))]).toEqual([4, 4])
  })
})

it('reads no index of the scene for a crate moved beside a water', () => {
  const index = vi.spyOn(hierarchy, 'actorsById')
  const scene = shown()
  const crate = (x: number): Actor => {
    const actor = { ...createActor('group'), id: 'crate' }
    return { ...actor, transform: { ...actor.transform, position: [x, 0, 0] } }
  }
  const lake = water('lake')
  scene.draw(lake, crate(0))
  index.mockClear()
  scene.draw(lake, crate(1))
  expect(index).not.toHaveBeenCalled()
  index.mockRestore()
})

it('cuts nothing with a hidden Water Exclusion, its parents with it', () => {
  const scene = shown()
  const nothing = () => scene.box().mode === 'onlyListed' && scene.box().bodies.length === 0
  scene.draw(water('lake'), exclusion({ visible: false }))
  expect(nothing()).toBe(true)
  const boat: Actor = { ...createActor('group'), id: 'boat', visible: false }
  scene.draw(water('lake'), boat, exclusion({ parentId: 'boat' }))
  expect(nothing()).toBe(true)
  scene.draw(water('lake'), { ...boat, visible: true }, exclusion({ parentId: 'boat' }))
  expect(nothing()).toBe(false)
  // A script hides it in the game.
  scene.box().visible = false
  scene.follow()
  expect(nothing()).toBe(true)
})
