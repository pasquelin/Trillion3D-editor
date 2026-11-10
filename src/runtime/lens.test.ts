import { describe, expect, it } from 'vitest'
import type { Camera } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { applyLens, cameraFor, lensOf, ORTHO_HEIGHT, WIDESCREEN } from './lens'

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
  const writes: string[] = []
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
  const record = new Proxy(optics, {
    set(target, key, value) {
      writes.push(String(key))
      return Reflect.set(target, key, value)
    },
  })
  const copied: unknown[] = []
  const pose = { copy: (from: unknown) => copied.push(from) }
  // A stand-in with the members the lens reads and writes, typed as the engine's.
  const camera = Object.assign(record, {
    projection,
    position: pose,
    quaternion: pose,
  }) as unknown as Camera
  writes.length = 0
  return { writes, copied, camera }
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

  it('hand their own post-process once, its weight beside it, and give it back to the world', () => {
    const { camera: engineCamera, writes } = eye('perspective')
    const post = { vignette: 0.8, exposureBias: 1 }
    const graded = lensOf(camera({ postProcess: post, postProcessWeight: 0.5 }))

    applyLens(engineCamera, graded)
    applyLens(engineCamera, graded)

    expect(writes.filter(one => one === 'postProcessSettings')).toHaveLength(1)
    expect(engineCamera.postProcessSettings).toBe(post)
    expect(engineCamera.postProcessBlendWeight).toBe(0.5)
    applyLens(engineCamera, lensOf(camera()))
    expect(engineCamera.postProcessSettings).toBeNull()
  })

  it('write only what differs, every write redrawing the frame', () => {
    const { camera: engineCamera, writes } = eye('perspective')

    applyLens(engineCamera, lensOf(camera({ fov: 50, zoom: 2 })))

    expect(writes).toEqual(['zoom'])
  })

  it('frame an orthographic view by its height', () => {
    const { camera: engineCamera } = eye('orthographic')

    applyLens(engineCamera, lensOf(camera({ projection: 'orthographic', orthoHeight: 8 })))

    expect([engineCamera.top, engineCamera.bottom]).toEqual([4, -4])
  })

  it('take a new camera of the other projection, standing where the old one stood', () => {
    const made = eye('orthographic')
    const engine = {
      camera: { orthographic: () => made.camera, perspective: () => made.camera },
    } as unknown as Engine // only the camera family is read
    const current = eye('perspective')

    const next = cameraFor(engine, current.camera, lensOf(camera({ projection: 'orthographic' })))

    expect(next).toBe(made.camera)
    expect(made.copied).toEqual([current.camera.position, current.camera.quaternion])
    expect(next.aspect).toBe(2)
  })

  it('keep the camera a view already draws through when its projection is the same', () => {
    const current = eye('perspective')

    expect(cameraFor({} as Engine, current.camera, lensOf(camera()))).toBe(current.camera) // never called
  })
})
