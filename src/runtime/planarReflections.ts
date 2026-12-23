import type { Object3D } from 'trillion3d'
import type { Engine } from '@/engine/loadEngine'
import { markersIn } from '@/engine/markerPaint'
import type { ActorOf } from '@/model/level'
import {
  PLANAR_REFLECTION_DEFAULTS,
  PLANAR_REFLECTION_REACH,
  type PlanarReflectionField,
} from '@/model/planarReflection'
import { lineMarker, placedEachFrame } from './markerAids'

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

/** What a mirror leaves out of its image: the objects its actor names, and the editor's own. */
type LeftOut = { named: readonly Object3D[]; aids: readonly Object3D[] }
const leftOut = new WeakMap<Object3D, LeftOut>()

/** Writes one of the two lists, only where one of its objects is another: a mirror written anew is
 *  drawn anew. */
function leaveOut(object: Object3D, part: keyof LeftOut, objects: readonly Object3D[]): void {
  const node = object as MirrorNode // what `planarReflectionBody` built for this actor
  const held = leftOut.get(node) ?? { named: [], aids: [] }
  const before = held[part]
  if (before.length === objects.length && before.every((one, at) => one === objects[at])) return
  const next = { ...held, [part]: objects }
  leftOut.set(node, next)
  node.settings = { ...node.settings, hidden: [...next.named, ...next.aids] }
}

/** The objects of the actors the mirror hides. */
export const hideInMirror = (object: Object3D, hidden: readonly Object3D[]): void =>
  leaveOut(object, 'named', hidden)

/**
 * Leaves the editor's markers, and what the view hides of itself (`unseen`), out of the image of its
 * mirrors, before each frame. The markers of the whole `scene`: those of the actors a drag carries
 * hang under its pivot meanwhile, and are listed in the same order wherever they hang. The
 * engine keeps a helper out of the captures and the traced rays (`shadowless`), but a mirror reads
 * its own list alone (`docs/fr/ecarts-moteur.md`).
 */
export const createMirrorMarks = (
  objectOf: (actorId: string) => Object3D | null,
  scene: Object3D,
  unseen: readonly Object3D[] = [],
) =>
  placedEachFrame(
    'planarReflection',
    node => leaveOut(node, 'aids', [...markersIn(scene), ...unseen]),
    objectOf,
  )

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
  return lineMarker(engine, [...edges, 0, 0, 0, 0, ARROW, 0, ...barbs], MIRROR_INK)
}
