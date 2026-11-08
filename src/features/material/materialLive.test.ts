import { beforeAll, describe, expect, it, vi } from 'vitest'
import tableJson from '../../../public/engine/material-graph.json'
import { newMaterial, type MaterialFile } from '@/model/materialAsset'
import { addComment, moveNodes, setNode, withStarterGraph } from '@/model/materialGraphEdits'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { materialDocuments } from './materialDocuments'
import { startMaterialLive } from './materialLive'

const rebuilt = vi.hoisted((): string[] => [])
vi.mock('@/runtime/materialFiles', () => ({
  materialChanged: (path: string) => rebuilt.push(path),
  onMaterialBuilt: () => {},
  forgetMaterials: () => {},
  pictureChanged: () => {},
}))

const table = MaterialNodeTable.parse(tableJson)
const PATH = 'Materials/Rock.mtlx'

beforeAll(startMaterialLive)

/** The material held, then edited by `edit`: the wearers' rebuilds the edit asked for. */
function rebuildsAfter(edit: (file: MaterialFile, color: string) => MaterialFile): string[] {
  materialDocuments.useEntries.setState({ entries: {} })
  const file = withStarterGraph(newMaterial(), table)
  const color = file.graph?.nodes[0]?.id
  if (!color) throw new Error('The starter graph has no node')
  materialDocuments.hold(PATH, file)
  rebuilt.length = 0
  materialDocuments.change(PATH, edit(file, color))
  return [...rebuilt]
}

describe('the scene following the material editor', () => {
  it('builds no wearer again for an edit that changes nothing drawn', () => {
    expect(rebuildsAfter((file, color) => moveNodes(file, { [color]: { x: 900, y: 9 } }))).toEqual(
      [],
    )
    expect(
      rebuildsAfter(file => addComment(file, { x: 0, y: 0, width: 200, height: 99 }, 'Note').file),
    ).toEqual([])
    expect(rebuildsAfter((file, color) => setNode(file, table, color, { group: 'Look' }))).toEqual(
      [],
    )
    expect(rebuildsAfter(file => ({ ...file, preview: { ...file.preview, spin: true } }))).toEqual(
      [],
    )
  })

  it('builds its wearers again for an edit of what it draws', () => {
    expect(
      rebuildsAfter((file, color) =>
        setNode(file, table, color, { props: { value: [1, 0, 0, 1] } }),
      ),
    ).toEqual([PATH])
    expect(
      rebuildsAfter(file => ({ ...file, surface: { ...file.surface, roughness: 0.9 } })),
    ).toEqual([PATH])
  })
})
