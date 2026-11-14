import type { Camera } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { applyLens, lensOf } from './lens'
import type { BoundActor } from './sequenceSpec'

/**
 * The engine cameras a sequence's cuts look through: one for each camera actor, with the actor's
 * lens, standing where the actor does (`follow`). A camera of its own rather than one hung under
 * the actor's node: a node's scale, or a parent's, would skew or mirror the view; the view takes
 * the actor's world position and rotation only.
 */
export function createCutCameras(engine: Engine, bound: (actorId: string) => BoundActor | null) {
  /** Each camera made, with the actor it stands for. */
  const made = new Map<Camera, string>()
  /** Puts a camera where its actor stands now; the engine writes the pose into the camera. */
  const place = (camera: Camera, actorId: string) => {
    const target = bound(actorId)
    if (!target) return
    const { object } = target
    object.updateWorldMatrix(true, false)
    object.getWorldPosition(camera.position)
    object.getWorldQuaternion(camera.quaternion)
    camera.updateMatrixWorld()
  }
  return {
    camera(actorId: string): Camera | null {
      for (const [camera, id] of made) if (id === actorId) return camera
      const target = bound(actorId)
      if (!target || target.actor.kind !== 'camera') return null
      const camera: Camera = engine.camera.perspective({ fov: target.actor.fov })
      applyLens(camera, lensOf(target.actor))
      place(camera, actorId)
      made.set(camera, actorId)
      return camera
    },
    /**
     * `camera` where its actor stands now, if it is one of ours — the one on air (`world.camera`),
     * one a blend reads —: called whenever the tracks are written and each frame, after the scripts
     * moved the actors.
     */
    follow(camera: Camera) {
      const actorId = made.get(camera)
      if (actorId !== undefined) place(camera, actorId)
    },
    has: (camera: Camera): boolean => made.has(camera),
    dispose() {
      made.clear()
    },
  }
}
