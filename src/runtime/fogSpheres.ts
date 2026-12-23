import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { asMarker } from '@/engine/markerPaint'
import { FOG_SPHERE_DEFAULTS, FOG_SPHERE_RADIUS, roundScale } from '@/model/fogSphere'
import type { ActorOf, Level } from '@/model/level'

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
    const cage = fogCage(engine)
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

const CIRCLE_STEPS = 48
/** A pale blue grey, as fog reads against a dark scene and a bright one. */
const FOG_INK = '#9fb8d0'

/** Three circles of the sphere's radius: lines alone, so a click reaches what the fog holds. */
function fogCage(engine: Engine): Object3D {
  const points: number[] = []
  const at = (step: number): [number, number] => {
    const turn = (step / CIRCLE_STEPS) * Math.PI * 2
    return [Math.cos(turn) * FOG_SPHERE_RADIUS, Math.sin(turn) * FOG_SPHERE_RADIUS]
  }
  for (let step = 0; step < CIRCLE_STEPS; step++) {
    const [a, b] = at(step)
    const [c, d] = at(step + 1)
    points.push(a, b, 0, c, d, 0, a, 0, b, c, 0, d, 0, a, b, 0, c, d)
  }
  const geometry = engine.geometry.createBuffer({
    position: new engine.BufferAttribute(new Float32Array(points), 3),
  })
  return asMarker(engine.object.lineSegments(geometry, engine.material.line({ color: FOG_INK })))
}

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
 * axis of its node alone, where a child is stretched along each. The level's, and those a sequence
 * previewed carries (`carried`: the view's stand-ins). Placed before each frame, which a drag of the
 * handles or a sequence's track writes ahead of the level.
 */
export function createFogCages(
  objectOf: (actorId: string) => Object3D | null,
  carried: () => Iterable<Object3D> = () => [],
) {
  let ids: readonly string[] = []
  return {
    sync(level: Level) {
      ids = level.actors.filter(actor => actor.kind === 'fogSphere').map(actor => actor.id)
    },
    place() {
      for (const id of ids) {
        const node = objectOf(id)
        if (node) placeCage(node)
      }
      for (const node of carried()) placeCage(node)
    },
  }
}
