// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { FILES_BURST_MS } from '@/hooks/useFilesSettled'
import { rememberRemoteAssets } from '@/project/remoteAssets'
import { watchedFileSystem } from '@/stores/project'
import { act, renderHook } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { useHeldAssets } from './useHeldAssets'

const ASSETS = ['mesh']

beforeEach(() => vi.useFakeTimers())

afterEach(() => {
  vi.useRealTimers()
  openInStore(null)
})

describe('a tile of the library', () => {
  it('wakes when the index names a file', async () => {
    const fs = watchedFileSystem(memoryFileSystem())
    openInStore(fs)
    const { result } = renderHook(() => useHeldAssets(ASSETS))
    await act(() => vi.advanceTimersByTimeAsync(FILES_BURST_MS * 2))
    expect(result.current).toEqual(new Map())

    // The file, then its line: the index's write is what wakes the tile (`createJobManager`).
    await fs.write('Models/robot.glb', new Uint8Array([1]))
    await rememberRemoteAssets(fs, [{ assetId: 'mesh', path: 'Models/robot.glb' }])
    await act(() => vi.advanceTimersByTimeAsync(FILES_BURST_MS * 2))

    expect(result.current).toEqual(new Map([['mesh', 'Models/robot.glb']]))
  })
})
