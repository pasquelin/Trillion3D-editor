// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyLevel } from '@/model/factory'
import type { Project } from '@/model/project'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { startPlay, stopPlay } from './play'
import { usePlayGame } from './usePlayGame'

type Fault = { code: string; message: string } | null

/** The game Play makes, its world's loading told by the test (`tell`), its `ready` never settled. */
const made = vi.hoisted(() => {
  const hooks = new Set<(loading: { fault: Fault }) => void>()
  return {
    hooks,
    count: { games: 0 },
    tell: (fault: Fault) => hooks.forEach(hook => hook({ fault })),
    game: {
      world: {
        loading: { fault: null },
        onLoading(hook: (loading: { fault: Fault }) => void) {
          hooks.add(hook)
          return () => void hooks.delete(hook)
        },
      },
      // A world whose fault stands never shows its first image: the engine's `ready` waits.
      ready: new Promise<void>(() => {}),
      dispose: () => {},
      tune: () => {},
    },
  }
})

vi.mock('@/engine/loadEngine', () => ({ loadEngine: () => Promise.resolve({}) }))
vi.mock('@/runtime/game', () => ({ createGame: () => (made.count.games++, made.game) }))
vi.mock('@/engine/frameReadout', () => ({
  watchFrames: () => () => {},
  followEngineStats: () => ({ stop: () => {} }),
}))
vi.mock('@/engine/openProjectModules', () => ({
  followProjectModules: () => () => {},
  projectModules: {},
}))
vi.mock('./projectDocuments', () => ({
  projectDocuments: () => ({}),
  projectDataFiles: () => ({}),
}))

beforeEach(() => {
  // `as`: the game is made by a mock, which reads nothing of the project but its id.
  useProjectStore.setState({ project: { id: 'p' } as Project })
  useLevelStore.setState({ level: emptyLevel('Main') })
  startPlay()
})

afterEach(() => {
  stopPlay()
  made.hooks.clear()
})

describe('Play starting', () => {
  it('says it failed once its world’s loading stops on a fault, not starting for ever', async () => {
    const canvas = document.createElement('canvas')
    const overlay = document.createElement('div')
    document.body.append(canvas, overlay)
    const { result, unmount } = renderHook(() =>
      usePlayGame({ current: canvas }, { current: overlay }),
    )
    await waitFor(() => expect(made.count.games).toBe(1))
    expect(result.current.phase).toBe('starting')
    act(() => made.tell({ code: 'SCENE_UNREADABLE', message: 'The scene file is not valid' }))
    await waitFor(() => expect(result.current.phase).toBe('failed'))
    unmount()
    // Nothing of the game's loading is heard once Play has left.
    expect(made.hooks.size).toBe(0)
  })
})
