import type { Object3D } from 'trillion3d'
import { encodePng } from '@shared/domain/png'
import { THUMBNAIL_SIZE } from '@shared/domain/project'
import { orElse } from '@shared/promises'
import { createRandom } from '@shared/random'
import { particleSystemOf } from '@/model/particleSystem'
import { fetchedDocument } from '@/runtime/assetRead'
import { buildMaterialFile, resolveMaterial, type TextureShelf } from '@/runtime/materialFiles'
import { createEffectInstance } from '@/runtime/particles/effectInstance'
import { anchorOf } from '@/runtime/particles/effects'
import { momentOf, planSystem } from '@/runtime/particles/plan'
import { editorAssets } from '@/vfs/projectUrls'
import { capture, clearedPixels, type CaptureLook, type CaptureStage } from './captureStage'
import { poseTriple as triple } from './poseTriple'
import { particleFraming, previewFloor } from './previewStage'
import { framesDrawn, framesUntil, settledPicture } from './thumbnailSettle'

/**
 * The Content Browser's rendered thumbnails: a model alone and lit, a material on a sphere, a
 * particle system at one moment of its play — shot in the editor's out-of-sight world
 * (`captureStage.ts`), so the viewport neither shows nor waits for them.
 */

/**
 * Held, not measured: an exposure adapting to each subject would light no two tiles alike. Judged
 * 2026-11-06 under the stage's sky: at 2 a gold sphere, a mid-grey one and the Hero robot all
 * read and the ground draws as itself; at 3 the grey burnt white, at 1.5 the ground went black.
 */
const EXPOSURE = 2
/**
 * A model and a material's sphere are shot alone: the tile shows them on its own ground, in either
 * theme, rather than on a square of the studio's (`clearedPixels`).
 */
const SUBJECT_LOOK: CaptureLook = { exposure: EXPOSURE, clear: true }
/**
 * Each renderer's look. An effect keeps the floor it plays over: an added glow over nothing would
 * not be in the picture. A tile reads the same fact through `isClearThumbnail`, which the test
 * holds to this table.
 */
export const SHOT_LOOKS: Record<'model' | 'material' | 'particleSystem', CaptureLook> = {
  model: SUBJECT_LOOK,
  material: SUBJECT_LOOK,
  particleSystem: { exposure: EXPOSURE },
}
/** Seen from above and in front, as a Content Browser thumbnail. */
const MODEL_VIEW: [number, number, number] = [1, 0.7, 1]
/** A material's sphere, faced nearly straight on, a little from above. */
const SPHERE_VIEW: [number, number, number] = [0, 0.25, 1]
/** Frames drawn between two readings of the picture (`thumbnailSettle.ts`). */
const SETTLE_FRAMES = 10
/** How long a subject is waited for before its picture is given up. */
const SETTLE_TIMEOUT_MS = 12_000
/** A subject's picture is shot at twice its side and averaged down (`clearedPixels`). */
const SAMPLES = 2

/** The camera framed on `subject` from `direction`, the subject waited for, the picture taken. */
async function picture(
  { engine, world }: CaptureStage,
  subject: Object3D,
  direction: [number, number, number],
): Promise<Uint8Array | null> {
  const box = engine.math.box3().setFromObject(subject)
  const pose = engine.pose.fromBounds(box, { direction, aspect: 1 })
  const [px, py, pz] = triple(pose.position)
  const [tx, ty, tz] = triple(pose.target)
  world.camera.position.set(px, py, pz)
  world.camera.lookAt(tx, ty, tz)
  const until = performance.now() + SETTLE_TIMEOUT_MS
  const side = THUMBNAIL_SIZE * SAMPLES
  // Read at the size kept: judged at a smaller one, the Hero's picture still changed once kept
  // (measured 2026-11-06, one byte in thirty; none read this way).
  const shot = await settledPicture(async () => {
    if (performance.now() > until || !(await framesDrawn(world, SETTLE_FRAMES))) return null
    return (await engine.capture.buffer(world, { width: side, height: side })).data
  })
  // Straight alpha kept as it is: a canvas premultiplies, which rounds the colour of a faint edge.
  return (
    shot &&
    encodePng({
      width: THUMBNAIL_SIZE,
      height: THUMBNAIL_SIZE,
      pixels: clearedPixels(shot, THUMBNAIL_SIZE, SAMPLES),
    })
  )
}

