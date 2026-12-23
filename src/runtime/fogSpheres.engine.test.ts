import { describe, expect, it } from 'vitest'
import { resolveFogSphere } from '#engine/packages/sdk-core/src/scene/fogSphere/contracts.ts'
import { srgbToLinear } from '#engine/packages/math/src/color/color.ts'
import { createActor, emptyLevel } from '@/model/factory'
import { FOG_SPHERE_DEFAULTS, FOG_SPHERE_RANGES } from '@/model/fogSphere'
import { Actor, type ActorOf } from '@/model/level'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { markersIn } from '@/engine/markerPaint'
import { createFogCages } from './fogSpheres'
import { createLevelSync } from './levelSync'

/** The Fog Sphere on the engine's own node: what the actor's fields become, no GPU needed. */

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

function fog(fields: Partial<ActorOf<'fogSphere'>> = {}): ActorOf<'fogSphere'> {
  const actor = createActor('fogSphere')
  if (actor.kind !== 'fogSphere') throw new Error('not a fog sphere')
  return { ...actor, ...fields, id: 'fog' }
}

function shown(editor: boolean) {
  const root = engine.object.group()
  const sync = createLevelSync(engine, NO_MODELS, root, NO_ASSETS, { editor, world: NO_WORLD })
  const draw = (actor: ActorOf<'fogSphere'>) => {
    const level = { ...emptyLevel('Fog'), actors: [actor] }
    sync.sync(level)
    return level
  }
  const node = () => {
    const object = sync.objectOf('fog')
    if (!object) throw new Error('no fog sphere drawn')
    return object as ReturnType<typeof engine.object.fogSphere> // what the actor's build made
  }
  return { root, sync, draw, node }
}

/** What the engine draws of `settings`, held to its ranges. */
const resolved = (settings: object) => resolveFogSphere({ id: 'fog', ...settings })

describe('a Fog Sphere', () => {
  it('starts from the engine’s own values, which the panel shows', () => {
    const { albedo, emissive, emissiveIntensity: _own, ...numbers } = FOG_SPHERE_DEFAULTS
    expect(resolved({})).toMatchObject({ ...numbers, albedo: [1, 1, 1], emissive: [0, 0, 0] })
    expect([albedo, emissive]).toEqual(['#ffffff', '#000000'])
    const { draw, node } = shown(false)
    draw(fog())
    expect(resolved(node().settings)).toEqual(resolved({}))
  })

  it('takes the ranges the engine holds its fields to, no wider and no narrower', () => {
    const far = 1e6
    const low = resolved({ heightFalloff: -far, scatteringDistribution: -far, sortPriority: -far })
    const high = resolved({ scatteringDistribution: far, sortPriority: far })
    expect(low.heightFalloff).toBe(FOG_SPHERE_RANGES.heightFalloff.min)
    expect([low.scatteringDistribution, high.scatteringDistribution]).toEqual([
      FOG_SPHERE_RANGES.scatteringDistribution.min,
      FOG_SPHERE_RANGES.scatteringDistribution.max,
    ])
    expect([low.sortPriority, high.sortPriority]).toEqual([
      FOG_SPHERE_RANGES.sortPriority.min,
      FOG_SPHERE_RANGES.sortPriority.max,
    ])
    expect(Actor.safeParse(fog({ sortPriority: 200 })).success).toBe(false)
    expect(Actor.safeParse(fog({ radialDensity: -1 })).success).toBe(false)
  })

  it('writes an edit on the node it has, its colours linear and its own light by its strength', () => {
    const { draw, node } = shown(true)
    draw(fog())
    const first = node()
    draw(fog({ radialDensity: 3, albedo: '#808080', emissive: '#ff0000', emissiveIntensity: 4 }))
    expect(node()).toBe(first)
    const { radialDensity, albedo, emissive } = resolved(first.settings)
    expect(radialDensity).toBe(3)
    expect(albedo[0]).toBeCloseTo(srgbToLinear(128 / 255), 5)
    expect(emissive).toEqual([4, 0, 0])
    // A field taken away is the engine's own again.
    draw(fog())
    expect(resolved(first.settings)).toEqual(resolved({}))
  })

  it('is drawn in a game without the editor’s circles', () => {
    const game = shown(false)
    game.draw(fog())
    expect(markersIn(game.root)).toHaveLength(0)
    const editor = shown(true)
    editor.draw(fog())
    expect(markersIn(editor.root)).toHaveLength(1)
  })

  it('keeps its circles as round as its fog, whatever its scale', () => {
    const { root, sync, draw, node } = shown(true)
    const cages = createFogCages(sync.objectOf)
    cages.sync(
      draw(fog({ transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 2, 4] } })),
    )
    cages.place()
    const [cage] = markersIn(root)
    const m = cage?.updateWorldMatrix(true, false).matrixWorld.elements ?? []
    const axes = [0, 4, 8].map(at => Math.hypot(...[0, 1, 2].map(row => m[at + row] ?? NaN)))
    expect(axes.map(value => Math.round(value * 1e4) / 1e4)).toEqual([4, 4, 4])
    expect(node().scale.x).toBe(1)
  })

  it('keeps round the circles of one a sequence carries, which no level names', () => {
    const { root, sync, draw } = shown(true)
    draw(fog({ transform: { position: [0, 0, 0], rotation: [0, 0, 0], scale: [1, 3, 1] } }))
    const carried = sync.objectOf('fog')
    const cages = createFogCages(
      () => null,
      () => (carried ? [carried] : []),
    )
    cages.place()
    expect(markersIn(root)[0]?.scale).toMatchObject({ x: 3, y: 1, z: 3 })
  })
})
