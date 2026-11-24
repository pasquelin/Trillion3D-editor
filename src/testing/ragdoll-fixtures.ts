import type { FieldSchema } from '@/engine/engineSchema'
import type { ActorOf } from '@/model/level'
import type { PhysicsPart } from '@/model/ragdollAsset'
import { useLevelStore } from '@/stores/level'
import schemaText from '../../public/engine/schema.json?raw'
import { ok } from './actions-fixtures'
import { ofKind } from './actor-fixtures'

/** A model's ragdoll as the suites make and read it: its asset's parts, its actor, its schema. */

/** A part of a ragdoll asset on `bone`, hung from the part of rank `parent`: capsule and joint. */
export const ragdollPart = (bone: number, parent: number, role: string): PhysicsPart => ({
  bone,
  parent,
  role,
  side: 0,
  center: [0, 0.1, 0],
  rotation: [0, 0, 0, 1],
  radius: 0.1,
  halfHeight: 0.1,
  mass: 10,
  joint: {
    position: [0, 0, 0],
    twistAxis: [0, 1, 0],
    planeAxis: [1, 0, 0],
    normalHalfCone: 0.5,
    planeHalfCone: 0.5,
    twistMin: -0.5,
    twistMax: 0.5,
  },
})

/** A skinned model whose ragdoll is on, at its defaults, `patch` over it. */
export const ragdollModel = (id: string, patch: Partial<ActorOf<'model'>> = {}) =>
  ofKind('model', { id, name: id, source: 'Models/Hero/manifest.json', ragdoll: {}, ...patch })

/** The ragdoll of the model actor `id`, as the open level holds it. */
export const ragdollOf = (id: string) => {
  const actor = useLevelStore.getState().level?.actors.find(one => one.id === id)
  return actor?.kind === 'model' ? actor.ragdoll : undefined
}

/** `model.setRagdoll`, refused only by a failing test. */
export const setRagdoll = (input: Record<string, unknown>) => ok('model.setRagdoll', input)

/**
 * The engine's schema with `probe` laid in the ragdoll's `family` as `name`: a field no word and
 * no list of the editor's names, as the page fetches it.
 */
export function probedSchema(family: string, name: string, probe: FieldSchema): string {
  const schema: { ragdoll: Record<string, Record<string, FieldSchema>> } = JSON.parse(schemaText)
  schema.ragdoll[family] = { ...schema.ragdoll[family], [name]: probe }
  return JSON.stringify(schema)
}
