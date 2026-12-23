import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { asMarker } from '@/engine/markerPaint'
import type { ActorOf } from '@/model/level'
import {
  PLANAR_REFLECTION_DEFAULTS,
  PLANAR_REFLECTION_REACH,
  type PlanarReflectionField,
} from '@/model/planarReflection'

type MirrorActor = ActorOf<'planarReflection'>
type MirrorNode = ReturnType<Engine['object']['planarReflection']>

// `Object.keys` of the engine's resolved numbers: its fields' own names.
const FIELDS = Object.keys(PLANAR_REFLECTION_DEFAULTS) as PlanarReflectionField[]

/** The actor's numbers as the engine takes them: one left out keeps the engine's own value. */
const numbersOf = (actor: MirrorActor): MirrorNode['settings'] =>
  Object.fromEntries(FIELDS.map(field => [field, actor[field]]))

/** The engine's planar reflection an actor stands for, its frame hung under it in the editor. */
export function planarReflectionBody(
  engine: Engine,
  actor: MirrorActor,
  editor: boolean,
): Object3D {
  const node = engine.object.planarReflection(numbersOf(actor))
  if (editor) node.add(mirrorFrame(engine))
  return node
}

/** Writes the actor's fields on the mirror it has, what it leaves out of its image kept. */
export function writePlanarReflection(object: Object3D, actor: MirrorActor): void {
  const node = object as MirrorNode // what `planarReflectionBody` built for this actor
  node.settings = { ...numbersOf(actor), hidden: node.settings.hidden }
}

/** The objects the mirror leaves out of its image: written only where one of them is another. */
export function hideInMirror(object: Object3D, hidden: readonly Object3D[]): void {
  const node = object as MirrorNode // what `planarReflectionBody` built for this actor
  const held = node.settings.hidden ?? []
  if (held.length === hidden.length && held.every((one, at) => one === hidden[at])) return
  node.settings = { ...node.settings, hidden }
}

/** A pale silver blue, as a mirror reads against a dark floor and a bright one. */
const MIRROR_INK = '#a9d6e8'
/** Metres: the arrow on the side that reflects, and its barbs. */
const ARROW = 1.5
const BARB = 0.3

/** The mirror's edges and an arrow on the side that reflects: lines alone, so a click reaches the
 *  floor or the water the mirror lies on. */
function mirrorFrame(engine: Engine): Object3D {
  const r = PLANAR_REFLECTION_REACH
  const edges = [-r, 0, -r, r, 0, -r, r, 0, -r, r, 0, r, r, 0, r, -r, 0, r, -r, 0, r, -r, 0, -r]
  const barbs = [
    [BARB, 0],
    [-BARB, 0],
    [0, BARB],
    [0, -BARB],
  ].flatMap(([x = 0, z = 0]) => [0, ARROW, 0, x, ARROW - BARB, z])
  const geometry = engine.geometry.createBuffer({
    position: new engine.BufferAttribute(
      new Float32Array([...edges, 0, 0, 0, 0, ARROW, 0, ...barbs]),
      3,
    ),
  })
  return asMarker(engine.object.lineSegments(geometry, engine.material.line({ color: MIRROR_INK })))
}
