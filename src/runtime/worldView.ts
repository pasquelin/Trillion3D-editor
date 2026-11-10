import type { World } from 'trillion3d'

/**
 * What a scene's rig writes on the world it plays in — the camera it draws through and its optics,
 * the controls' kind and the character's limits — and writes only where the scene sets them. A
 * game keeps one world across its scenes (`game.loadScene`), so what one scene set would stay for
 * the next: each scene starts from what the world had when it was made, read off the world itself
 * (the engine's own values), not from a list of guessed defaults.
 */

/** The camera optics a rig or a camera actor writes (`lens.ts`, `character.ts`, `pawnRig.ts`). */
const OPTICS = ['fov', 'near', 'far', 'zoom'] satisfies (keyof World['camera'])[]

/** The controls' fields a rig writes (`character.ts`). */
const CONTROLS = [
  'autoUpdate',
  'walkSpeed',
  'jumpSpeed',
  'jumpMaxCount',
  'eyeHeight',
  'capsuleHeight',
  'capsuleRadius',
  'stepHeight',
  'maxSlope',
  'airControl',
] satisfies (keyof World['controls'])[]

type Kept = Record<string, unknown>

const read = (target: object, fields: readonly string[]): Kept =>
  Object.fromEntries(fields.map(field => [field, Reflect.get(target, field)]))

function restore(target: object, kept: Kept) {
  // A write redraws the frame: only what a scene changed is written back.
  for (const [field, value] of Object.entries(kept))
    if (Reflect.get(target, field) !== value) Reflect.set(target, field, value)
}

/** The world's view as it is now; the answer puts it back, before each scene's rig is made. */
export function keptView(world: World): () => void {
  const camera = world.camera
  const optics = read(camera, OPTICS)
  const kind = world.controls.kind
  const controls = read(world.controls, CONTROLS)
  return () => {
    // A camera actor of another projection, or a sequence's, replaced it (`cameraFor`).
    if (world.camera !== camera) world.camera = camera
    restore(camera, optics)
    if (world.controls.kind !== kind) world.controls.kind = kind
    restore(world.controls, controls)
  }
}
