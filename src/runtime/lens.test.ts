import { describe, expect, it } from 'vitest'
import type { Camera } from 'trillion3d'
import { cineCamera } from '@/engine/loadEngine'
import { createActor } from '@/model/factory'
import { Actor, type ActorOf } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import {
  applyLens,
  dressCine,
  focalLengthFor,
  focusDistanceSkipped,
  isCine,
  lensOf,
  ORTHO_HEIGHT,
  presetOf,
  SENSORS,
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

/** `actor`'s lens on a cine camera of the engine's: what a cut or the game puts on air. */
function dressed(actor: ActorOf<'camera'>) {
  const lens = cineCamera()
  return { lens, refused: dressCine(lens, actor) }
}

describe('a cine camera’s lens', () => {
  it('is the engine’s cine camera, its field and shape worked out by it from the lens', async () => {
    const { width, height } = SENSORS.fullFrame
    const actor = camera({
      fov: 90,
      cine: { focalLength: 50, sensorWidth: width, sensorHeight: height },
    })
    const engine = await testEngine.camera.cine({
      focalLength: 50,
      sensorWidth: width,
      sensorHeight: height,
    })

    const { lens, refused } = dressed(actor)

    expect(refused).toEqual([])
    expect(lens.isCineCamera).toBe(true)
    // A 50 mm on a 36 × 24 film: 27° high, the engine's field being vertical; its fov unread.
    expect(lens.fov).toBeCloseTo(engine.fov, 9)
    expect(lens.fov).toBeCloseTo(26.99, 2)
    expect(lensOf(actor).fov).toBeCloseTo(engine.fov, 9)
    // The picture the film's shape once constrained, whatever aspect ratio the actor names.
    const shaped = { ...actor, constrainAspectRatio: true, aspectRatio: 2.39 }
    expect(lensOf(shaped).aspect).toBeCloseTo(width / height, 9)
  })

  it('writes every limit before the values it holds, whatever order the file lists them in', () => {
    const { lens } = dressed(camera({ cine: { focalLength: 2, minFocalLength: 1 } }))

    expect(lens.focalLength).toBe(2)
    expect(lens.minFocalLength).toBe(1)
  })

  it('refuses a field the lens has not or out of its range, and writes the others', () => {
    const { lens, refused } = dressed(
      camera({ cine: { aperture: 99, flare: 2, bladeCount: 9, focusMethod: 'blur' } }),
    )

    expect(refused.map(reason => reason.slice(0, reason.indexOf(':')))).toEqual([
      'aperture',
      'flare',
      'focusMethod',
    ])
    expect(lens.bladeCount).toBe(9)
    expect(lens.aperture).toBe(2.8)
  })

  it('frames by the camera’s field of view where it names no focal length, its shape kept', () => {
    const actor = camera({
      fov: 40,
      constrainAspectRatio: true,
      aspectRatio: 2.39,
      cine: { focusMethod: 'manual' },
    })

    const { lens } = dressed(actor)

    expect(lens.fov).toBeCloseTo(40, 9)
    expect(lens.aspect).toBeCloseTo(2.39, 9)
    expect(lensOf(actor)).toMatchObject({ aspect: lens.aspect })
    expect(lensOf(actor).fov).toBeCloseTo(40, 9)
  })

  it('focuses manually where the editor tracks an actor, and hands nothing by default', () => {
    expect(dressed(camera({ cine: { focusMethod: 'tracking' } })).lens.focusMethod).toBe('manual')
    expect(dressed(camera({ cine: { focalLength: 35 } })).lens.focusMethod).toBe('doNotOverride')
  })

  it('is no cine camera without a lens, nor an orthographic one', () => {
    expect(isCine(camera())).toBe(false)
    expect(isCine(camera({ cine: {} }))).toBe(false)
    expect(isCine(camera({ cine: { focalLength: 35 } }))).toBe(true)
    expect(isCine(camera({ projection: 'orthographic', cine: { focalLength: 35 } }))).toBe(false)
    expect(lensOf(camera({ fov: 90 })).fov).toBe(90)
  })

  it('keeps on a cine camera the field and the shape its lens gives, the rest written', () => {
    const { lens } = dressed(camera({ cine: { focalLength: 85 } }))
    const field = lens.fov

    applyLens(lens, { ...lensOf(camera({ fov: 120, zoom: 2 })), aspect: 3 })

    expect(lens.fov).toBe(field)
    expect(lens.zoom).toBe(2)
    expect(lens.aspect).toBeCloseTo(SENSORS.digitalFilm.width / SENSORS.digitalFilm.height, 9)
  })

  // What a library zoom keys on a cine camera: the engine's own way back from a field.
  it('finds the focal length that gives a field of view, within the lens’ limits', () => {
    const actor = camera({ cine: { focalLength: 35 } })
    const focal = focalLengthFor(actor, 20)

    expect(lensOf(camera({ cine: { focalLength: focal } })).fov).toBeCloseTo(20, 9)
    expect(focalLengthFor(actor, 170)).toBe(4)
  })

  it('names a film by the reference’s presets, a size of its own by none', () => {
    expect(presetOf(SENSORS.digitalFilm)).toBe('digitalFilm')
    expect(presetOf({ width: 30, height: 20 })).toBeNull()
  })
})

describe('a camera saved before its lens was its cine camera’s', () => {
  it('opens with its lens and focus in it, as it played', () => {
    const read = Actor.parse({
      ...camera(),
      focalLength: 50,
      sensorWidth: 36,
      aperture: 1.4,
      focusMethod: 'manual',
      focusActor: 'hero',
    })

    expect(read).toMatchObject({
      cine: {
        focalLength: 50,
        sensorWidth: 36,
        aperture: 1.4,
        focusMethod: 'manual',
        focusDistance: 10,
      },
      focusActor: 'hero',
    })
    expect(read).not.toHaveProperty('focalLength')
    expect(Actor.parse({ ...camera(), focusMethod: 'none', focalLength: null })).not.toHaveProperty(
      'cine.focusMethod',
    )
  })
})

describe('a sequence’s keys of a focus distance', () => {
  it('show only on a manual focus, and say why elsewhere', () => {
    const manual = camera({ cine: { focusMethod: 'manual' } })

    expect(focusDistanceSkipped(manual, false)).toBeNull()
    expect(focusDistanceSkipped(manual, true)).toMatch(/focusOn/)
    expect(focusDistanceSkipped(camera({ cine: { focusMethod: 'tracking' } }), false)).toMatch(
      /focusActor/,
    )
    expect(focusDistanceSkipped(camera(), false)).toMatch(/doNotOverride/)
    expect(focusDistanceSkipped(camera({ projection: 'orthographic' }), false)).toMatch(
      /orthographic/,
    )
  })
})
