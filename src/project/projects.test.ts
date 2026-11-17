import { describe, expect, it, vi } from 'vitest'
import { createActor, emptyLevel } from '@/model/factory'
import { PROJECT_FILE, Project } from '@/model/project'
import { useLevelStore } from '@/stores/level'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson, type FileSystem } from '@/vfs/types'
import { adoptOpfsProject, updateProject } from './projects'

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([]),
  dbGet: () => Promise.resolve(undefined),
  dbPut: () => Promise.resolve(),
  dbDelete: () => Promise.resolve(),
}))

/** The files a project of the browser's storage opens on: the browser's folders stand aside. */
const storage = vi.hoisted(() => {
  const held: { files: FileSystem | null } = { files: null }
  return held
})
vi.mock('@/vfs/handleFs', () => {
  // Never read: `handleFileSystem` below answers with the test's files whatever it is handed.
  const folder = { getDirectoryHandle: () => Promise.resolve(folder) }
  return {
    opfsRoot: () => Promise.resolve(folder),
    handleFileSystem: () => storage.files,
    persistStorage: () => Promise.resolve(true),
    ensureFolderAccess: () => Promise.resolve(true),
    pickFolder: () => Promise.reject(new Error('no picker here')),
  }
})

const project = Project.parse({
  format: 't3d-project',
  version: 1,
  id: 'p',
  name: 'Game',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 0,
  template: 'blank',
})

describe('a change of the project’s manifest', () => {
  // A rename and a start scene set together, by a person and an agent: both reach the file.
  it('keeps two changes made together', async () => {
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project) })
    useProjectStore.setState({
      project,
      fs,
      record: { id: 'p', name: 'Game', storage: 'opfs', created: 0, opened: 0 },
    })

    await Promise.all([
      updateProject({ name: 'Renamed' }),
      updateProject({ startLevel: 'Scenes/Other.scene.json' }),
    ])

    const written = Project.parse(await readJson(fs, PROJECT_FILE))
    expect(written).toMatchObject({ name: 'Renamed', startLevel: 'Scenes/Other.scene.json' })
    expect(useProjectStore.getState().project).toMatchObject(written)
  })

  // A newer editor's module, unknown to this one, goes on being switched off in the file.
  it('writes a module off and back on, the names it does not know kept', async () => {
    const held = { ...project, modules: { water: false } }
    const fs = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(held) })
    useProjectStore.setState({
      project: Project.parse(held),
      fs,
      record: { id: 'p', name: 'Game', storage: 'opfs', created: 0, opened: 0 },
    })

    await updateProject({ modules: { physics: false } })
    expect(await readJson(fs, PROJECT_FILE)).toMatchObject({
      modules: { water: false, physics: false },
    })

    await updateProject({ modules: { physics: true } })
    expect(Project.parse(await readJson(fs, PROJECT_FILE)).modules).toEqual({ water: false })
    expect(useProjectStore.getState().project?.modules).toEqual({ water: false })
  })
})

// The centre offers its template library only once this settles: shown before, it flashes.
describe('a project opening', () => {
  it('says it is opening until its start scene is read, then that it is done', async () => {
    const scene = JSON.stringify(emptyLevel('Main'))
    storage.files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project),
      [project.startLevel]: scene,
    })
    const openingAsTheSceneArrives: boolean[] = []
    const stop = useLevelStore.subscribe(state => {
      if (state.path) openingAsTheSceneArrives.push(useProjectStore.getState().opening)
    })

    await adoptOpfsProject('p', project)
    stop()

    expect(openingAsTheSceneArrives[0]).toBe(true)
    expect(useLevelStore.getState().path).toBe(project.startLevel)
    expect(useProjectStore.getState().opening).toBe(false)
  })

  it('is done at once when the start scene is missing: the project opens empty', async () => {
    storage.files = memoryFileSystem({ [PROJECT_FILE]: JSON.stringify(project) })

    await adoptOpfsProject('p', project)

    expect(useProjectStore.getState()).toMatchObject({ opening: false, project: { id: 'p' } })
    expect(useLevelStore.getState().path).toBeNull()
  })

  // Laid by the settlement, after the roles were first read: a new avatar goes there at once.
  it('knows the avatars folder its settlement laid', async () => {
    const level = emptyLevel('Main')
    const start = { ...createActor('playerStart'), id: 'start', name: 'Player_Module' }
    const arm = { ...createActor('group'), id: 'arm', name: 'ArmCamera', parentId: start.id }
    const lens = { ...createActor('camera'), id: 'camera', parentId: arm.id }
    storage.files = memoryFileSystem({
      [PROJECT_FILE]: JSON.stringify(project),
      // As scenes were written before avatars: the start holds its arm and camera.
      [project.startLevel]: JSON.stringify({ ...level, version: 2, actors: [start, arm, lens] }),
    })

    await adoptOpfsProject('p', project)

    expect(useProjectStore.getState().roles.avatars).toBe('Avatars')
  })
})
