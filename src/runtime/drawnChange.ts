import { cachedOn } from '@/engines/core/cachedOn'
import type { Actor } from '@/model/level'
import { iesFileOf, sourceFileOf } from '@/model/engineFields'
import { capsuleSizeOf, socketOf } from '@/model/avatarParts'
import { materialRecipe, materialShape } from './materialParams'
import { uvPlacement } from './uvTiling'

/**
 * How an edit of an actor reaches the object drawn for it, ADS's `syncDescriptors`: what it
 * changes in place is written into the objects it already has (`applyValues`), and only what no
 * write can change asks for something new, the object drawn kept until the new one can be drawn.
 */
type DrawnChange = {
  /** Another object: another kind, light type, light pattern or model file, an editor marker's
   *  shape, or an engine field of the object or the light given back to the engine — but a
   *  model's, written back at its default on the model it has (`writeModelFields`). */
  object: boolean
  /** A mesh's new geometry: its shape, sizes or where its maps go (`uvTiling.ts`). */
  geometry: boolean
  /** A mesh's new own material: a kind, a map, a switch or a feature (`materialShape`). */
  material: boolean
  /** Another material file over a mesh, or none any more. */
  file: boolean
}

/** What makes a new object, by kind. An editor marker that draws nothing of its actor's fields (a
 *  camera, a sound, an effect, a joint) is kept through every edit, a camera crane's too: its arm
 *  swings and stretches on nodes of its own (`hangBoom`). An arm camera's rod and a capsule's cage
 *  are drawn of their size, a camera rail's rod of its points. */
function objectKey(actor: Actor, editor: boolean): unknown[] {
  switch (actor.kind) {
    case 'light':
      return [
        actor.light,
        actor.lightPattern,
        actor.lightPatternScale === undefined,
        // Each file is read as the lamp is built, and only by the kinds that take it.
        iesFileOf(actor),
        sourceFileOf(actor),
      ]
    case 'model':
      return [actor.source]
    case 'trigger':
      return editor ? [actor.shape, actor.extent, actor.radius, actor.halfHeight] : []
    // A box's lines or a sphere's circles.
    case 'cubeCapture':
      return editor ? [actor.shape] : []
    case 'audioVolume':
      return editor ? [actor.extent] : []
    case 'armCamera':
      return editor ? [socketOf(actor)] : []
    // Its mount glides along it without a new object (`placeMount`).
    case 'cameraRail':
      return editor ? [actor.points] : []
    case 'bodyCapsule':
      return editor ? [capsuleSizeOf(actor)] : []
    default:
      return []
  }
}

/** Whether a field `before` set is gone from `after`: the engine's own value comes back with a
 *  new object only, as nothing kept what it was. */
const cleared = (before: object | undefined, after: object | undefined) =>
  Object.keys(before ?? {}).some(field => !(field in (after ?? {})))

const geometryKey = (actor: Actor) =>
  actor.kind === 'mesh'
    ? JSON.stringify([actor.shape, actor.size, uvPlacement(actor.material)])
    : ''

const materialKey = (actor: Actor) =>
  actor.kind === 'mesh'
    ? materialShape(
        materialRecipe(actor.material, actor.shape === 'plane', actor.engine?.material),
        actor.engine?.material,
      )
    : ''

const fileKey = (actor: Actor) =>
  actor.kind === 'mesh' && actor.materialFile
    ? JSON.stringify([actor.materialFile, actor.shape === 'plane'])
    : ''

type Keys = { object: string; geometry: string; material: string; file: string }

/**
 * An actor's keys, kept while it lives, in the editor's world and in a game's apart: an edit's
 * `before` is the `after` of the one before it, whose keys are read already.
 */
const keyed = { editor: new WeakMap<Actor, Keys>(), game: new WeakMap<Actor, Keys>() }

const keysOf = (actor: Actor, editor: boolean): Keys =>
  cachedOn(keyed[editor ? 'editor' : 'game'], actor, () => ({
    object: JSON.stringify(objectKey(actor, editor)),
    geometry: geometryKey(actor),
    material: materialKey(actor),
    file: fileKey(actor),
  }))

export function drawnChange(before: Actor, after: Actor, editor: boolean): DrawnChange {
  const [was, is] = [keysOf(before, editor), keysOf(after, editor)]
  const object =
    before.kind !== after.kind ||
    was.object !== is.object ||
    (after.kind !== 'model' && cleared(before.engine?.object, after.engine?.object)) ||
    cleared(before.engine?.light, after.engine?.light)
  return {
    object,
    geometry: !object && was.geometry !== is.geometry,
    material: !object && was.material !== is.material,
    file: !object && was.file !== is.file,
  }
}