/** A compiled model's picture, from its manifest (or a model file the engine reads). */
export function modelThumbnail(path: string): Promise<Uint8Array | null> {
  return capture(SHOT_LOOKS.model, async current => {
    const model = await current.world.scene.load(await editorAssets.url(path))
    current.world.scene.add(model)
    try {
      return await picture(current, model, MODEL_VIEW)
    } finally {
      model.destroy()
    }
  })
}

/**
 * A material's picture: a sphere wearing it. Only a surface is seen on one — a light
 * function, a post-process material and a volume keep the glyph of their kind.
 */
export function materialThumbnail(path: string): Promise<Uint8Array | null> {
  return capture(SHOT_LOOKS.material, async current => {
    const { engine, world } = current
    const resolved = await resolveMaterial(path, editorAssets)
    if (resolved.file.domain !== 'surface') return null
    const shelf: TextureShelf = new Map()
    const built = await buildMaterialFile(engine, resolved.file, editorAssets, false, shelf)
    const sphere = engine.object.mesh(engine.geometry.sphere(0.5, 64, 32), built.material)
    world.scene.add(sphere)
    try {
      return await picture(current, sphere, SPHERE_VIEW)
    } finally {
      sphere.destroy()
      built.material.dispose()
      for (const texture of shelf.values()) (await orElse(texture, null))?.dispose()
    }
  })
}

/** The longest an effect plays before its picture is taken: a cloud would take ten seconds to fill. */
const EFFECT_SECONDS = 3

/**
 * A particle system at one moment of its play: a frame of the effect. Never « settled »: an
 * effect does not stop moving, so it is taken after a fixed time, framed as the particle
 * editor's preview frames it.
 */
export function particleThumbnail(path: string): Promise<Uint8Array | null> {
  return capture(SHOT_LOOKS.particleSystem, async ({ engine, world }) => {
    const system = particleSystemOf(await fetchedDocument(await editorAssets.url(path), path))
    const anchor = engine.object.group()
    const { anchorY, reach, target, camera } = particleFraming(system, 0)
    anchor.position.set(0, anchorY, 0)
    world.scene.add(anchor)
    // The particle editor's floor: particles alone are never shown (`ecarts-moteur.md`).
    const floor = previewFloor(engine, reach * 8)
    world.scene.add(floor)
    const instance = createEffectInstance({
      sink: world.particles,
      anchor: anchorOf(anchor, world.scene),
      // A system the thumbnail cannot play keeps its glyph; the particle editor says why.
      warn: () => undefined,
      // One picture per file: the same particles every time it is drawn again.
      random: createRandom(1).next,
    })
    try {
      instance.setSystem(system)
      instance.activate(true)
      // Its pools made before any frame: a cold world draws nothing until it holds something,
      // and the effect would wait on frames to make them.
      instance.step(1 / 60)
      world.camera.position.set(...camera)
      world.camera.lookAt(...target)
      const moment = momentOf(planSystem(system), EFFECT_SECONDS)
      // On the effect's clock, not the frames': a cold world's first slow frame moves it a step
      // only, and would shoot the floor before the burst.
      const reached = await framesUntil(
        world,
        delta => {
          instance.step(delta)
          return instance.time >= moment
        },
        SETTLE_TIMEOUT_MS,
      )
      if (!reached) return null
      const blob = await engine.capture.surface(world, {
        width: THUMBNAIL_SIZE,
        height: THUMBNAIL_SIZE,
        type: 'image/png',
      })
      return new Uint8Array(await blob.arrayBuffer())
    } finally {
      instance.dispose()
      anchor.destroy()
      floor.destroy()
    }
  })
}
