import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { faceFileNames } from '@shared/domain/skybox'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { openEntries, openEntry, placeModel } from './contentCommands'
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

const MANIFEST = 'Models/Hero/native/full/manifest.json'

describe('a selection opened', () => {
  it('opens a compiled model in its tab, and leaves the scene alone', async () => {
    await openEntry({ path: 'Models/Hero', asset: 'model', manifest: MANIFEST })

    expect(runAction).toHaveBeenCalledWith('character.open', { model: MANIFEST })
    expect(runAction).toHaveBeenCalledOnce()
  })

  it('opens nothing from the trash', async () => {
    await openEntry({ path: '.trash/stamp/Hero', asset: 'model', manifest: MANIFEST })

    expect(runAction).not.toHaveBeenCalled()
  })

  it('opens every file of it, and enters no folder on the way', async () => {
    await openEntries([
      { path: 'Models/Hero', asset: 'model', manifest: MANIFEST },
      { path: 'Images', asset: 'folder' },
      { path: 'Images/Moss.png', asset: 'texture' },
    ])

    expect(runAction.mock.calls.map(([name]) => name)).toEqual(['character.open', 'files.open'])
  })

  it('enters a folder alone, and the last of several', async () => {
    await openEntries([
      { path: 'Images', asset: 'folder' },
      { path: 'Sounds', asset: 'folder' },
    ])

    expect(runAction.mock.calls).toEqual([['content.view', { folder: 'Sounds' }]])
  })
})

describe('a model placed', () => {
  it('stands in the scene', async () => {
    await placeModel(MANIFEST)

    expect(runAction.mock.calls.map(([name]) => name)).toEqual(['level.addActor'])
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
