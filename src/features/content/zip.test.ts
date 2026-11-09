import { zipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import type { Project } from '@/model/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { encoder, readText, walkFiles } from '@/vfs/types'
import { projectFromZip, writeFiles, zipFolder } from './zip'

const PROJECT: Project = {
  format: 't3d-project',
  version: 1,
  id: 'p_demo',
  name: 'Demo',
  description: '',
  startLevel: 'Scenes/Main.scene.json',
  created: 1,
  template: 'blank',
}

const PICTURE = new Uint8Array([137, 80, 78, 71, 0, 255, 1, 2])

describe('project zips', () => {
  it('come back whole from an export, empty folders and role markers kept, the trash, the cache and the AI inputs left out', async () => {
    const source = memoryFileSystem({
      '.project.json': JSON.stringify(PROJECT),
      'Scenes/Main.scene.json': '{"name":"Main"}',
      [`Scenes/${ROLE_MARKER}`]: 'scenes\n',
      'Scripts/Spin.ts': 'export default {}',
      'Images/brick.png': PICTURE,
      '.index/folder-roles.json': '{}',
      '.trash/2026-11-05_10-00-00/old.png': PICTURE,
      '.ai/brick regenerate.png': PICTURE,
    })
    await source.mkdir('Audio')

    const { bytes, count } = await zipFolder(source)
    const { project, files, folders } = await projectFromZip(bytes)
    const target = memoryFileSystem()
    await writeFiles(target, files, folders)

    expect(count).toBe(5)
    expect(project).toEqual(PROJECT)
    expect((await walkFiles(target)).map(entry => entry.path)).toEqual([
      '.project.json',
      'Images/brick.png',
      `Scenes/${ROLE_MARKER}`,
      'Scenes/Main.scene.json',
      'Scripts/Spin.ts',
    ])
    expect(await readText(target, 'Scripts/Spin.ts')).toBe('export default {}')
    expect(await target.read('Images/brick.png')).toEqual(PICTURE)
    expect((await target.stat('Audio'))?.kind).toBe('folder')
    expect(await target.stat('.trash')).toBeNull()
    expect(await target.stat('.index')).toBeNull()
    expect(await target.stat('.ai')).toBeNull()
  })

  it('are read from the one top folder a zipping tool wrapped them in', async () => {
    const bytes = zipSync({
      'Demo/.project.json': encoder.encode(JSON.stringify(PROJECT)),
      'Demo/Scripts/Spin.ts': encoder.encode('code'),
      '__MACOSX/Demo/._project.json': encoder.encode('noise'),
    })

    const { files } = await projectFromZip(bytes)

    expect([...files.keys()].sort()).toEqual(['.project.json', 'Scripts/Spin.ts'])
  })

  it('are refused when they hold no project', async () => {
    const bytes = zipSync({ 'textures/brick.png': PICTURE })

    await expect(projectFromZip(bytes)).rejects.toThrow(/no \.project\.json/)
  })

  it('are read with the project.json a zip made before the dotted manifest carries', async () => {
    const bytes = zipSync({
      'project.json': encoder.encode(JSON.stringify(PROJECT)),
      'Content/Scripts/Spin.ts': encoder.encode('code'),
    })

    const { project, files } = await projectFromZip(bytes)

    expect(project).toEqual(PROJECT)
    expect([...files.keys()].sort()).toEqual(['Content/Scripts/Spin.ts', 'project.json'])
  })
})
