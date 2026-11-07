import type { Object3D } from 'trillion3d'
import type { Engine } from './loadEngine'
import type { LightDescriptor } from './lightBodies'

// AI Desktop Studio's `engines/scene/markerPose.ts`, on the engine's nodes.

/**
 * Where a lamp's marker FACES. The ones that aim face their target, the point their beam lands
 * on; a `hemisphere` lights from +Y in world space whatever the node does. The rest have no front
 * at all.
 */
export function aimLightMarker(engine: Engine, marker: Object3D, light: LightDescriptor): void {
  if (light.kind === 'directional' || light.kind === 'spot' || light.kind === 'rectArea') {
    // `lookAt` on a plain object turns +Z onto the point, which is the way the bodies are built.
    marker.lookAt(light.target.x, light.target.y, light.target.z)
    return
  }

  if (light.kind !== 'hemisphere' || !marker.parent) return

  const turn = marker.parent.getWorldQuaternion(engine.math.quaternion())
  marker.quaternion.copy(turn.invert())
}

/**
 * A marker held at the shape it was built with, whatever scale its node carries. A lamp and a
 * camera have no size of their own, so a stretched node must not stretch what says which is which.
 *
 * One blind spot, structural: a local scale is applied BEFORE the marker's own rotation, so a
 * NON-UNIFORM scale under a turned marker leaves a skew that no local scale can undo — only a
 * uniform one cancels exactly.
 */
export function holdMarkerSize(engine: Engine, marker: Object3D): void {
  if (!marker.parent) return

  const held = engine.math.vector3()
  marker.parent.updateWorldMatrix(true, false)
  marker.parent.matrixWorld.decompose(engine.math.vector3(), engine.math.quaternion(), held)
  // An axis typed to zero is reachable from the inspector, and dividing by it writes NaN.
  marker.scale.set(inverseOf(held.x), inverseOf(held.y), inverseOf(held.z))
}

function inverseOf(scale: number): number {
  return scale === 0 ? 1 : 1 / scale
}
