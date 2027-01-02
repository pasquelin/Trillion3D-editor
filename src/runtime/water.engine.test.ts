import { describe, expect, it, vi } from 'vitest'
import { WATER_DENSITY } from '#engine/packages/sdk-core/src/physics/engine.ts'
import { createStepClock } from '#engine/packages/sdk-browser/src/physics/step/stepClock.ts'
import { WaterSurface } from '#engine/packages/sdk-core/src/fluids/waterSurface.ts'
import { createActor, emptyLevel } from '@/model/factory'
import * as hierarchy from '@/model/hierarchy'
import type { Actor, ActorOf, Vec3 } from '@/model/level'
import { WATER_DEFAULTS, WATER_PRESET_NAMES, WATER_PRESETS, type WaterActor } from '@/model/water'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createLevelSync } from './levelSync'

/** The Water on the engine's own nodes: what the actor's fields become, no GPU needed. */

/** The engine's fixed step, in seconds. */
const STEP = 1 / 60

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

/** The transform of a water whose object stands at `height`. */
const at = (height: number) => ({
  ...createActor('water').transform,
  position: [0, height, 0] satisfies Vec3,
})

/** The world's physics, which makes the surface of a water as the engine's does: with its class. */
function shown() {
  const root = engine.object.group()
  let spec: ConstructorParameters<typeof WaterSurface>[0] | null = null
  let surface: WaterSurface | null = null
  let sets = 0
  const clock = createStepClock(STEP)
  let waterAt = 0
  /** Seconds the water ran with no physics: the engine counts them by the frame (`runWater`). */
  let alone = 0
  const physics = {
    enabled: true,
    paused: false,
    timeScale: 1,
    get water() {
      return spec
    },
    set water(next) {
      sets++
      waterAt = clock.steps
      alone = 0
      spec = next
      surface = next && (surface?._declare(next) ?? new WaterSurface(next))
    },
    get waterSurface() {
      surface?.setTime(physics.enabled ? clock.pace.since(waterAt) : alone)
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
    /** A frame of the game, then the physics'. */
    frame(dt: number) {
      sync.followWaters(dt)
      if (physics.enabled) clock.frame(dt)
      else alone += dt
    },
    follow: (dt: number) => sync.followWaters(dt),
    hold: (id: string, on: boolean) => sync.hold(id, on),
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
    scene.frame(0)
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
    scene.frame(0)
    expect(scene.sets()).toBe(1)
    scene.mesh('lake').position.y = 5
    scene.frame(0)
    expect(scene.physics.water?.level).toBe(5)
    expect(scene.mesh('lake').waves).toBe(scene.physics.waterSurface)
    scene.frame(0)
    expect(scene.sets()).toBe(2)
  })

  /** Seconds the longest wave of `scene` is drawn moved on by, over the frames `each` is run in. */
  const run = (scene: ReturnType<typeof shown>, rate: number, each: (time: number) => void) => {
    const wavelength = WATER_DEFAULTS.waveLength
    const pace = Math.sqrt((9.8 * 2 * Math.PI) / wavelength)
    const moves: number[] = []
    const drawn = () => scene.physics.waterSurface?.wavesNow()[0]?.phase ?? NaN
    let before = drawn()
    for (let frame = 1; frame <= 4 * rate; frame++) {
      each(frame / rate)
      scene.frame(1 / rate)
      const now = drawn()
      const turned = (now - before + 3 * Math.PI) % (2 * Math.PI)
      moves.push((turned - Math.PI) / pace)
      before = now
    }
    return moves
  }

  it.each([30, 60, 75, 120, 144])('has its waves run on while it rises, at %i a second', rate => {
    const scene = shown()
    scene.draw(water('lake'))
    const lake = scene.mesh('lake')
    const moves = run(scene, rate, time => (lake.position.y = 1 + time))
    expect(scene.sets()).toBeGreaterThan(3 * rate)
    const seconds = moves.reduce((sum, move) => sum + move, 0)
    // The drawing is one frame and one step behind the game.
    expect(Math.abs(seconds - 4)).toBeLessThanOrEqual(STEP + 1 / rate + 1e-6)
  })

  it('has no wave jump where its size takes one away and gives it back', () => {
    const scene = shown()
    scene.draw(water('lake', { width: 1 }))
    const lake = scene.mesh('lake')
    const counts = new Set<number | undefined>()
    const moves = run(scene, 60, time => {
      lake.scale.x = 79 + 3 * Math.sin(time * 5)
      counts.add(scene.physics.water?.waves?.length)
    })
    expect(counts).toEqual(new Set([3, 2]))
    for (const move of moves) {
      expect(move).toBeGreaterThan(-1e-6)
      expect(move).toBeLessThan(2 * STEP + 1e-6)
    }
  })

  it('keeps the phase of its waves while the physics is not there yet', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const phases = () => scene.physics.water?.waves?.map(wave => wave.phase)
    const before = phases()
    // The game runs, the physics' own clock stands.
    for (let frame = 0; frame < 60; frame++) scene.follow(1 / 60)
    scene.mesh('lake').position.y = 3
    scene.follow(1 / 60)
    expect(phases()).toEqual(before)
  })

  it('keeps its waves running while it moves with no physics: the engine’s own time carries them', () => {
    const scene = shown()
    scene.physics.enabled = false
    scene.draw(water('lake'))
    const phase = () => scene.physics.water?.waves?.[0]?.phase ?? NaN
    const before = phase()
    // A handle moves it at each image: each move sets the water, whose time starts over.
    for (let image = 1; image <= 6; image++) {
      scene.frame(STEP)
      scene.draw(water('lake', { transform: at(image / 10) }))
    }
    const { wavelength = NaN } = scene.physics.water?.waves?.[0] ?? {}
    const pace = Math.sqrt((engine.GRAVITY_PRESETS.earth * 2 * Math.PI) / wavelength)
    expect((phase() - before) / pace).toBeCloseTo(6 * STEP, 5)
  })

  it('sets no water for less than a millimetre', () => {
    const scene = shown()
    scene.draw(water('lake'))
    // A slow tide adds up.
    for (let step = 0; step < 4; step++) {
      scene.mesh('lake').position.y += 0.0004
      scene.frame(0)
    }
    expect(scene.sets()).toBe(2)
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
    scene.frame(0)
    expect(scene.physics.water?.level).toBe(4)
    expect(scene.mesh('lake').waves).toBeNull()
    group.visible = true
    scene.frame(0)
    expect(scene.physics.water?.level).toBe(1)
  })

  it('leaves the physics once destroyed', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const lake = scene.mesh('lake')
    lake.removeFromParent()
    scene.frame(0)
    expect(scene.physics.water).toBeNull()
    lake.destroy()
    expect(() => scene.frame(0)).not.toThrow()
  })

  it('is cut again when stretched past what draws its waves, not at each step', () => {
    const scene = shown()
    scene.draw(water('lake'))
    const lake = scene.mesh('lake')
    const { geometry } = lake
    lake.scale.x = 1.2
    scene.frame(0)
    expect(lake.geometry).toBe(geometry)
    lake.scale.x = 3
    scene.frame(0)
    expect(lake.geometry).not.toBe(geometry)
  })
})

describe('the surface of a Water', () => {
  const points = (mesh: WaterMesh) => mesh.geometry.getAttribute('position')?.count ?? 0

  it('is built once a doubling under the scale handle, and once as it lets go', () => {
    const scene = shown()
    const scaled = (scale: number) => {
      const lake = water('lake')
      return { ...lake, transform: { ...lake.transform, scale: [scale, 1, 1] satisfies Vec3 } }
    }
    scene.draw(scaled(1))
    const lake = scene.mesh('lake')
    let built = 0
    let { geometry } = lake
    const count = () => {
      if (lake.geometry !== geometry) built++
      geometry = lake.geometry
    }
    scene.hold('lake', true)
    for (let step = 1; step <= 100; step++) {
      const scale = 1 + (step * 3) / 100
      lake.scale.x = scale
      scene.draw(scaled(scale))
      count()
    }
    expect(built).toBeLessThanOrEqual(2)
    scene.hold('lake', false)
    scene.draw(scaled(4))
    count()
    expect(built).toBeLessThanOrEqual(3)
    const fresh = shown()
    fresh.draw(scaled(4))
    expect(points(lake)).toBe(points(fresh.mesh('lake')))
  })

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
  scene.frame(0)
  expect(nothing()).toBe(true)
})
