// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, renderHook, waitFor } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { useProjectFileUrl } from './useProjectFileUrl'

// The worker serving project files is started by the page; here it is up at once.
vi.mock('@/vfs/projectUrls', async importOriginal => ({
  ...(await importOriginal<typeof import('@/vfs/projectUrls')>()),
  startProjectUrls: async () => undefined,
}))

const WALL = 'Textures/Wall.png'

const project = (id: string): ProjectRecord => ({
  id,
  name: id,
  storage: 'opfs',
  created: 0,
  opened: 0,
})

beforeEach(() => useProjectStore.setState({ record: project('project-a') }))

describe('a project file’s URL for a picture on screen', () => {
  // Kept by the path alone, a picture showed the project left behind's file, or nothing.
  it('follows another project opened, its file of the same path', async () => {
    const { result } = renderHook(() => useProjectFileUrl(WALL, 0))
    await waitFor(() => expect(result.current).toContain(`/@project/project-a/${WALL}`))

    act(() => useProjectStore.setState({ record: project('project-b') }))

    expect(result.current).toContain(`/@project/project-b/${WALL}`)
  })

  it('is none once no project is open, rather than an address that names none', async () => {
    const { result } = renderHook(() => useProjectFileUrl(WALL, 0))
    await waitFor(() => expect(result.current).not.toBeNull())

    act(() => useProjectStore.setState({ record: null }))

    expect(result.current).toBeNull()
  })
})
