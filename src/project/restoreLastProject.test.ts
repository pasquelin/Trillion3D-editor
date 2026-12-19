import { beforeEach, describe, expect, it, vi } from 'vitest'
import { PROJECT_FILE, Project } from '@/model/project'
import { emptyLevel } from '@/model/factory'
import { closeLevelDocuments, openLevel } from '@/stores/level'
import { useProjectStore, type ProjectRecord } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { dbPut } from '@/vfs/database'
import type { FileSystem } from '@/vfs/types'
import { adoptOpfsProject, restoreLastProject } from './projects'

/** The last project opened: the one the editor reopens as it starts. */
const last: ProjectRecord = { id: 'last', name: 'Last', storage: 'opfs', created: 0, opened: 5 }

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([last]),
  dbGet: () => Promise.resolve(undefined),
  dbPut: vi.fn(() => Promise.resolve()),
  dbDelete: () => Promise.resolve(),
}))

vi.mock('@/stores/level', async importOriginal => ({
  ...(await importOriginal<typeof import('@/stores/level')>()),
  closeLevelDocuments: vi.fn(),
  openLevel: vi.fn(),
}))

/** The last project's files, every reading held until the test lets them go. */
const slow = vi.hoisted(() => {
  const held: { files: FileSystem | null } = { files: null }
  return held
})
vi.mock('@/vfs/handleFs', () => {
  // Never read: `handleFileSystem` below answers with the test's files whatever it is handed.
  const folder = { getDirectoryHandle: () => Promise.resolve(folder) }
  return {
    opfsRoot: () => Promise.resolve(folder),
    handleFileSystem: () => slow.files,
    persistStorage: () => Promise.resolve(true),
    ensureFolderAccess: () => Promise.resolve(true),
    pickFolder: () => Promise.reject(new Error('no picker here')),
  }
})

const manifest = (id: string, name: string) =>
  Project.parse({
    format: 't3d-project',
    version: 1,
    id,
    name,
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 0,
    template: 'blank',
  })

/** `files`, each call waiting for `release`; `reached` settles at the first call. */
function heldFiles(files: FileSystem) {
  let release = () => {}
  let reach = () => {}
  const gate = new Promise<void>(resolve => (release = resolve))
  const reached = new Promise<void>(resolve => (reach = resolve))
  const after =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      reach()
      await gate
      return call(...args)
    }
  const held: FileSystem = {
    storage: files.storage,
    list: after(dir => files.list(dir)),
    stat: after(path => files.stat(path)),
    read: after(path => files.read(path)),
    write: after((path, data) => files.write(path, data)),
    mkdir: after(path => files.mkdir(path)),
    remove: after(path => files.remove(path)),
  }
  return { held, reached, release }
}

/** A project the person opened while the last one was read. */
const other: ProjectRecord = { id: 'other', name: 'Other', storage: 'opfs', created: 1, opened: 9 }

/** The last project's record written again, as its opening does once it shows it. */
const lastFiled = ['projects', expect.objectContaining({ id: last.id })]

beforeEach(() => {
  vi.mocked(dbPut).mockClear()
  vi.mocked(dbPut).mockImplementation(() => Promise.resolve())
  vi.mocked(closeLevelDocuments).mockClear()
  vi.mocked(openLevel).mockClear()
  useProjectStore.setState({ record: null, project: null, fs: null, known: false, opening: false })
})

/** A gate: `reached` settles when `hold` is first awaited, `hold` waits for `release`. */
function gate() {
  let release = () => {}
  let reach = () => {}
  const opened = new Promise<void>(resolve => (release = resolve))
  const reached = new Promise<void>(resolve => (reach = resolve))
  const hold = (): Promise<void> => {
    reach()
    return opened
  }
  return { hold, reached, release }
}

