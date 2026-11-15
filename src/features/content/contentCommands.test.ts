import { beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_ROLE_PATHS } from '@shared/domain/folderRole'
import { faceFileNames } from '@shared/domain/skybox'
import { settle, useDialogStore } from '@/features/shell/dialogStore'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { projectOfModules } from '@/testing/project-fixtures'
import { openEntries, openEntry, openProjectAsset, placeModel } from './contentCommands'
import type { EntryKind } from './fileOps'

const runAction = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  runAction,
}))

const MANIFEST = 'Models/Hero/native/full/manifest.json'

beforeEach(() => {
  runAction.mockReset()
  runAction.mockResolvedValue({ ok: true, data: {} })
  // A sky exported as its six faces, beside a picture that only ends like one; a compiled model,
  // and one thrown away.
  const files = [
    ...faceFileNames('Dusk').map(face => `Skyboxes/Dusk/${face.name}.png`),
    'Skyboxes/Dusk.png',
    'Skyboxes/Peak_Up.png',
    MANIFEST,
    `.trash/stamp/${MANIFEST}`,
  ]
  useProjectStore.setState({
    project: null,
    roles: { ...DEFAULT_ROLE_PATHS },
    fs: memoryFileSystem(Object.fromEntries(files.map(path => [path, 'a']))),
  })
})

describe('a selection opened', () => {
  it('opens a compiled model in its tab, and leaves the scene alone', async () => {
    await openEntry({ path: 'Models/Hero', asset: 'model', manifest: MANIFEST })

    expect(runAction).toHaveBeenCalledWith('model.open', { model: 'Models/Hero' })
    expect(runAction).toHaveBeenCalledOnce()
  })

  it('opens nothing from the trash', async () => {
    const manifest = `.trash/stamp/${MANIFEST}`
    await openEntry({ path: '.trash/stamp/Models/Hero', asset: 'model', manifest })

    expect(runAction).not.toHaveBeenCalled()
  })

  it('opens every file of it, and enters no folder on the way', async () => {
    await openEntries([
      { path: 'Models/Hero', asset: 'model', manifest: MANIFEST },
      { path: 'Images', asset: 'folder' },
      { path: 'Images/Moss.png', asset: 'texture' },
    ])

    expect(runAction.mock.calls.map(([name]) => name)).toEqual(['model.open', 'files.open'])
  })

  it('enters a folder alone, and the last of several', async () => {
    await openEntries([
      { path: 'Images', asset: 'folder' },
      { path: 'Sounds', asset: 'folder' },
    ])

    expect(runAction.mock.calls).toEqual([['content.view', { folder: 'Sounds' }]])
  })
})

// The Outliner's rows open what an actor is made of through the same door.
describe('an asset opened by its path', () => {
  it('opens a compiled model by its folder in its tab, any other file by files.open', async () => {
    await openProjectAsset('Models/Hero', true)
    await openProjectAsset('Models/Car.glb#images/2.png', false)

    expect(runAction.mock.calls).toEqual([
      ['model.open', { model: 'Models/Hero' }],
      ['files.open', { path: 'Models/Car.glb#images/2.png' }],
    ])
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

  // The sky switched off by the project: the panorama is the picture it is, opened as one.
  it('opens a panorama of the skyboxes folder as a picture while the sky is off', async () => {
    useProjectStore.setState({ project: projectOfModules({ sky: false }) })

    await openEntry({ path: 'Skyboxes/Dusk.png', asset: 'texture' })

    expect(runAction.mock.calls).toEqual([['files.open', { path: 'Skyboxes/Dusk.png' }]])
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

describe('a file of a module switched off', () => {
  // Its file stays listed: opened, it says the module is off and offers where to switch it on.
  it('opens nothing and offers the Modules window, which a yes opens', async () => {
    useProjectStore.setState({ project: projectOfModules({ physics: false }) })
    useDialogStore.setState({ stack: [] })

    const opening = openProjectAsset('Models/Hero.physics.json', false)
    await vi.waitFor(() => expect(useDialogStore.getState().stack.at(-1)?.kind).toBe('confirm'))
    const question = useDialogStore.getState().stack.at(-1)
    if (question?.kind !== 'confirm') throw new Error('no question was asked')
    expect(question.message).toContain('Physique')
    settle(question, true)
    await opening

    expect(useDialogStore.getState().stack.map(item => item.kind)).toEqual(['modules'])
    expect(runAction).not.toHaveBeenCalled()
  })

  it('opens a file of a module left on as ever', async () => {
    useProjectStore.setState({ project: projectOfModules({ sky: false }) })

    await openProjectAsset('Models/Hero.physics.json', false)

    expect(runAction).toHaveBeenCalledWith('files.open', { path: 'Models/Hero.physics.json' })
  })
})
