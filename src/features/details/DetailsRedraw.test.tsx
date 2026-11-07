// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, render } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { emptyLevel, meshActor } from '@/model/factory'
import { openLevel, selectActors } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { Details } from './Details'
import { EngineCategorySections, EngineSections } from './EngineSections'
import { ShadowSection } from './ShadowSection'

// Sections below Transform, each still itself, counting the times it is drawn.
vi.mock('./ShadowSection', async importOriginal => {
  const real = await importOriginal<typeof import('./ShadowSection')>()
  return { ...real, ShadowSection: vi.fn(real.ShadowSection) }
})
vi.mock('./EngineSections', async importOriginal => {
  const real = await importOriginal<typeof import('./EngineSections')>()
  return {
    ...real,
    EngineSections: vi.fn(real.EngineSections),
    EngineCategorySections: vi.fn(real.EngineCategorySections),
  }
})

const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 0)))
const redraws = () =>
  [ShadowSection, EngineSections, EngineCategorySections]
    .map(section => vi.mocked(section).mock.calls.length)
    .reduce((sum, calls) => sum + calls, 0)

/** Rendered, and what the rows wait for arrived: the engine fields' words. */
async function drawn() {
  render(<Details />)
  for (let quiet = 0, seen = -1; quiet < 3; quiet = seen === redraws() ? quiet + 1 : 0) {
    seen = redraws()
    await act(() => new Promise(resolve => setTimeout(resolve, 20)))
  }
}

beforeAll(async () => {
  registerActions(LEVEL_ACTIONS)
  await serveEngineSchema()
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', {
    ...emptyLevel('Main'),
    actors: [{ ...meshActor('box', 'Crate'), id: 'crate' }],
  })
  selectActors(['crate'])
})

describe('the Details panel, while the anchor changes', () => {
  it('redraws Transform alone for a gizmo step and a key typed in « Nom »', async () => {
    await drawn()
    const before = redraws()

    await act(() => runAction('level.setTransform', { ids: ['crate'], position: [1, 2, 3] }))
    await act(() => runAction('level.updateActor', { id: 'crate', patch: { name: 'Crat' } }))
    await settle()

    expect(redraws()).toBe(before)
  })

  it('redraws the sections for any other change', async () => {
    await drawn()
    const before = redraws()

    await act(() =>
      runAction('level.updateActor', { id: 'crate', patch: { material: { color: '#ff0000' } } }),
    )
    await settle()

    expect(redraws()).toBeGreaterThan(before)
  })
})
