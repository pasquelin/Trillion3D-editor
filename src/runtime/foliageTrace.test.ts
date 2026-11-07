import { describe, expect, it } from 'vitest'
import { addActors } from '@/model/edits'
import { emptyLevel, meshActor } from '@/model/factory'
import { staticColliders, traceStatic } from './foliageTrace'

const placed = (position: [number, number, number]) => ({
  position,
  rotation: [0, 0, 0] satisfies [number, number, number],
  scale: [1, 1, 1] satisfies [number, number, number],
})

describe('the trace onto the scene’s own meshes', () => {
  it('lands on a box’s top, a sphere’s crown and nothing beside them', () => {
    const floor = meshActor('box', 'Floor', placed([0, -0.5, 0]))
    const ball = meshActor('sphere', 'Ball', placed([20, 0, 0]))
    const level = addActors(emptyLevel('Main'), [
      { ...floor, size: { width: 10, height: 1, depth: 10 } },
      { ...ball, size: { radius: 1 } },
    ])
    const colliders = staticColliders(level)
    expect(traceStatic(colliders, 2, 2)?.y).toBeCloseTo(0)
    expect(traceStatic(colliders, 20, 0)?.y).toBeCloseTo(1)
    expect(traceStatic(colliders, 50, 50)).toBeNull()
  })

  it('reads a plane laid flat the way the editor lays one', () => {
    const level = addActors(emptyLevel('Main'), [meshActor('plane', 'Ground')])
    const hit = traceStatic(staticColliders(level), 0.5, 0.5)
    expect(hit?.y).toBeCloseTo(level.actors[0]?.transform.position[1] ?? 0)
    expect(hit?.normal.y).toBeCloseTo(1)
  })
})
