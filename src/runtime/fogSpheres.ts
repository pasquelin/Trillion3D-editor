import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { FOG_SPHERE_DEFAULTS, FOG_SPHERE_RADIUS, roundScale } from '@/model/fogSphere'
import type { ActorOf } from '@/model/level'
import { placedEachFrame, roundCage } from './markerAids'

type FogActor = ActorOf<'fogSphere'>
type FogNode = ReturnType<Engine['object']['fogSphere']>

/** The circles each sphere is seen by in the editor. */
const cages = new WeakMap<Object3D, Object3D>()

/** The actor's fields as the engine takes them: those set alone, its colours linear. */
function settingsOf(engine: Engine, actor: FogActor): FogNode['settings'] {
  const { emissive, emissiveIntensity = FOG_SPHERE_DEFAULTS.emissiveIntensity } = actor
  const linear = (color: string, strength = 1): [number, number, number] => {
    const { r, g, b } = engine.math.color(color)
    return [r * strength, g * strength, b * strength]
  }
  return {
    radialDensity: actor.radialDensity,
    heightDensity: actor.heightDensity,
    heightFalloff: actor.heightFalloff,
    heightOffset: actor.heightOffset,
    scatteringDistribution: actor.scatteringDistribution,
    startDistance: actor.startDistance,
    sortPriority: actor.sortPriority,
    ...(actor.albedo ? { albedo: linear(actor.albedo) } : {}),
    ...(emissive ? { emissive: linear(emissive, emissiveIntensity) } : {}),
  }
}

/** The engine's fog sphere an actor stands for, its circles hung under it in the editor. */
export function fogSphereBody(engine: Engine, actor: FogActor, editor: boolean): Object3D {
  const node = engine.object.fogSphere(settingsOf(engine, actor))
  if (editor) {
    const cage = roundCage(engine, FOG_SPHERE_RADIUS, FOG_INK)
    cages.set(node, cage)
    node.add(cage)
  }
  return node
}

/** Writes the actor's fields on the sphere it has: the engine draws them from its next frame. */
export function writeFogSphere(engine: Engine, object: Object3D, actor: FogActor): void {
  const node = object as FogNode // what `fogSphereBody` built for this actor
  node.settings = settingsOf(engine, actor)
}

/** A pale blue grey, as fog reads against a dark scene and a bright one. */
const FOG_INK = '#9fb8d0'

/** A cage undone of its sphere's uneven scale, written when it moved. */
function placeCage(node: Object3D): void {
  const cage = cages.get(node)
  if (!cage) return
  const m = node.updateWorldMatrix(true, false).matrixWorld.elements
  const [x, y, z] = roundScale([
    Math.hypot(m[0], m[1], m[2]),
    Math.hypot(m[4], m[5], m[6]),
    Math.hypot(m[8], m[9], m[10]),
  ])
  const { scale } = cage
  if (scale.x !== x || scale.y !== y || scale.z !== z) scale.set(x, y, z)
}

/**
 * Keeps the circles of a view's fog spheres round, as the fog is: its radius follows the longest
 * axis of its node alone, where a child is stretched along each.
 */
export const createFogCages = (
  objectOf: (actorId: string) => Object3D | null,
  carried?: () => Iterable<Object3D>,
) => placedEachFrame('fogSphere', placeCage, objectOf, carried)
