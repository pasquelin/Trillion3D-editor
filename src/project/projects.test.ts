import { describe, expect, it, vi } from 'vitest'
import { PROJECT_FILE, Project } from '@/model/project'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import { updateProject } from './projects'

vi.mock('@/vfs/database', () => ({
  STORES: { projects: 'projects', settings: 'settings' },
  dbAll: () => Promise.resolve([]),
  dbGet: () => Promise.resolve(undefined),
  dbPut: () => Promise.resolve(),
  dbDelete: () => Promise.resolve(),
}))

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
})
