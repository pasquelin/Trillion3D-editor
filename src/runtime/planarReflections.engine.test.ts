import { describe, expect, it } from 'vitest'
import { resolvePlanarReflection } from '#engine/packages/sdk-core/src/scene/planarReflection/contracts.ts'
import { markersIn } from '@/engine/markerPaint'
import { carry } from '@/engine/pivot'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import { Actor, type ActorOf } from '@/model/level'
import { PLANAR_REFLECTION_DEFAULTS, PLANAR_REFLECTION_RANGES } from '@/model/planarReflection'
import { NO_ASSETS } from '@/testing/assets-fixtures'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { NO_WORLD } from '@/testing/world-fixtures'
import { createLevelSync } from './levelSync'
import { createMirrorMarks } from './planarReflections'

/** The Planar Reflection on the engine's own node: what the actor's fields become, no GPU needed. */

const NO_MODELS = { load: () => Promise.reject(new Error('no model in this test')) }

function mirror(fields: Partial<ActorOf<'planarReflection'>> = {}): ActorOf<'planarReflection'> {
  const actor = createActor('planarReflection')
  if (actor.kind !== 'planarReflection') throw new Error('not a mirror')
  return { ...actor, ...fields, id: 'mirror' }
}

const box = (id: string): Actor => ({ ...meshActor('box', id), id })

function shown(editor: boolean) {
  const root = engine.object.group()
  const sync = createLevelSync(engine, NO_MODELS, root, NO_ASSETS, { editor, world: NO_WORLD })
  const node = () => {
    const object = sync.objectOf('mirror')
    if (!object) throw new Error('no mirror drawn')
    return object as ReturnType<typeof engine.object.planarReflection> // what its build made
  }
  return {
    root,
    sync,
    node,
    draw: (...actors: Actor[]) => sync.sync({ ...emptyLevel('Mirror'), actors }),
  }
}

/** What the engine draws of `settings`, held to its ranges. */
const resolved = (settings: object) => resolvePlanarReflection({ id: 'mirror', ...settings })

describe('a Planar Reflection', () => {
  it('starts from the engine’s own values, which the panel shows', () => {
    const { draw, node } = shown(false)
    draw(mirror())
    expect(resolved(node().settings)).toEqual(resolved({}))
    expect(resolved({})).toMatchObject(PLANAR_REFLECTION_DEFAULTS)
  })

  it('takes the ranges the engine holds its fields to', () => {
    expect(PLANAR_REFLECTION_RANGES.screenPercentage).toEqual({ min: 25, max: 100 })
    expect(PLANAR_REFLECTION_RANGES.extraFov).toEqual({ min: 0 })
    expect(PLANAR_REFLECTION_RANGES.prefilterRoughnessDistance).toEqual({})
    expect(Actor.safeParse(mirror({ screenPercentage: 10 })).success).toBe(false)
    expect(Actor.safeParse(mirror({ screenPercentage: 80 })).success).toBe(true)
  })

  it('writes an edit on the node it has, what it hides kept', () => {
    const { draw, node } = shown(true)
    draw(mirror({ hiddenActors: ['water'] }), box('water'))
    const first = node()
    draw(mirror({ hiddenActors: ['water'], screenPercentage: 100 }), box('water'))
    expect(node()).toBe(first)
    expect(resolved(first.settings).screenPercentage).toBe(100)
    expect(first.settings.hidden).toHaveLength(1)
    // A field taken away is the engine's own again.
    draw(mirror(), box('water'))
    expect(resolved(first.settings)).toEqual(resolved({}))
  })

  it('hides the objects of the actors it names, whichever order they come in', () => {
    const { draw, node, sync } = shown(false)
    draw(mirror({ hiddenActors: ['water', 'gone'] }), box('water'), box('wall'))
    expect(node().settings.hidden).toEqual([sync.objectOf('water')])
    draw(mirror({ hiddenActors: ['water', 'gone'] }), box('wall'))
    expect(node().settings.hidden).toEqual([])
  })

  it('hides the new object of an actor drawn anew', () => {
    const { draw, node, sync } = shown(false)
    const lamp = (light: 'point' | 'spot'): Actor => ({
      ...createActor('light', { light }),
      id: 'lamp',
    })
    draw(mirror({ hiddenActors: ['lamp'] }), lamp('point'))
    const old = sync.objectOf('lamp')
    draw(mirror({ hiddenActors: ['lamp'] }), lamp('spot'))
    expect(sync.objectOf('lamp')).not.toBe(old)
    expect(node().settings.hidden).toEqual([sync.objectOf('lamp')])
  })

  it('is drawn in a game without the editor’s frame, as wide as the mirror reaches', () => {
    const game = shown(false)
    game.draw(mirror())
    expect(markersIn(game.root)).toHaveLength(0)
    const editor = shown(true)
    editor.draw(mirror())
    const [frame] = markersIn(editor.root)
    if (!frame) throw new Error('no frame drawn')
    const { min, max } = engine.math.box3().setFromObject(frame)
    expect([min.x, max.x, min.z, max.z]).toEqual([-20, 20, -20, 20])
    expect(max.y).toBeGreaterThan(0)
  })

  it('leaves the editor’s own marks out of its image, with what its actor hides', () => {
    const { root, draw, sync, node } = shown(true)
    const actors = [mirror({ hiddenActors: ['water'] }), box('water')]
    draw(...actors)
    const marks = createMirrorMarks(sync.objectOf, root)
    marks.sync({ ...emptyLevel('Mirror'), actors })
    marks.place()
    const water = sync.objectOf('water')
    expect(markersIn(root)).toHaveLength(1)
    expect(node().settings.hidden).toEqual([water, ...markersIn(root)])

    // Nothing written while nothing changes: a mirror written anew is drawn anew.
    const { settings } = node()
    marks.place()
    expect(node().settings).toBe(settings)

    draw(mirror(), box('water'))
    expect(node().settings.hidden).toEqual(markersIn(root))
  })

  it('keeps the marks of what a drag carries out of its image, nothing written anew', () => {
    const { root, draw, sync, node } = shown(true)
    const scene = engine.object.group()
    const pivot = engine.object.group()
    scene.add(root, pivot)
    const actors = [mirror(), ...['a', 'b'].map(id => ({ ...createActor('trigger'), id }))]
    draw(...actors)
    const marks = createMirrorMarks(sync.objectOf, scene)
    marks.sync({ ...emptyLevel('Mirror'), actors })
    marks.place()
    const { settings } = node()
    expect(settings.hidden).toHaveLength(3)

    const carried = ['a', 'b'].flatMap(id => sync.objectOf(id) ?? [])
    carry(pivot, carried, scene)
    expect(carried.every(one => one.parent === pivot)).toBe(true)
    marks.place()
    expect(node().settings).toBe(settings)

    for (const one of carried) root.attach(one)
    marks.place()
    expect(node().settings).toBe(settings)
  })

  it('hides what a sequence carries of the actors it names, while it stands', () => {
    const { draw, node, sync } = shown(false)
    draw(mirror({ hiddenActors: ['carried'] }))
    const [one, other] = [engine.object.group(), engine.object.group()]
    const removeOne = sync.standFor('carried', one)
    sync.standFor('carried', other)
    sync.standFor('stranger', engine.object.group())
    expect(node().settings.hidden).toEqual([one, other])
    removeOne()
    expect(node().settings.hidden).toEqual([other])
  })
})
