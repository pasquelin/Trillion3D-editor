// @vitest-environment jsdom
import type { Mesh, World } from 'trillion3d'
import { describe, expect, it } from 'vitest'
import type { EngineSchema } from '@/engine/engineSchema'
import { keyablesOf } from '@/features/sequencer/keyableCache'
import { keyableFields, skippedBecause } from '@/features/sequencer/keyableFields'
import { createActor } from '@/model/factory'
import type { ActorOf } from '@/model/level'
import { MATERIAL_COLOR, type FieldTrack } from '@/model/sequence'
import { currentValues } from '@/runtime/sequenceValues'
import { testEngine } from '@/testing/engine-fixtures'
import schemaText from '../../public/engine/schema.json?raw'
import { createDisplay, ownMaterialsOf } from './displayMode'

/** The schema the editor fetches, as `pnpm engine:schema` wrote it from the engine's tables. */
const schema: EngineSchema = JSON.parse(schemaText)

/** The members of a world a display writes: its scene, its diagnostic edges, a frame asked. */
function quietWorld(): World {
  // `as`: what a display reads of a world; the rest is never reached.
  return {
    scene: new testEngine.Scene(),
    diagnostic: { meshEdges: null },
    invalidate: () => undefined,
  } as unknown as World
}

/** A level's root with a sequence's stand-ins' group under it, and its display. */
function displayed() {
  const root = testEngine.object.group()
  const standIns = testEngine.object.group()
  root.add(standIns)
  const display = createDisplay(testEngine, quietWorld(), root, {
    group: standIns,
    standing: () => standIns.children,
  })
  return { root, standIns, display }
}

describe('the density view', () => {
  // A sequence's stand-ins hang under one group: a dense prop and a cube were dressed as one.
  it('weighs each of a sequence’s stand-ins on its own', () => {
    const { standIns, display } = displayed()
    const dense = testEngine.object.mesh(
      testEngine.geometry.sphere(0.5, 64, 64),
      testEngine.material.meshStandard(),
    )
    const cube = testEngine.object.mesh(
      testEngine.geometry.box(20, 20, 20),
      testEngine.material.meshStandard(),
    )
    standIns.add(dense, cube)

    display.setMode('density')

    const worn = (mesh: Mesh) => mesh.material
    expect(worn(dense)).not.toBe(worn(cube))
    display.dispose()
  })
})

describe('an actor drawn in a display mode’s stand-in', () => {
  /** A box actor wearing a phong surface of its own, shiny, and its mesh in the level's root. */
  function phongBox() {
    const made = createActor('mesh', { name: 'Box' })
    if (made.kind !== 'mesh') throw new Error('a mesh actor')
    const box: ActorOf<'mesh'> = {
      ...made,
      material: { ...made.material, kind: 'phong', shininess: 40, color: '#ff0000' },
    }
    const own = testEngine.material.meshPhong({ color: '#ff0000', shininess: 40 })
    const mesh = testEngine.object.mesh(testEngine.geometry.box(1, 1, 1), own)
    return { box, own, mesh }
  }

  it('reads as the material it wore, and as its own once lit again', () => {
    const { root, display } = displayed()
    const { own, mesh } = phongBox()
    root.add(mesh)

    display.setMode('matcap')
    expect(mesh.material).not.toBe(own)
    expect(ownMaterialsOf(mesh)[0]).toBe(own)
    display.setMode('shaded')
    expect(ownMaterialsOf(mesh)[0]).toBe(own)
    display.dispose()
  })

  // « + Piste », Details' key buttons and Auto Key listed the matcap's settings, and a sequence
  // said its valid material tracks played nothing.
  it('keys the settings of its own material, not the stand-in’s', () => {
    const { root, display } = displayed()
    const { box, mesh } = phongBox()
    root.add(mesh)
    display.setMode('matcap')

    const shininess = (fields: Iterable<string>) => [...fields].includes('material.shininess')
    expect(shininess(keyablesOf(schema, box, mesh).keys())).toBe(true)
    expect(
      shininess(keyableFields(schema, box, mesh).map(one => `${one.target}.${one.field}`)),
    ).toBe(true)
    const shine: FieldTrack = {
      id: 'track',
      property: 'field',
      target: 'material',
      field: 'shininess',
      type: 'number',
      channels: [],
    }
    expect(skippedBecause(schema, box, mesh, shine)).toBeNull()
    // « Add key » keys the colour it wears in the game, not the clay's grey.
    expect(currentValues(MATERIAL_COLOR, box, mesh)).toEqual([1, 0, 0])
    display.dispose()
  })
})
