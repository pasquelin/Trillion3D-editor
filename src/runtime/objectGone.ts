import type { Material, Object3D } from 'trillion3d'
import { runEach } from '@shared/collections'
import { modelIn } from './actors'
import { freeAfterFrame, type FrameWorld, type Held } from './afterFrame'
import { letGoOwnMaterial } from './build'
import { releaseObject } from './lightFiles'
import { unwearMaterialFile } from './materialFiles'

/**
 * `object` leaves the scene for good: its model is destroyed now — the engine draws it as it stood
 * until what replaces it draws —, the material file it wears is let go, and what that file built,
 * its lights' files and its own materials `owned` are freed after the world's next frame, which
 * may still draw them, or at once without a world. Never the node itself: a lamp's body moves onto
 * the light that replaces it (`lightMarkers.dress`). `worldGone`: its world was disposed, which
 * took its model, its lights' files and its place with it — only what outlives the world goes.
 * Every step goes though one refuses: the first refusal is thrown once all went.
 */
export function leaveForGood(
  object: Object3D,
  world: FrameWorld | undefined,
  owned: Iterable<Material | null>,
  { worldGone = false }: { worldGone?: boolean } = {},
): void {
  const held: Held[] = []
  for (const material of owned)
    if (material) held.push({ dispose: () => letGoOwnMaterial(material) })
  // Its lights' files taken before its model goes: a destroyed node refuses to be walked.
  const withWorld = [() => releaseObject(object, world), () => modelIn(object)?.destroy()]
  runEach(
    [
      () => unwearMaterialFile(object, world),
      ...(worldGone ? [] : withWorld),
      () => freeAfterFrame(held, world),
    ],
    step => step(),
  )
}

/** `object`, the caller's alone, gone for good (`leaveForGood`) with its own material `own`, and its
 *  node destroyed though what it holds refused to go. */
export function destroyForGood(
  object: Object3D,
  world: FrameWorld | undefined,
  own: Material | null,
): void {
  try {
    leaveForGood(object, world, [own])
  } finally {
    object.destroy()
  }
}