/** The scene both projects start on, at the same path. */
const SCENE = 'Scenes/Main.scene.json'
const withScene = (id: string, name: string) => ({
  [PROJECT_FILE]: JSON.stringify(manifest(id, name)),
  [SCENE]: JSON.stringify(emptyLevel('Main')),
})

describe('the reopening of the last project at start', () => {
  // The start screen's way out lets a person open another project while the last one is read.
  it('gives way to a project opened while it was reading', async () => {
    const gated = heldFiles(
      memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(manifest('last', 'Last')) }),
    )
    slow.files = gated.held

    const restoring = restoreLastProject()
    await gated.reached
    const otherFiles = memoryFileSystem({})
    useProjectStore.setState({ record: other, project: manifest('other', 'Other'), fs: otherFiles })
    gated.release()
    await restoring

    expect(useProjectStore.getState()).toMatchObject({ record: other, fs: otherFiles })
    expect(dbPut).not.toHaveBeenCalledWith(...lastFiled)
    expect(closeLevelDocuments).not.toHaveBeenCalled()
  })

  it('opens the last project when nothing opened meanwhile', async () => {
    const gated = heldFiles(
      memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(manifest('last', 'Last')) }),
    )
    slow.files = gated.held

    const restoring = restoreLastProject()
    await gated.reached
    gated.release()
    await restoring

    expect(useProjectStore.getState()).toMatchObject({
      record: { id: 'last' },
      project: { id: 'last' },
      opening: false,
    })
    expect(dbPut).toHaveBeenCalledWith(...lastFiled)
    expect(closeLevelDocuments).toHaveBeenCalledTimes(1)
  })

  it('leaves alone a project already open', async () => {
    useProjectStore.setState({ record: other, project: manifest('other', 'Other') })

    await restoreLastProject()

    expect(useProjectStore.getState().record).toBe(other)
    expect(dbPut).not.toHaveBeenCalledWith(...lastFiled)
  })

  // The way out shows the start page while the reopening is stuck; a project opened then answers it.
  it('says the reopening is known once a project shows', async () => {
    slow.files = memoryFileSystem(withScene('other', 'Other'))

    await adoptOpfsProject('other', manifest('other', 'Other'))

    expect(useProjectStore.getState()).toMatchObject({ known: true, opening: false })
  })

  it('stops when another project opens while its record is written', async () => {
    slow.files = memoryFileSystem(withScene('last', 'Last'))
    const writing = gate()
    vi.mocked(dbPut).mockImplementation((_store, value) =>
      // Typed `unknown` by the database: here always a project's record.
      (value as ProjectRecord).id === 'last' ? writing.hold() : Promise.resolve(),
    )

    const restoring = restoreLastProject()
    await writing.reached
    slow.files = memoryFileSystem(withScene('other', 'Other'))
    await adoptOpfsProject('other', manifest('other', 'Other'))
    writing.release()
    await restoring

    expect(useProjectStore.getState().record).toMatchObject({ id: 'other' })
    expect(closeLevelDocuments).toHaveBeenCalledTimes(1)
    expect(openLevel).toHaveBeenCalledTimes(1)
  })

  it('opens no scene of its own once another project opened after it was shown', async () => {
    const lastFiles = memoryFileSystem(withScene('last', 'Last'))
    const reading = gate()
    // The last project's scene is read slowly once it shows: another project opens meanwhile.
    slow.files = {
      ...lastFiles,
      read: async path => {
        if (path === SCENE && useProjectStore.getState().record?.id === 'last') await reading.hold()
        return lastFiles.read(path)
      },
    }

    const restoring = restoreLastProject()
    await reading.reached
    slow.files = memoryFileSystem(withScene('other', 'Other'))
    await adoptOpfsProject('other', manifest('other', 'Other'))
    vi.mocked(openLevel).mockClear()
    reading.release()
    await restoring

    expect(useProjectStore.getState().record).toMatchObject({ id: 'other' })
    expect(openLevel).not.toHaveBeenCalled()
  })
})
