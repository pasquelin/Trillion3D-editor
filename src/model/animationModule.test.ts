import { describe, expect, it } from 'vitest'
import { ofKind } from '@/testing/actor-fixtures'
import { actorBuilt, animationBuilt, animationPlayed } from './animationModule'
import { emptyLevel } from './factory'
import type { Level } from './level'

/**
 * A scene's animation as a world builds it under its project's word on the animation: switched
 * off, its models play nothing, its cameras have no lens and its Sequence Players no sequence —
 * nothing the engine refuses then is asked of it —; the scene keeps all of it.
 */

const walker = ofKind('model', {
  id: 'walker',
  animation: { mode: 'graph' },
  animator: { graph: 'Animations/Hero.anim.json', body: 'start' },
})
const shot = ofKind('camera', {
  id: 'shot',
  fov: 40,
  cine: { focalLength: 35 },
  focusActor: 'walker',
  focusPlane: true,
})
const intro = ofKind('sequencePlayer', { id: 'intro', sequence: 'Sequences/Intro.seq.json' })
const crate = ofKind('mesh', { id: 'crate', physics: 'dynamic' })
const scene = (): Level => ({ ...emptyLevel('Main'), actors: [walker, shot, intro, crate] })

describe('a scene as a world builds it while the project switches the animation off', () => {
  it('plays nothing, draws no lens and plays no sequence, the scene kept whole', () => {
    const level = scene()
    const built = animationBuilt(level, { animation: false })
    const [model, camera, player, mesh] = built.actors

    expect(model).toEqual({ ...walker, animation: undefined, animator: undefined })
    expect(model).not.toHaveProperty('animation')
    expect(camera).not.toHaveProperty('cine')
    expect(camera).not.toHaveProperty('focusActor')
    expect(camera).not.toHaveProperty('focusPlane')
    expect(camera).toMatchObject({ kind: 'camera', fov: 40 })
    expect(player).toMatchObject({ kind: 'sequencePlayer', sequence: undefined })
    // What the animation does not read stays as it is, the same actor.
    expect(mesh).toBe(crate)
    expect(level.actors).toEqual([walker, shot, intro, crate])
    expect(animationPlayed({ animation: false })).toBe(false)
  })

  // A view told the same scene again builds nothing again.
  it('answers the same scene with the same actors, made once', () => {
    const level = scene()

    expect(animationBuilt(level, { animation: false })).toBe(
      animationBuilt(level, { animation: false }),
    )
    expect(animationBuilt(scene(), { animation: false }).actors[0]).toBe(
      animationBuilt(level, { animation: false }).actors[0],
    )
  })

  it('builds it whole while the animation is on, whatever else is off', () => {
    const level = scene()

    expect(animationBuilt(level, undefined)).toBe(level)
    expect(animationBuilt(level, { physics: false })).toBe(level)
    expect(actorBuilt(shot, { terrain: false })).toBe(shot)
    expect(actorBuilt(shot, { animation: false })).not.toHaveProperty('cine')
    expect(animationPlayed(undefined)).toBe(true)
  })
})
