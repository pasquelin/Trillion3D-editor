import { zipSync } from 'fflate'
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { bytesToBase64 } from '@shared/base64'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ok } from '@/testing/actions-fixtures'
import { openInStore } from '@/testing/project-fixtures'
import { encoder, readJson, readText, type FileSystem } from '@/vfs/types'
import { FILES_ACTIONS } from './actions'

const PREPARED = { task: 'task-1', jobs: ['c1'], unsourced: [], refused: [] }
const prepareModels = vi.hoisted(() => vi.fn())
vi.mock('@/features/compile/prepareModels', () => ({ prepareModels }))

const LAMP = 'Models/lamp/native/full/manifest.json'

const zipped = (files: Record<string, string>) =>
  zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, text]) => [`Lamps/${path}`, encoder.encode(text)]),
    ),
  )

const LAMPS = zipped({
  '.project.json': JSON.stringify({
    format: 't3d-project',
    version: 1,
    id: 'lamps',
    name: 'Lamps',
    description: '',
    startLevel: 'Scenes/Street.scene.json',
    created: 0,
    template: 'empty',
  }),
  'Models/lamp.glb': 'glb of the zip',
  'Scenes/Street.scene.json': JSON.stringify({ actors: [{ kind: 'model', source: LAMP }] }),
})

let fs: FileSystem

beforeAll(() => registerActions(FILES_ACTIONS))

beforeEach(() => {
  prepareModels.mockResolvedValue(PREPARED)
  fs = memoryFileSystem({ 'Models/lamp.glb': 'glb of the project', [LAMP]: '{}' })
  openInStore(fs)
})

describe('a project zip added to the open project', () => {
  it('lays its files beside the project’s, numbered where taken, its scenes following', async () => {
    const answer = await ok('project.importZip', {
      base64: bytesToBase64(LAMPS),
      into: 'open',
    })

    expect(answer).toEqual({
      into: 'open',
      added: 2,
      scenes: ['Scenes/Street.scene.json'],
      renamed: [{ from: 'Models/lamp.glb', to: 'Models/lamp 2.glb' }],
      models: PREPARED,
    })
    expect(await readText(fs, 'Models/lamp.glb')).toBe('glb of the project')
    expect(await readText(fs, 'Models/lamp 2.glb')).toBe('glb of the zip')
    expect(await readJson(fs, 'Scenes/Street.scene.json')).toEqual({
      actors: [{ kind: 'model', source: 'Models/lamp 2/native/full/manifest.json' }],
    })
    expect(await fs.stat('.project.json')).toBeNull()
    expect(prepareModels).toHaveBeenCalledWith({ scope: 'project', retry: true })
  })

  it('says a compile that could not start, the files being in all the same', async () => {
    prepareModels.mockRejectedValue(new Error('No compiler'))

    const answer = await ok('project.importZip', {
      base64: bytesToBase64(LAMPS),
      into: 'open',
    })

    expect(answer).toMatchObject({ added: 2, models: { error: 'No compiler' } })
  })

  it('is refused with no project open', async () => {
    openInStore(null)
    await expect(
      ok('project.importZip', { base64: bytesToBase64(LAMPS), into: 'open' }),
    ).rejects.toThrow(/No project is open/)
  })
})
