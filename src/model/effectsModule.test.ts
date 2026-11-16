import { describe, expect, it } from 'vitest'
import { ofKind } from '@/testing/actor-fixtures'
import { effectsBuilt } from './effectsModule'
import { emptyLevel } from './factory'
import type { Level } from './level'

/**
 * A scene as a world builds it under its project's word on the image effects: switched off, no
 * camera asks for its focus plane, the depth of field it draws shown nowhere; the scene keeps the
 * camera's word, and its lens as the engine is handed it.
 */

const shot = ofKind('camera', {
  id: 'shot',
  fov: 40,
  cine: { focusMethod: 'manual', focusDistance: 5 },
  focusPlane: true,
})
const wide = ofKind('camera', { id: 'wide', fov: 70 })
const crate = ofKind('mesh', { id: 'crate' })
const scene = (): Level => ({ ...emptyLevel('Main'), actors: [shot, wide, crate] })

describe('a scene as a world builds it while the project switches the effects off', () => {
  it('draws no focus plane, the lens and every other actor kept, the scene whole', () => {
    const level = scene()
    const [camera, other, mesh] = effectsBuilt(level, { effects: false }).actors

    expect(camera).not.toHaveProperty('focusPlane')
    expect(camera).toMatchObject({ kind: 'camera', fov: 40, cine: shot.cine })
    expect(other).toBe(wide)
    expect(mesh).toBe(crate)
    expect(level.actors[0]).toBe(shot)
    expect(shot.focusPlane).toBe(true)
  })

  it('is the scene itself while the effects are on, or while no camera asks for a plane', () => {
    const level = scene()
    const planeless = { ...level, actors: [wide, crate] }

    expect(effectsBuilt(level, undefined)).toBe(level)
    expect(effectsBuilt(level, { physics: false })).toBe(level)
    expect(effectsBuilt(planeless, { effects: false })).toBe(planeless)
  })

  // A world told the same scene builds nothing again; a scene edited elsewhere keeps its cameras.
  it('is one object for one scene, one list for one list of actors, one camera for one', () => {
    const level = scene()
    const once = effectsBuilt(level, { effects: false })
    const moved = { ...level, actors: [shot, wide, { ...crate, name: 'Box' }] }

    expect(effectsBuilt(level, { effects: false })).toBe(once)
    expect(effectsBuilt({ ...level }, { effects: false }).actors).toBe(once.actors)
    expect(effectsBuilt(moved, { effects: false }).actors[0]).toBe(once.actors[0])
  })
})
