import type { Camera, Object3D } from 'trillion3d'
import type { Actor } from '@/model/level'
import { fieldTargetsOf, type FieldTarget, type FieldType } from '@/model/sequence'
import { isRecord } from '@shared/guards'
import { isMesh, lightOf, materialsOf } from './actors'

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
 * its mesh, each of its materials, its light, or `camera`, the one its cuts look through. None
 * where it has no such object now — another kind of actor, a camera with no cut camera.
 */
export function fieldOwners(
  target: FieldTarget,
  actor: Actor,
  object: Object3D,
  camera: Camera | null,
): readonly object[] {
  if (!fieldTargetsOf(actor.kind).includes(target)) return []
  switch (target) {
    case 'object':
      return isMesh(object) ? [object] : []
    case 'material':
      return materialsOf(object)
    case 'light': {
      const light = lightOf(object)
      return light ? [light] : []
    }
    case 'camera':
      return camera ? [camera] : []
  }
}

/** Whether `owner`'s `field` holds a value of `type`, as a field track writes it. */
export function holdsType(owner: object, field: string, type: FieldType): boolean {
  const value: unknown = Reflect.get(owner, field)
  if (type === 'bool') return typeof value === 'boolean'
  if (type === 'number' || type === 'integer') return typeof value === 'number'
  return isColour(value)
}
