import type { Mesh, Object3D } from 'trillion3d'

/**
 * Whether `object` is a mesh, read off the engine's flag. A leaf: `actors.ts` and the modules it
 * imports (`materialFiles.ts`) read it alike.
 */
export const isMesh = (object: Object3D): object is Mesh =>
  'isMesh' in object && object.isMesh === true
