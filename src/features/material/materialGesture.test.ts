import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import tableJson from '../../../public/engine/material-graph.json'
import { act, registerActions, runAction } from '@/core/actions/registry'
import { beginEditGesture, endEditGesture, inNamedGesture } from '@/core/gesture'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { MATERIAL_ACTIONS } from './actions'
import { materialDocuments } from './materialDocuments'

vi.mock('@/engine/materialNodes', async () => ({
  loadMaterialNodes: async () => MaterialNodeTable.parse(tableJson),
}))
vi.mock('@/engine/materialCheck', async () =>
  (await import('@/testing/materialCheck-fixtures')).materialCheckMock(),
)

/** A slider dragged on a material is one ⌘Z, whatever else writes while the hand holds it. */

const tick = () => new Promise(resolve => setTimeout(resolve, 0))
const PATH = 'Materials/Plain.mtlx'
const steps = () => materialDocuments.held(PATH).history.past.length

beforeAll(() => registerActions(MATERIAL_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem(), roles: {} })
  materialDocuments.useEntries.setState({ entries: {} })
  await runAction('material.create', { template: 'default', name: 'Plain', open: false })
})

describe('a material field’s gesture', () => {
  it('stays one undo step when an Auto Key lands in the middle of the drag', async () => {
    beginEditGesture()
    act('material.setProperties', { path: PATH, opacityMaskClipValue: 0.2 })
    await tick()
    // What the Sequence editor's Auto Key does with a drag of its own (`sequenceEditor/autoKey.ts`).
    inNamedGesture('move:a:1', () => undefined)
    act('material.setProperties', { path: PATH, opacityMaskClipValue: 0.4 })
    await tick()
    endEditGesture()

    expect(steps()).toBe(1)
    expect(materialDocuments.held(PATH).value).toMatchObject({
      properties: { opacityMaskClipValue: 0.4 },
    })
  })

  it('makes two gestures two steps', async () => {
    for (const value of [0.2, 0.4]) {
      beginEditGesture()
      act('material.setProperties', { path: PATH, opacityMaskClipValue: value })
      await tick()
      endEditGesture()
    }
    expect(steps()).toBe(2)
  })
})
