import type { Camera, Material, Object3D } from 'trillion3d'
import type { Actor } from '@/model/level'
import { fieldTargetsOf, type FieldTarget, type FieldType } from '@/model/sequence'
import { isRecord } from '@shared/guards'
import { lightOf, materialsOf } from './actors'
import { isMesh } from './meshes'

/** What a colour field holds on an engine object: its linear channels, set together. */
export type Colour = {
  r: number
  g: number
  b: number
  setRGB(r: number, g: number, b: number): unknown
}

export const isColour = (value: unknown): value is Colour =>
  isRecord(value) &&
  typeof value.setRGB === 'function' &&
  typeof value.r === 'number' &&
  typeof value.g === 'number' &&
  typeof value.b === 'number'

/**
 * The engine objects a field of `target` is read and written on for `actor`, standing as `object`:
 * its mesh, each of its materials — as `materials` reads a mesh's: the editor's own, past the
 * stand-in a display mode draws it in —, its light, or `camera`, the one its cuts look through.
 * None where it has no such object now — another kind of actor, a camera with no cut camera.
 */
export function fieldOwners(
  target: FieldTarget,
  actor: Actor,
  object: Object3D,
  camera: Camera | null,
  materials: (object: Object3D) => readonly Material[] = materialsOf,
): readonly object[] {
  if (!fieldTargetsOf(actor.kind).includes(target)) return []
  switch (target) {
    case 'object':
      return isMesh(object) ? [object] : []
    case 'material':
      return materials(object)
    case 'light': {
      const light = lightOf(object)
      return light ? [light] : []
    }
    case 'camera':
      return camera ? [camera] : []
    // No engine object holds a field of a camera's look: its tracks write the record the camera
    // takes whole (`cameraLook.ts`).
    case 'post':
      return []
  }
}

/** Whether `owner`'s `field` holds a value of `type`, as a field track writes it. */
export function holdsType(owner: object, field: string, type: FieldType): boolean {
  const value: unknown = Reflect.get(owner, field)
  if (type === 'bool') return typeof value === 'boolean'
  if (type === 'number' || type === 'integer') return typeof value === 'number'
  // An option is held by its name; a field the engine leaves unset holds none.
  if (type === 'enum') return typeof value === 'string'
  return isColour(value)
}

/** The material in `slot` of a mesh, read without making a list: a track reads it at every write. */
function materialAt(object: Object3D, slot: number): Material | undefined {
  if (!isMesh(object)) return undefined
  const { material } = object
  return Array.isArray(material) ? material[slot] : slot === 0 ? material : undefined
}

/**
 * Where a field track plays `field` of `target` for `actor`, standing as `object`, found again at
 * each read and write: a mesh's material by its slot, as the reference editor's material tracks
 * bind it — the one a material file or a model put on the mesh since the track was made is the one
 * played —, the other objects as `fieldOwners` gives them. Null while what stands there holds no
 * `field` of `type`: a write would break it, or give it a field it lacks.
 */
export function fieldHolders(
  { target, field, type }: { target: FieldTarget; field: string; type: FieldType },
  actor: Actor,
  object: Object3D,
  camera: Camera | null,
): (() => object | null)[] {
  const owners = fieldOwners(target, actor, object, camera)
  const held = (owner: object | undefined) =>
    owner && holdsType(owner, field, type) ? owner : null
  // A slot alone: the materials worn as the track is made are no holder's to keep.
  if (target === 'material') return owners.map((_, slot) => () => held(materialAt(object, slot)))
  return owners.map(owner => () => held(owner))
}
