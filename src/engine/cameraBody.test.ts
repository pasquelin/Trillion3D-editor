import type { Object3D } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import { isMesh } from '@/runtime/actors'
import { testEngine as engine } from '@/testing/engine-fixtures'
import { cameraBody, repaintCameraBodies } from './cameraBody'
import { MARKER_NAME } from './markerPaint'

const FILL = '#3c3f44'
const EDGE = '#91959b'

describe('cameraBody', () => {
  it('is a marker, drawn by nothing a light can touch and casting no shadow', () => {
    const body = cameraBody(engine, FILL, EDGE)
    const surfaces: string[] = []
    body.traverse(part => {
      expect(part.castShadow).toBe(false)
      if (isMesh(part) && part.primitive === 'triangles' && !Array.isArray(part.material))
        surfaces.push(part.material.kind)
    })

    expect(body.name).toBe(MARKER_NAME)
    expect(new Set(surfaces)).toEqual(new Set(['meshBasic']))
  })

  // A camera looks down −Z: the lens and its hood say which way the shot goes.
  it('points its lens down −Z', () => {
    const box = new engine.Box3().setFromObject(cameraBody(engine, FILL, EDGE))

    expect(Math.abs(box.min.z)).toBeGreaterThan(box.max.z)
  })
})

describe('repaintCameraBodies', () => {
  /** The outline is the edge token, read straight off the line's material. */
  const edgeOf = (root: Object3D) => {
    let colour = ''
    root.traverse(part => {
      if (isMesh(part) && part.primitive === 'lineSegments' && !Array.isArray(part.material))
        colour = part.material.color.getHexString()
    })
    return colour
  }

  // A theme change: the body under the camera is built again in the new tokens, in its place.
  it('dresses every camera of the level in the theme it switched to', () => {
    const camera = engine.object.group()
    camera.add(cameraBody(engine, FILL, EDGE))

    repaintCameraBodies(engine, camera, '#e4e6ea', '#5d6168')

    expect(camera.children).toHaveLength(1)
    expect(edgeOf(camera)).toBe('5d6168')
  })
})
