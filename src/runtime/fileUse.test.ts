import { describe, expect, it } from 'vitest'
import { drawsFile } from './fileUse'

describe('what draws a file', () => {
  it('is what names it, anywhere in it', () => {
    const actor = { kind: 'mesh', material: { map: 'Images/Wall.png' } }

    expect(drawsFile(actor, 'Images/Wall.png', true)).toBe(true)
    expect(drawsFile(actor, 'Images/Wall 2.png', true)).toBe(false)
  })

  it('is a glTF reading its images from its own folder, never one at the root', () => {
    expect(
      drawsFile({ model: 'Models/Robot/scene.gltf' }, 'Models/Robot/textures/a.png', true),
    ).toBe(true)
    expect(drawsFile({ model: 'Models/Robot/scene.gltf' }, 'Models/Other/a.png', true)).toBe(false)
    expect(drawsFile({ model: 'Models/Robot.glb' }, 'Models/a.png', true)).toBe(false)
    expect(drawsFile({ model: 'scene.gltf' }, 'Images/a.png', true)).toBe(false)
    // A picture being painted: a glTF never reads it, its pictures come by their own URL.
    expect(
      drawsFile({ model: 'Models/Robot/scene.gltf' }, 'Models/Robot/textures/a.png', false),
    ).toBe(false)
  })

  it('never takes a compiled model’s cache for a glTF’s picture', () => {
    const robot = { source: 'Models/Robot.gltf' }
    expect(drawsFile(robot, 'Models/Lamp/native/full/manifest.json', true)).toBe(false)
    expect(drawsFile(robot, 'Models/robot.png', true)).toBe(true)
  })
})
