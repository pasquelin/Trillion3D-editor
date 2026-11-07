import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { faceFileNames } from '@shared/domain/skybox'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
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
  // A sky exported as its six faces, beside a picture that only ends like one.
  const files = [
    ...faceFileNames('Dusk').map(face => `Skyboxes/Dusk/${face.name}.png`),
    'Skyboxes/Dusk.png',
    'Skyboxes/Peak_Up.png',
  ]
  useProjectStore.setState({
    roles: { ...DEFAULT_ROLE_PATHS },
    fs: memoryFileSystem(Object.fromEntries(files.map(path => [path, 'a']))),
  })
})

describe('a double-click in the Content Browser', () => {
  // ADS's `filingTypeOf`: a picture filed under the skyboxes folder is a sky to whoever opens it.
  it('opens a panorama of the skyboxes folder as its sky, a lone `_Up` picture included', async () => {
    await openEntry({ path: 'Skyboxes/Dusk.png', asset: 'texture' })
    await openEntry({ path: 'Skyboxes/Peak_Up.png', asset: 'texture' })
    expect(runAction).toHaveBeenCalledWith('skybox.openPicture', { source: 'Skyboxes/Dusk.png' })
    expect(runAction).toHaveBeenCalledWith('skybox.openPicture', { source: 'Skyboxes/Peak_Up.png' })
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
