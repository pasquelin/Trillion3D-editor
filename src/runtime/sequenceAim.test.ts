import { describe, expect, it } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import type { Actor, Transform } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { aimCamera, bindActors } from '@/model/sequenceEdits'
import { aimsOf } from './sequenceCameras'
import { aimedPoses } from './sequenceAim'
import { composeSequence, composedFrameAt } from './sequenceCompose'

const at = (position: Transform['position']): Transform => ({
  position,
  rotation: [0, 0, 0],
  scale: [1, 1, 1],
})

let serial = 0
const ids = () => `id${++serial}`

/** Where a camera at the origin looking at a crate at `target` turns, as evaluate tells it. */
function lookingAt(target: Transform['position']) {
  const camera: Actor = { ...createActor('camera'), transform: at([0, 0, 0]) }
  const crate: Actor = { ...createActor('mesh', { name: 'Crate' }), transform: at(target) }
  const level = { ...emptyLevel('Field'), actors: [camera, crate] }
  const bound = bindActors(emptySequence('cinematic', level.id), [camera, crate], ids)
  const [eye, aimed] = bound.bindings
  if (!eye || !aimed) throw new Error('two bindings')
  const composed = composeSequence(
    aimCamera(bound, eye.id, { lookAt: { bindingId: aimed.id } }),
    () => null,
  )
  const frame = composedFrameAt(composed, 0)
  return aimedPoses(composed, frame, aimsOf(composed), level, 0).get(camera.id)?.rotation
}

describe('a camera that looks at its target', () => {
  it('turns to it, upright', () => {
    const turn = lookingAt([10, 0, 0])
    expect(turn?.[0]).toBeCloseTo(0, 6)
    expect(turn?.[1]).toBeCloseTo(-90, 6)
    expect(turn?.[2]).toBeCloseTo(0, 6)
  })

  // Straight below, it took the heading of a half turn where a rail facing the same way takes none.
  it('takes no heading for a target straight above or below, as a rail’s mount faces', () => {
    const straight: [number, number][] = [
      [-5, -90],
      [5, 90],
    ]
    for (const [height, pitch] of straight) {
      const turn = lookingAt([0, height, 0])
      expect(turn?.[0]).toBeCloseTo(pitch, 6)
      expect(turn?.[1]).toBeCloseTo(0, 6)
      expect(turn?.[2]).toBeCloseTo(0, 6)
    }
  })
})
