// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { describe, expect, it } from 'vitest'
import tableJson from '../../../../public/engine/material-graph.json'
import { render } from '@/testing/library-fixtures'
import { useMaterialNodes } from '@/engine/materialNodes'
import type { MaterialDesc } from '@/model/level'
import { newMaterial } from '@/model/materialAsset'
import { shownGraph } from '@/model/materialDrawn'
import { MaterialNodeTable } from '@/model/materialNodeTable'
import { materialDocuments } from '../materialDocuments'
import { patchGraphView } from '../materialView'
import { MaterialDetails } from './MaterialDetails'

const table = MaterialNodeTable.parse(tableJson)

describe('Details beside a material’s graph', () => {
  it('shows the node picked on the starter graph a material without a graph is drawn as', () => {
    const path = 'Materials/Bare.mtlx'
    const file = newMaterial()
    useMaterialNodes.setState({ table })
    materialDocuments.hold(path, file)
    const metallic = shownGraph(file, table).graph?.nodes.find(
      node => node.props.name === 'Metallic',
    )
    if (!metallic) throw new Error('The starter graph has no Metallic node')
    patchGraphView(path, { selected: [metallic.id] })

    const { container } = render(<MaterialDetails path={path} />)

    // The parameter's own fields, its value first among them, not only the material's.
    expect(container.querySelector('[data-sc="field:material.node.value"]')).not.toBeNull()
  })
})

describe('Details of a material file', () => {
  const held = (path: string, surface: Partial<MaterialDesc>) => {
    materialDocuments.hold(
      path,
      newMaterial({ color: '#ffffff', roughness: 0.5, metalness: 0, ...surface }),
    )
    return render(<MaterialDetails path={path} />).container
  }

  it('reads as a mesh’s: the slots, then a mode and only what it uses', () => {
    const shown = held('Materials/Plain.mtlx', {})
    const handle = (name: string) => shown.querySelector(`[data-sc="field:${name}"]`)

    const textures = shown
      .querySelector('[data-sc="section:material.surface.textures"]')
      ?.closest('section')
    expect(textures?.textContent).toContain('Couleur de base')
    expect(handle('material.surface.placement.uvMode')).not.toBeNull()
    expect(handle('material.surface.placement.tilesPerMetre')).toBeNull()
    expect(handle('material.surface.placement.uvRotation')).not.toBeNull()
    expect(handle('material.surface.tilesPerMetre')).toBeNull()
  })

  it('shows the density of a file that repeats', () => {
    const shown = held('Materials/Tiled.mtlx', { tilesPerMetre: 2 })

    expect(
      shown.querySelector('[data-sc="field:material.surface.placement.tilesPerMetre"]'),
    ).not.toBeNull()
  })
})
