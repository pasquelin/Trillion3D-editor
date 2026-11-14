import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { at, createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { testEngine } from '@/testing/engine-fixtures'
import schemaText from '../../../public/engine/schema.json?raw'
import { keyablesOf } from './keyableCache'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

/** A mesh node wearing a phong material: what a material file of that kind puts on it. */
const phongMesh = () =>
  testEngine.object.mesh(testEngine.geometry.box(1, 1, 1), testEngine.material.meshPhong({}))

describe('the keyable settings of an actor, listed once', () => {
  // Seen in a review: a header drawn before the view built the actor's node listed its own
  // material's settings, and kept them once the node wore a file of another kind.
  it('lists again once its object wears another kind of material, the actor the same', () => {
    const box = createActor('mesh', { name: 'Box' })
    expect(keyablesOf(schema, box, null).has('material.shininess')).toBe(false)
    expect(keyablesOf(schema, box, phongMesh()).has('material.shininess')).toBe(true)
  })

  // Each gizmo step makes a new actor object: the table is not listed again for a move.
  it('keeps its list through a move, and lists again for any other edit', () => {
    const box = createActor('mesh', { name: 'Box' })
    const listed = keyablesOf(schema, box, null)
    const moved = { ...box, transform: at([1, 2, 3]) }
    expect(keyablesOf(schema, moved, null)).toBe(listed)
    if (moved.kind !== 'mesh') throw new Error('a mesh actor')
    const phong: ActorOf<'mesh'> = { ...moved, material: { ...moved.material, kind: 'phong' } }
    expect(keyablesOf(schema, phong, null).has('material.shininess')).toBe(true)
  })
})
