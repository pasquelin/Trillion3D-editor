import type { Material, Mesh, World } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import type { MaterialFile } from '@/model/materialAsset'
import { buildMaterialFile, type TextureShelf } from '@/runtime/materialFiles'
import { editorAssets } from '@/vfs/projectUrls'
import { capture, type CaptureLook, type CaptureStage } from './captureStage'
import { THUMBNAIL_GROUND } from './thumbnailGround'
import { framesDrawn, leftGround } from './thumbnailSettle'

/**
 * The node previews: the value a node gives, drawn on a square — in the editor's out-of-sight
 * world (`captureStage.ts`), a plane facing the camera wearing each node's value as its glow,
 * captured to a picture one node after another. A compile per node, so the canvas asks only
 * while previews are shown, and keeps the pictures of the nodes whose values did not change.
 */

/** The squares' side in pixels: what a node draws, twice for a sharp picture. */
const SIDE = 192
/** The plane overfills the view a little, so no edge of it shows. */
const PLANE = 1.3
/**
 * A material swapped in is compiled while the world keeps drawing without it, and no event says
 * when it lands: from the tenth frame or so on a small graph, measured; more on a large one, and
 * after one, whatever is next. So the picture is read until it holds more than the ground.
 */
const FRAMES_BETWEEN_READS = 6
/** How long a value is waited for before its picture is given up. */
const DRAWN_TIMEOUT_MS = 12_000
/** The value as it is: no exposure brightening it, no display curve bending it. */
const VALUE_LOOK: CaptureLook = { exposure: 1, toneMapping: 'none' }

type Square = {
  plane: Mesh
  /** What the plane wears between two previews: the ground, which reads as nothing drawn yet. */
  blank: Material
  /** The images the previews read, kept with the world: a texture node's downstream reads it once. */
  shelf: TextureShelf
}

/** Each capture world's plane, made at its first preview and gone with it. */
const squares = new WeakMap<World, Square>()

function squareOf({ engine, world }: CaptureStage): Square {
  return cachedOn(squares, world, () => {
    const blank = engine.material.meshBasic({ color: THUMBNAIL_GROUND })
    const plane = engine.object.mesh(engine.geometry.plane(PLANE, PLANE), blank)
    world.scene.add(plane)
    return { plane, blank, shelf: new Map() }
  })
}

/**
 * The picture of `file` (a graph whose glow is a node's value), or null where it fails — or where
 * `signal` was aborted first: a preview asked again since is not drawn for nothing.
 */
export function nodePreview(file: MaterialFile, signal?: AbortSignal): Promise<string | null> {
  const draw = async (stage: CaptureStage): Promise<string | null> => {
    const { engine, world } = stage
    const { plane, blank, shelf } = squareOf(stage)
    const built = await buildMaterialFile(engine, file, editorAssets, false, shelf)
    // Let go during its compile: its frames would be drawn for no one.
    if (signal?.aborted || built.faults.length > 0 || !built.material.graph) {
      built.material.dispose()
      return null
    }
    plane.material = built.material
    // Shown for its own shots only: a thumbnail's subject stands where it does.
    plane.visible = true
    world.camera.position.set(0, 0, 1)
    world.camera.lookAt(0, 0, 0)
    try {
      const until = performance.now() + DRAWN_TIMEOUT_MS
      const size = { width: SIDE, height: SIDE }
      const drawn = await leftGround(async () => {
        if (signal?.aborted || performance.now() > until) return null
        if (!(await framesDrawn(world, FRAMES_BETWEEN_READS))) return null
        return (await engine.capture.buffer(world, size)).data
      })
      if (!drawn) return null
      const blob = await engine.capture.surface(world, { ...size, type: 'image/png' })
      return URL.createObjectURL(blob)
    } finally {
      plane.visible = false
      plane.material = blank
      built.material.dispose()
    }
  }
  return capture(VALUE_LOOK, draw, { signal }).catch(() => null)
}
