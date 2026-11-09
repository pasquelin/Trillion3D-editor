// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { LEVEL_ACTIONS } from '@/features/level/actions'
import { PARTITION_ACTIONS } from '@/features/level/partitionActions'
import { emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors, useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { serveEngineSchema } from '@/testing/engineSchema-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { Details } from './Details'

const crate = { ...meshActor('box', 'Crate'), id: 'crate' }
const barrel = { ...meshActor('cylinder', 'Barrel'), id: 'barrel' }
// Moving, the build leaves it out: it goes through no stage.
const ball: Actor = { ...meshActor('sphere', 'Ball'), id: 'ball', physics: 'dynamic' }

const unfold = (title: string) => {
  const head = screen.getByRole('button', { name: new RegExp(`^${title}$`, 'i') })
  if (head.getAttribute('aria-expanded') === 'false') fireEvent.click(head)
}

beforeAll(async () => {
  registerActions([...LEVEL_ACTIONS, ...PARTITION_ACTIONS])
  await serveEngineSchema()
})

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [crate, barrel, ball] })
})

describe('an actor’s HLOD in Simple', () => {
  it('shows the stages it goes through, says them shared, and edits them for all', async () => {
    render(<Details />)
    act(() => selectActors(['crate']))
    unfold('HLOD')

    expect(screen.getByText(/2 objets suivent ces étapes/)).toBeTruthy()
    const [objectEnd] = screen.getAllByRole('spinbutton', { name: 'à' })
    if (!objectEnd) throw new Error('no stage end')
    fireEvent.change(objectEnd, { target: { value: '300' } })

    await vi.waitFor(() => {
      const grids = useLevelStore.getState().level?.partition?.partitionGrids
      expect(grids).toEqual([expect.objectContaining({ loadingRange: 300 })])
    })
  })

  it('shows no stages for an actor that goes no farther than a distance', async () => {
    await runAction('level.setActorPartition', { ids: ['crate'], includeInHlod: false }, 'ui')
    render(<Details />)
    act(() => selectActors(['crate']))
    unfold('HLOD')

    expect(screen.queryByText(/ces étapes/)).toBeNull()
    expect(screen.queryAllByRole('spinbutton', { name: 'à' })).toHaveLength(0)
  })

  it('shows no stages for an actor the build leaves out', () => {
    render(<Details />)
    act(() => selectActors(['ball']))
    unfold('HLOD')

    expect(screen.queryByText(/ces étapes/)).toBeNull()
    expect(screen.queryAllByRole('spinbutton', { name: 'à' })).toHaveLength(0)
  })
})
