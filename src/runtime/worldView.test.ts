import type { World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { keptView } from './worldView'

/** A world as `createWorld` makes it: a perspective camera, the controls at the engine's own. */
function madeWorld() {
  const camera = { projection: 'perspective', fov: 50, near: 0.1, far: 2000, zoom: 1 }
  const controls = {
    kind: 'none',
    autoUpdate: false,
    walkSpeed: 4,
    jumpSpeed: 5,
    jumpMaxCount: 1,
    eyeHeight: 1.6,
    capsuleHeight: 1.8,
    capsuleRadius: 0.3,
    stepHeight: 0.4,
    maxSlope: 0.8,
    airControl: 0.2,
  }
  // Only the camera and the controls a rig writes.
  return { world: { camera, controls } as unknown as World, camera, controls }
}

describe('the view a scene starts from', () => {
  it('is the one the world was made with, whatever the scene before set', () => {
    const { world, camera, controls } = madeWorld()
    const viewAsMade = keptView(world)
    // Scene A: an orthographic camera actor, a shorter character.
    const ortho = { projection: 'orthographic', fov: 50, near: 1, far: 100, zoom: 2 }
    world.camera = ortho as unknown as World['camera'] // a stand-in, as the made one
    camera.fov = 30
    controls.kind = 'character'
    controls.eyeHeight = 0.8
    controls.airControl = 1
    // Scene B sets neither: it starts from what the world was made with.
    viewAsMade()
    expect(world.camera).toBe(camera)
    expect(camera.fov).toBe(50)
    expect(controls).toMatchObject({ kind: 'none', eyeHeight: 1.6, airControl: 0.2 })
  })
})
