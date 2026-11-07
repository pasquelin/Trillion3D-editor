import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { emptyLevel } from '@/model/factory'
import { layersOf } from '@/model/worldEdits'
import { openLevel, requireLevel } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { TERRAIN_ACTIONS } from './actions'
import { litTool, useLandscapeStore } from './landscapeStore'
import { editorTerrainFiles } from './terrainProject'

/** What the viewport column's buttons run: `terrain.setBrush { tool, active: true }`. */
const pick = (tool: string) => runAction('terrain.setBrush', { tool, active: true })

beforeAll(() => {
  if (!actionNamed('terrain.setBrush')) registerActions(TERRAIN_ACTIONS)
})

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  editorTerrainFiles.clear()
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
  useLandscapeStore.setState({ armedWorld: null, sculptMode: false, panelTool: null })
  await runAction('terrain.create', {})
  await runAction('terrain.addScatter', {})
})

describe('the Landscape tool picked in the column', () => {
  it('takes the first terrain for a sculpt brush when a scatter layer is armed', async () => {
    await pick('scatter')
    await pick('smooth')

    expect(useLandscapeStore.getState().armedWorld?.kind).toBe('relief')
    expect(litTool(useLandscapeStore.getState())).toBe('smooth')
  })

  it('puts the brush down for a panel tool, which is then the lit one', async () => {
    await pick('raise')
    await pick('create')

    expect(useLandscapeStore.getState().sculptMode).toBe(false)
    expect(litTool(useLandscapeStore.getState())).toBe('create')
  })

  it('puts the scatter brush down when a terrain is selected in the layer list', async () => {
    await pick('scatter')
    const terrain = layersOf(requireLevel()).find(layer => layer.kind === 'relief')

    await runAction('terrain.setBrush', {
      layer: { kind: 'relief', id: terrain?.id, editId: null },
    })

    expect(litTool(useLandscapeStore.getState())).toBe(null)
  })
})
