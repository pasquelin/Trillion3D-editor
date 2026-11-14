import { describe, expect, it } from 'vitest'
import type { Camera } from 'trillion3d'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import {
  applyLens,
  focusOf,
  lensOf,
  ORTHO_HEIGHT,
  presetOf,
  SENSORS,
  sensorOf,
  WIDESCREEN,
} from './lens'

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

/** A sensor as a camera actor names it. */
const sizes = ({ width, height }: { width: number; height: number }) => ({
  sensorWidth: width,
  sensorHeight: height,
})

describe('a cine camera’s lens', () => {
  /** The vertical field a lens gives, by the pinhole's own law. */
  const field = (focal: number, height: number) =>
    (2 * Math.atan(height / 2 / focal) * 180) / Math.PI

  it('gives the field of view from its focal length and the sensor’s height, top to bottom', () => {
    const { width, height } = SENSORS.fullFrame
    const lens = lensOf(
      camera({ fov: 90, focalLength: 50, sensorWidth: width, sensorHeight: height }),
    )

    // A 50 mm on a 36 × 24 sensor: 27° high, the engine's field being vertical.
    expect(lens.fov).toBeCloseTo(field(50, 24), 6)
    expect(lens.fov).toBeCloseTo(26.99, 2)
    // No focal length: the camera's own field, as every camera saved before.
    expect(lensOf(camera({ fov: 90 })).fov).toBe(90)
  })

  it('keeps its focal length when the sensor changes: the picture changes', () => {
    const before = lensOf(camera({ focalLength: 35 }))
    const larger = lensOf(camera({ focalLength: 35, ...sizes(SENSORS.imax) }))

    expect(larger.fov).toBeGreaterThan(before.fov)
    expect(larger.fov).toBeCloseTo(field(35, SENSORS.imax.height), 6)
  })

  it('reads the 16:9 digital film where no sensor is named, the reference’s own', () => {
    expect(sensorOf(camera())).toEqual(SENSORS.digitalFilm)
    expect(presetOf(sensorOf(camera()))).toBe('digitalFilm')
    expect(presetOf({ width: 30, height: 20 })).toBeNull()
  })

  it('keeps the sensor’s shape once constrained, the aspect ratio set aside', () => {
    const { width, height } = SENSORS.fullFrame
    const shaped = camera({ focalLength: 35, constrainAspectRatio: true, aspectRatio: 2.39 })

    expect(lensOf({ ...shaped, ...sizes(SENSORS.fullFrame) }).aspect).toBeCloseTo(width / height)
    // Without a lens, the shape it names, as before.
    expect(lensOf(camera({ constrainAspectRatio: true, aspectRatio: 2.39 })).aspect).toBe(2.39)
  })
})

describe('a camera’s focus', () => {
  it('is none until a method is chosen, and none on an orthographic camera', () => {
    expect(focusOf(camera())).toBeNull()
    expect(focusOf(camera({ focusMethod: 'none', focusDistance: 3 }))).toBeNull()
    expect(focusOf(camera({ focusMethod: 'manual', projection: 'orthographic' }))).toBeNull()
  })

  it('holds a manual distance with the reference cine camera’s lens where none is named', () => {
    expect(focusOf(camera({ focusMethod: 'manual', focusDistance: 4 }))).toEqual({
      distance: 4,
      tracked: null,
      smoothing: 0,
      aperture: 2.8,
      bladeCount: 7,
      sensorHeight: SENSORS.digitalFilm.height,
    })
  })

  it('tracks an actor by id, at a point in its frame, its distance kept until it is found', () => {
    const focus = focusOf(
      camera({
        focusMethod: 'tracking',
        focusActor: 'hero',
        focusOffset: [0, 1.6, 0],
        focusSmoothing: 2,
        aperture: 1.4,
        bladeCount: 9,
      }),
    )

    expect(focus).toMatchObject({
      tracked: { actorId: 'hero', offset: [0, 1.6, 0] },
      smoothing: 2,
      aperture: 1.4,
      bladeCount: 9,
    })
    // Tracking nothing named: the distance it starts from, held.
    expect(focusOf(camera({ focusMethod: 'tracking' }))?.tracked).toBeNull()
  })
})
