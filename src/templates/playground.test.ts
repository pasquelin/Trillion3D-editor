import { describe, expect, it } from 'vitest'
import { playground } from './playground'

/** The behaviour scripts that move the part they are on. */
const MOVING = /\/(Orbit|Follow|Patrol)\.ts$/

describe('the playground', () => {
  it('gives every part a script or a rotator moves a body: what moves is felt, never passed through', () => {
    const moved = playground().filter(actor =>
      actor.components?.some(
        one =>
          one.type === 'rotator' ||
          (one.type === 'script' && MOVING.test(String(one.props?.source ?? ''))),
      ),
    )
    expect(moved.length).toBeGreaterThan(0)
    for (const actor of moved)
      expect('physics' in actor ? actor.physics : undefined, actor.name).toBe('kinematic')
  })
})
