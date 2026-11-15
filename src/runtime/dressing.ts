import type { Material, Mesh, Object3D } from 'trillion3d'
import { isMesh } from './meshes'

/**
 * What a view's display mode draws a mesh in — the editor's solid clay, its matcap… —, one material
 * every surface of the view shares, over the mesh's own, kept here meanwhile. Whatever writes a
 * mesh's material — a material file's build, a sequence's material track, a play's copy — reads and
 * writes its own here, never the dressing: written, it would change every surface of the view. The
 * game dresses nothing, which leaves every mesh wearing its own.
 */

/** What each dressed mesh wore before, given back on the way out. Every view's, a mesh standing in
 *  one world alone. */
const worn = new WeakMap<Mesh, Mesh['material']>()
/** The materials views dress meshes in. */
const dressings = new WeakSet<Material>()

// A view dresses a mesh in one material, never in a list: a list is always the mesh's own.
const isDressing = (material: Mesh['material']) =>
  !Array.isArray(material) && dressings.has(material)

/** `materials` are what views dress meshes in, never a mesh's own. */
export function addDressings(...materials: Material[]): void {
  for (const material of materials) dressings.add(material)
}

/** `mesh` drawn in `dressing`, its own material kept beneath; given its own back where null. */
export function dressMesh(mesh: Mesh, dressing: Material | null): void {
  // Remembered only when it is the mesh's own: reading back what a previous pass left would lose
  // the real material for good.
  if (!isDressing(mesh.material)) worn.set(mesh, mesh.material)
  mesh.material = dressing ?? worn.get(mesh) ?? mesh.material
  // Given back: nothing of it held past its mesh's own.
  if (!dressing) worn.delete(mesh)
}

/** What `mesh` wears as its own: beneath the dressing a view draws it in, if one does. Read with no
 *  list made: a track reads it at every write. */
export function ownMaterialOf(mesh: Mesh): Mesh['material'] {
  const own = isDressing(mesh.material) ? worn.get(mesh) : undefined
  return own ?? mesh.material
}

/** `object`'s own materials, past any dressing: none for what is not a mesh. */
export function ownMaterialsOf(object: Object3D): readonly Material[] {
  if (!isMesh(object)) return []
  const own = ownMaterialOf(object)
  return Array.isArray(own) ? own : [own]
}

/** `material` put on `mesh` as its own: beneath the dressing a view draws it in, which stays on. */
export function wearOwn(mesh: Mesh, material: Mesh['material']): void {
  if (isDressing(mesh.material)) worn.set(mesh, material)
  else mesh.material = material
}
