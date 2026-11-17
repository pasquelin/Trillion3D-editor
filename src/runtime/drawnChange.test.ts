import { describe, expect, it } from 'vitest'
import { patchedActor } from '@/model/edits'
import { createActor } from '@/model/factory'
import { drawnChange } from './drawnChange'

const NOTHING = { object: false, geometry: false, material: false, file: false }

describe('drawnChange', () => {
  const mesh = createActor('mesh', { shape: 'cylinder' })
  const change = (patch: Record<string, unknown>, from = mesh) =>
    drawnChange(from, patchedActor(from, patch), true)

  it('writes the numbers and colours of a material in place', () => {
    expect(change({ material: { color: '#ff0000', roughness: 0.1, metalness: 0.9 } })).toEqual(
      NOTHING,
    )
    expect(change({ material: { emissive: '#00ff00', emissiveIntensity: 3 } })).toEqual(NOTHING)
    const seeThrough = patchedActor(mesh, { material: { opacity: 0.5 } })
    expect(change({ material: { opacity: 0.3 } }, seeThrough)).toEqual(NOTHING)
    expect(change({ castShadow: false })).toEqual(NOTHING)
  })

  it('asks a new material for a kind, a map, a switch or a feature turned on', () => {
    const material = { ...NOTHING, material: true }
    expect(change({ material: { kind: 'phong' } })).toEqual(material)
    expect(change({ material: { map: 'Images/Brick.png' } })).toEqual(material)
    expect(change({ material: { opacity: 0.5 } })).toEqual(material)
    expect(change({ material: { wireframe: true } })).toEqual(material)
    const glass = patchedActor(mesh, { material: { kind: 'physical', transmission: 0, ior: 1.5 } })
    expect(change({ material: { transmission: 0.5 } }, glass)).toEqual(material)
    expect(change({ material: { ior: 2 } }, glass)).toEqual(NOTHING)
  })

  it('asks a new geometry for a size, a shape or a tiling, and a file for a material file', () => {
    expect(change({ size: { radiusTop: 1 } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ material: { tilesPerMetre: 2 } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ material: { uvMode: 'world' } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ material: { uvOffsetU: 0.5 } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ material: { uvOffsetV: 0.5 } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ material: { uvRotation: 45 } })).toEqual({ ...NOTHING, geometry: true })
    expect(change({ materialFile: 'Materials/Red.mtlx' })).toEqual({ ...NOTHING, file: true })
  })

  it('writes engine fields in place, and makes a new object for one given back', () => {
    const set = patchedActor(mesh, { engine: { object: { renderMarkedDepth: true } } })
    expect(drawnChange(mesh, set, true)).toEqual(NOTHING)
    expect(drawnChange(set, mesh, true)).toEqual({ ...NOTHING, object: true })
    const blended = patchedActor(mesh, { engine: { material: { blending: 'additive' } } })
    expect(drawnChange(mesh, blended, true).material).toBe(true)
  })

  it('writes a light in place but its type, and keeps every marker that draws no field', () => {
    const lamp = createActor('light', { light: 'spot' })
    expect(change({ color: '#ffaa00', intensity: 3, angle: 20, distance: 8 }, lamp)).toEqual(
      NOTHING,
    )
    expect(change({ light: 'point' }, lamp).object).toBe(true)
    const camera = createActor('camera')
    expect(change({ fov: 30, near: 0.5, zoom: 2 }, camera)).toEqual(NOTHING)
    const trigger = createActor('trigger')
    expect(change({ extent: [2, 2, 2] }, trigger).object).toBe(true)
    expect(drawnChange(trigger, patchedActor(trigger, { extent: [2, 2, 2] }), false)).toEqual(
      NOTHING,
    )
  })

  it('draws an arm camera and a capsule again when their size changes, the game keeping them', () => {
    const arm = createActor('armCamera')
    expect(change({ character: { armLength: 6 } }, arm).object).toBe(true)
    expect(change({ character: { armOffset: [0, 1, 0] } }, arm).object).toBe(true)
    expect(change({ character: { armLagSpeed: 4 } }, arm)).toEqual(NOTHING)
    const capsule = createActor('bodyCapsule')
    expect(change({ character: { capsuleHeight: 2 } }, capsule).object).toBe(true)
    expect(change({ character: { capsuleRadius: 0.5 } }, capsule).object).toBe(true)
    const longer = patchedActor(arm, { character: { armLength: 6 } })
    expect(drawnChange(arm, longer, false)).toEqual(NOTHING)
  })

  it('draws a camera rail again for new points, its mount gliding without a new object', () => {
    const rail = createActor('cameraRail')
    const bent = {
      points: [
        [0, 0, 0],
        [1, 0, -2],
      ],
    }
    expect(change(bent, rail).object).toBe(true)
    expect(change({ mountPosition: 0.5, lockOrientation: true }, rail)).toEqual(NOTHING)
    expect(drawnChange(rail, patchedActor(rail, bent), false)).toEqual(NOTHING)
  })

  it('rebuilds a lamp whose IES file or source picture changes, for the kinds that read it', () => {
    const spot = createActor('light', { light: 'spot' })
    const rect = createActor('light', { light: 'rectArea' })
    const object = { ...NOTHING, object: true }
    expect(change({ iesProfile: 'Lights/Downlight.ies' }, spot)).toEqual(object)
    expect(change({ sourceTexture: 'Images/Window.png' }, rect)).toEqual(object)
    // A file a kind never reads is never read: nothing to build again.
    expect(change({ sourceTexture: 'Images/Window.png' }, spot)).toEqual(NOTHING)
    expect(change({ iesProfile: 'Lights/Downlight.ies' }, rect)).toEqual(NOTHING)
    expect(change({ intensity: 3 }, spot)).toEqual(NOTHING)
  })
})
