// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { Profiler } from 'react'
import { beforeEach, describe, expect, it } from 'vitest'
import { emptyLevel } from '@/model/factory'
import type { Level } from '@/model/level'
import type { TerrainEditLayer } from '@/model/world'
import { reliefLayer, terrainEditLayer } from '@/shared/domain/world'
import { openLevel, useLevelStore } from '@/stores/level'
import { act, render } from '@/testing/library-fixtures'
import { LandscapeDetails } from './LandscapeDetails'
import { LandscapePanel } from './LandscapePanel'
import { useLandscapeStore } from './landscapeStore'

const HEIGHTMAP = { assetId: 'Terrain/Hills/height.exr' }

/** The level with its one edit layer changed, as a stroke step or a rename leaves it. */
function withEdit(level: Level, patch: Partial<TerrainEditLayer>): Level {
  const [terrain] = level.world?.layers ?? []
  if (terrain?.kind !== 'relief') throw new Error('no terrain')
  const edits = terrain.edits.map(edit => ({ ...edit, ...patch }))
  return { ...level, world: { layers: [{ ...terrain, edits }] } }
}

/** A sculpt as a stroke writes it: one more chunk each step. */
const sculpted = (steps: number) => ({
  sculpt: {
    chunks: Array.from({ length: steps }, (_, column) => ({ column, row: 0, payload: 'AAAA' })),
  },
})

const level = () => useLevelStore.getState().level ?? emptyLevel('Main')

const step = (patch: Partial<TerrainEditLayer>) =>
  act(() => useLevelStore.setState({ level: withEdit(level(), patch) }))

beforeEach(() => {
  // Already sculpted: whether a layer holds any chunk is something the panels show.
  const edit = terrainEditLayer({ id: 'edit-1', ...sculpted(1) })
  const terrain = reliefLayer(HEIGHTMAP, { id: 'terrain-1', edits: [edit] })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), world: { layers: [terrain] } })
  useLandscapeStore.setState({
    armedWorld: { kind: 'relief', id: 'terrain-1', editId: 'edit-1' },
    panelTool: null,
  })
})

describe('the Landscape panels during a stroke', () => {
  it('redraw nothing while a stroke writes its chunks, and redraw for what they show', () => {
    let commits = 0
    render(
      <Profiler id="landscape" onRender={() => commits++}>
        <LandscapePanel />
        <LandscapeDetails />
      </Profiler>,
    )
    const mounted = commits

    for (let at = 2; at <= 11; at++) step(sculpted(at))
    expect(commits - mounted).toBe(0)

    step({ name: 'Road' })
    expect(commits - mounted).toBeGreaterThan(0)
  })
})
