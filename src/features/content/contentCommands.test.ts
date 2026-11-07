import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { useProjectStore } from '@/stores/project'
import { openEntry } from './contentCommands'
import type { EntryKind } from './fileOps'

const runAction = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  runAction,
}))

beforeEach(() => {
  runAction.mockReset()
  runAction.mockResolvedValue({ ok: true, data: {} })
  useProjectStore.setState({ roles: { ...DEFAULT_ROLE_PATHS } })
})

describe('a double-click in the Content Browser', () => {
  // ADS's `filingTypeOf`: a picture filed under the skyboxes folder is a sky to whoever opens it.
  it('opens a panorama of the skyboxes folder as its sky', async () => {
    await openEntry({ path: 'Skyboxes/Dusk.png', asset: 'texture' })
    expect(runAction).toHaveBeenCalledWith('skybox.openPicture', { source: 'Skyboxes/Dusk.png' })
  })

  it('opens any other picture, an exported face and a video as themselves', async () => {
    const entries: { path: string; asset: EntryKind }[] = [
      { path: 'Images/Dusk.png', asset: 'texture' },
      { path: 'Skyboxes/Dusk/Dusk_Rt.png', asset: 'texture' },
      { path: 'Video/Dusk.mp4', asset: 'video' },
    ]
    for (const entry of entries) await openEntry(entry)
    expect(runAction.mock.calls.map(([name]) => name)).toEqual([
      'files.open',
      'files.open',
      'files.open',
    ])
  })
})
