import type { Material, Mesh, World } from 'trillion3d'
import { cachedOn } from '@/engines/core/cachedOn'
import type { MaterialFile } from '@/model/materialAsset'
import { buildMaterialFile } from '@/runtime/materialFiles'
import {
  disposeMaterial,
  keepTextures,
  releaseKept,
  type TextureKeep,
} from '@/runtime/textureShelf'
import { editorAssets } from '@/vfs/projectUrls'
import { capture, onClosed, type CaptureLook, type CaptureStage } from './captureStage'
import { THUMBNAIL_GROUND } from './thumbnailGround'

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
/** The value as it is: no exposure brightening it, no display curve bending it. */
const VALUE_LOOK: CaptureLook = { exposure: 1, toneMapping: 'none' }

type Square = {
  plane: Mesh
  /** What the plane wears between two previews: the ground, so a thumbnail's shot never shows it. */
  blank: Material
  /** The images the previews read, one revision of each, held until the world goes: a texture
   *  node's downstream reads it once. */
  kept: TextureKeep
}

/** Each capture world's plane, made at its first preview and gone with it. */
const squares = new WeakMap<World, Square>()

function squareOf(stage: CaptureStage): Square {
  const { engine, world } = stage
  return cachedOn(squares, world, () => {
    const blank = engine.material.meshBasic({ color: THUMBNAIL_GROUND })
    const plane = engine.object.mesh(engine.geometry.plane(PLANE, PLANE), blank)
    world.scene.add(plane)
    const kept: TextureKeep = new Map()
    // The shelf's textures are shared across worlds: the world's hold is given back with it.
    onClosed(stage, () => releaseKept(kept))
    return { plane, blank, kept }
  })
}

/**
 * The picture of `file` (a graph whose glow is a node's value), or null where it fails — or where
 * `signal` was aborted first: a preview asked again since is not drawn for nothing.
 */
export function nodePreview(file: MaterialFile, signal?: AbortSignal): Promise<string | null> {
  const draw = async (stage: CaptureStage): Promise<string | null> => {
    const { engine, world } = stage
    const { plane, blank, kept } = squareOf(stage)
    const built = await buildMaterialFile(engine, file, editorAssets, false)
    // Kept first: a preview let go or refused must not release the images the next one reads.
    keepTextures(kept, built.textures)
    // Let go during its compile: its frames would be drawn for no one.
    if (signal?.aborted || built.faults.length > 0 || !built.material.graph) {
      disposeMaterial(built.material)
      return null
    }
    plane.material = built.material
    // Shown for its own shots only: a thumbnail's subject stands where it does.
    plane.visible = true
    world.camera.position.set(0, 0, 1)
    world.camera.lookAt(0, 0, 0)
    try {
      // The engine waits for the material's program, as for all the view draws, before it
      // captures (`world.awaitPages`): one picture, the turn held until it is taken.
      const blob = await engine.capture.surface(world, {
        width: SIDE,
        height: SIDE,
        type: 'image/png',
      })
      return signal?.aborted ? null : URL.createObjectURL(blob)
    } finally {
      plane.visible = false
      plane.material = blank
      disposeMaterial(built.material)
    }
  }
  return capture(VALUE_LOOK, draw, { signal }).catch(() => null)
}
