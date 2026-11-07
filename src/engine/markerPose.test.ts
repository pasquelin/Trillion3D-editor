import type { Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { testEngine as engine } from '@/testing/engine-fixtures'
import type { LightDescriptor } from './lightBodies'
import { aimLightMarker, holdMarkerSize } from './markerPose'

/** Ported from AI Desktop Studio's `markerPose.test.ts`, on the engine's nodes. */
const spot = (target: { x: number; y: number; z: number }): LightDescriptor => ({
  kind: 'spot',
  color: '#ffffff',
  angle: 0.4,
  target,
})

/** A marker as it hangs in the scene: under the light, which itself hangs under something. */
function hung(): { marker: Object3D; light: Object3D; scene: Object3D } {
  const scene = engine.object.group()
  const light = engine.object.group()
  const marker = engine.object.group()
  scene.add(light)
  light.add(marker)
  return { marker, light, scene }
}

/** Where the marker's +Z points in the world: the way its body was built to face. */
function facingOf(marker: Object3D) {
  marker.updateWorldMatrix(true, false)
  return engine.math.vector3(0, 0, 1).applyQuaternion(marker.getWorldQuaternion())
}

describe('aimLightMarker', () => {
  it('aims a spot at the point its beam lands on', () => {
    const { marker, light } = hung()
    light.position.set(0, 3, 0)

    aimLightMarker(engine, marker, spot({ x: 0, y: 0, z: 1e-6 }))

    expect(facingOf(marker).y).toBeCloseTo(-1, 5)
  })

  /**
   * The target is a point in WORLD space, so a turned parent moves the lamp and not the point:
   * hung at (0, 3, 0) under a quarter turn, the lamp stands at (−3, 0, 0) and lights towards +X.
   */
  it('holds that aim through a parent that has been turned', () => {
    const { marker, light, scene } = hung()
    scene.rotation.z = Math.PI / 2
    light.position.set(0, 3, 0)
    scene.updateMatrixWorld(true)

    aimLightMarker(engine, marker, spot({ x: 0, y: 0, z: 0 }))

    const facing = facingOf(marker)
    expect(facing.x).toBeCloseTo(1, 5)
    expect(facing.y).toBeCloseTo(0, 5)
  })

  /** A hemisphere lights from +Y in world space, and from nowhere else. */
  it('stands a hemisphere globe upright under a turned node', () => {
    const { marker, light, scene } = hung()
    light.rotation.x = Math.PI / 3
    scene.rotation.z = Math.PI / 4
    scene.updateMatrixWorld(true)

    aimLightMarker(engine, marker, { kind: 'hemisphere', skyColor: '#fff', groundColor: '#000' })

    marker.updateWorldMatrix(true, false)
    const up = engine.math.vector3(0, 1, 0).applyQuaternion(marker.getWorldQuaternion())
    expect(up.y).toBeCloseTo(1, 5)
  })

  /** A bulb has no front: turning the node turns it, and nothing about that reads wrong. */
  it('leaves a lamp with no direction where the node put it', () => {
    const { marker, light } = hung()
    light.rotation.y = Math.PI / 5
    marker.rotation.y = 0.3

    aimLightMarker(engine, marker, { kind: 'point', color: '#fff' })

    expect(marker.rotation.y).toBeCloseTo(0.3, 5)
  })
})

describe('holdMarkerSize', () => {
  /** A lamp has no size: stretching its node must not squash the shape that says what it is. */
  it('keeps a marker its own shape under a stretched node', () => {
    const { marker, light } = hung()
    light.scale.set(2, 0.5, 4)

    holdMarkerSize(engine, marker)

    marker.updateWorldMatrix(true, false)
    const size = engine.math.vector3()
    marker.matrixWorld.decompose(engine.math.vector3(), engine.math.quaternion(), size)
    expect(size.x).toBeCloseTo(1, 5)
    expect(size.y).toBeCloseTo(1, 5)
    expect(size.z).toBeCloseTo(1, 5)
  })

  /** An axis typed to zero is reachable from the inspector, and dividing by it writes NaN. */
  it('survives a node scaled to nothing', () => {
    const { marker, light } = hung()
    light.scale.set(0, 1, 1)

    holdMarkerSize(engine, marker)

    expect(Number.isFinite(marker.scale.x)).toBe(true)
  })
})
