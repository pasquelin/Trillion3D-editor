import { describe, expect, it } from 'vitest'
import { DEFAULT_ROLE_PATHS, ROLE_MARKER, type FolderRole } from '@shared/domain/folderRole'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { encoder, joinPath, type FileSystem } from '@/vfs/types'
import type { ZippedProject } from './zip'
import { planZipMerge, zipRoleFolders } from './zipMerge'

const LAMP = 'Models/lamp/native/full/manifest.json'

const scene = (...names: string[]) =>
  JSON.stringify({ actors: names.map(source => ({ kind: 'model', source })) })

const zipOf = (
  files: Record<string, string>,
  project: Partial<ZippedProject['project']> = {},
): ZippedProject => ({
  project: {
    format: 't3d-project',
    version: 1,
    id: 'zip',
    name: 'Zip',
    description: '',
    startLevel: 'Scenes/Main.scene.json',
    created: 0,
    template: 'empty',
    ...project,
  },
  files: new Map(Object.entries(files).map(([path, text]) => [path, encoder.encode(text)])),
  folders: [],
})

/** The project's folder of each role: its default one, as a fresh project lays it. */
const defaults = async (role: FolderRole) => DEFAULT_ROLE_PATHS[role]

const plan = (fs: FileSystem, zip: ZippedProject, roles = defaults) =>
  planZipMerge(fs, zip, roles, {})

describe('a project zip laid into the open project', () => {
  it('lands its files where they were, its manifest and markers left out', async () => {
    const fs = memoryFileSystem({ 'Scenes/Mine.scene.json': '{}' })
    const merged = await plan(
      fs,
      zipOf({
        '.project.json': '{}',
        '.collections.json': '{}',
        [joinPath('Models', ROLE_MARKER)]: 'models',
        'Models/lamp.glb': 'glb',
        'Scenes/Main.scene.json': scene(LAMP),
      }),
    )

    expect([...merged.files.keys()].sort()).toEqual(['Models/lamp.glb', 'Scenes/Main.scene.json'])
    expect(merged.renamed).toEqual([])
    expect(merged.follow(LAMP)).toBeUndefined()
  })

  it('numbers what the project holds, a source with its model, and its scenes follow', async () => {
    const fs = memoryFileSystem({
      'Models/lamp.glb': 'theirs',
      [LAMP]: '{}',
      'Scenes/Main.scene.json': '{}',
    })
    const merged = await plan(
      fs,
      zipOf({ 'Models/lamp.glb': 'glb', 'Scenes/Main.scene.json': scene(LAMP) }),
    )

    expect([...merged.files.keys()].sort()).toEqual([
      'Models/lamp 2.glb',
      'Scenes/Main 2.scene.json',
    ])
    expect(merged.renamed).toEqual([
      { from: 'Models/lamp.glb', to: 'Models/lamp 2.glb' },
      { from: 'Scenes/Main.scene.json', to: 'Scenes/Main 2.scene.json' },
    ])
    // The zip's scene names the model its own source compiles to, not the project's.
    expect(merged.follow(LAMP)).toBe('Models/lamp 2/native/full/manifest.json')
    expect(merged.follow('Models/lamp.glb')).toBe('Models/lamp 2.glb')
  })

  it('numbers a source whose model folder alone the project holds', async () => {
    const fs = memoryFileSystem({ [LAMP]: '{}' })
    const merged = await plan(fs, zipOf({ 'Models/lamp.glb': 'glb' }))

    expect([...merged.files.keys()]).toEqual(['Models/lamp 2.glb'])
    expect(merged.follow(LAMP)).toBe('Models/lamp 2/native/full/manifest.json')
  })

  it('merges into a folder both hold, numbering only the file taken there', async () => {
    const fs = memoryFileSystem({ 'Images/Bricks/a.png': 'mine', 'Images/Bricks/b.png': 'mine' })
    const merged = await plan(
      fs,
      zipOf({ 'Images/Bricks/a.png': 'zip', 'Images/Bricks/c.png': 'zip' }),
    )

    expect([...merged.files.keys()].sort()).toEqual([
      'Images/Bricks/a 2.png',
      'Images/Bricks/c.png',
    ])
  })

  it('lays each file under the project’s folder of its role', async () => {
    const fs = memoryFileSystem()
    const merged = await plan(
      fs,
      zipOf({
        [joinPath('Levels', ROLE_MARKER)]: 'scenes',
        'Levels/Arena.scene.json': scene('Levels/Other.scene.json'),
      }),
    )

    expect([...merged.files.keys()]).toEqual(['Scenes/Arena.scene.json'])
    expect(merged.follow('Levels/Other.scene.json')).toBe('Scenes/Other.scene.json')
    // A label that spells the folder is no path into it.
    expect(merged.follow('Levels')).toBeUndefined()
  })

  it('migrates a zip of the old layout as its opening would', async () => {
    const fs = memoryFileSystem()
    const merged = await plan(
      fs,
      zipOf(
        {
          'project.json': '{}',
          'Content/Levels/Main.level.json': scene('Content/Models/car.glb'),
          'Content/Models/car.glb': 'glb',
        },
        { startLevel: 'Content/Levels/Main.level.json' },
      ),
    )

    expect([...merged.files.keys()].sort()).toEqual(['Models/car.glb', 'Scenes/Main.scene.json'])
    expect(merged.follow('Content/Models/car.glb')).toBe('Models/car.glb')
  })
})

describe('a zip’s role folders', () => {
  it('are its markers’, else its default folders no marker took', () => {
    const files = new Map(
      Object.entries({
        [joinPath('Art', ROLE_MARKER)]: 'image',
        'Art/a.png': '',
        'Models/b.glb': '',
      }).map(([path, text]) => [path, encoder.encode(text)]),
    )
    expect(zipRoleFolders(files)).toEqual({ image: 'Art', models: 'Models' })
  })
})
