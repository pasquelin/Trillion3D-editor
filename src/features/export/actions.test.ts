// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { GameBuild } from './buildGame'
import { EXPORT_ACTIONS } from './actions'

/** A game built with a note of its own: an engine carried whole. */
vi.mock('./buildGame', () => ({
  buildGame: async (): Promise<GameBuild> => ({
    files: new Map(),
    scripts: [],
    content: 0,
    runtime: 0,
    notes: ['the whole engine'],
  }),
}))
/** The compiles waited for with a note of theirs: an HLOD still computing. */
vi.mock('./compilesBeforeExport', () => ({
  buildAfterCompiles: async <T>(build: () => Promise<T>) => ({
    built: await build(),
    waited: { notes: ['an HLOD still computing'] },
  }),
}))
vi.mock('./unsaved', async importOriginal => ({
  ...(await importOriginal<typeof import('./unsaved')>()),
  settleUnsavedBeforeExport: async () => true,
}))

beforeAll(() => {
  registerActions(EXPORT_ACTIONS)
  useProjectStore.setState({ fs: memoryFileSystem() })
})

describe('export.game’s answer', () => {
  // An agent reads what the export did not do as asked in the answer alone.
  it('notes what the wait for the compiles noted, then what the build noted', async () => {
    const result = await runAction('export.game', { download: false })
    expect(result.ok ? result.data : result.error).toMatchObject({
      notes: ['an HLOD still computing', 'the whole engine'],
    })
  })
})
