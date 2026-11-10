import { describe, expect, it } from 'vitest'
import type { Camera } from 'trillion3d'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { applyLens, lensOf, ORTHO_HEIGHT, WIDESCREEN } from './lens'

const camera = (patch: Partial<ActorOf<'camera'>> = {}): ActorOf<'camera'> => {
  const made = createActor('camera')
  if (made.kind !== 'camera') throw new Error('a camera actor')
  return { ...made, ...patch }
}

/** An engine camera's optics, the part the lens writes. */
type Optics = Pick<
  Camera,
  | 'fov'
  | 'near'
  | 'far'
  | 'zoom'
  | 'top'
  | 'bottom'
  | 'aspect'
  | 'overscan'
  | 'constrainAspectRatio'
  | 'postProcessSettings'
  | 'postProcessBlendWeight'
>

function eye(projection: 'perspective' | 'orthographic') {
  const optics: Optics = {
    fov: 50,
    near: 0.1,
    far: 2000,
    zoom: 1,
    top: 1,
    bottom: -1,
    aspect: 2,
    overscan: 0,
    constrainAspectRatio: false,
    postProcessSettings: null,
    postProcessBlendWeight: 1,
  }
  // A stand-in with the members the lens writes, typed as the engine's.
  const camera = Object.assign(optics, { projection }) as unknown as Camera
  return { camera }
}

describe('a camera actor’s optics', () => {
  it('are the engine’s own where the actor sets none, as cameras saved before', () => {
    expect(lensOf(camera())).toEqual({
      projection: 'perspective',
      fov: 60,
      near: 0.1,
      far: 2000,
      zoom: 1,
      halfHeight: ORTHO_HEIGHT / 2,
      overscan: 0,
      aspect: null,
      post: null,
      postWeight: 1,
    })
  })

  it('keep their own shape once constrained, 16:9 where none is named', () => {
    const { camera: engineCamera } = eye('perspective')

    applyLens(engineCamera, lensOf(camera({ constrainAspectRatio: true, overscan: 0.1 })))

    expect(engineCamera).toMatchObject({
      constrainAspectRatio: true,
      aspect: WIDESCREEN,
      overscan: 0.1,
    })
    expect(lensOf(camera({ aspectRatio: 2.39 })).aspect).toBeNull()
    // Free again, the picture takes back the shape it is drawn over.
    applyLens(engineCamera, lensOf(camera()))
    expect(engineCamera.constrainAspectRatio).toBe(false)
  })

  it('hand their own post-process, its weight beside it, and give it back to the world', () => {
    const { camera: engineCamera } = eye('perspective')
    const post = { vignette: 0.8, exposureBias: 1 }

    applyLens(engineCamera, lensOf(camera({ postProcess: post, postProcessWeight: 0.5 })))

    expect(engineCamera.postProcessSettings).toBe(post)
    expect(engineCamera.postProcessBlendWeight).toBe(0.5)
    applyLens(engineCamera, lensOf(camera()))
    expect(engineCamera.postProcessSettings).toBeNull()
  })

  it('frame an orthographic view by its height', () => {
    const { camera: engineCamera } = eye('orthographic')

    applyLens(engineCamera, lensOf(camera({ projection: 'orthographic', orthoHeight: 8 })))

    expect([engineCamera.top, engineCamera.bottom]).toEqual([4, -4])
  })

  it('switch the projection of the camera a view draws through, in place', () => {
    const { camera: engineCamera } = eye('perspective')

    applyLens(engineCamera, lensOf(camera({ projection: 'orthographic', orthoHeight: 8 })))

    expect(engineCamera.projection).toBe('orthographic')
    expect([engineCamera.top, engineCamera.bottom]).toEqual([4, -4])
  })
})
