import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { FILE_WRITE_ACTIONS } from '@/features/content/fileWriteActions'
import { DOCUMENT_KIND_SPECS, holdReread } from '@/features/document/documentKinds'
import { emptyLevel } from '@/model/factory'
import {
  addFoliageType,
  adoptFoliageAsset,
  foliageOf,
  removeFoliageType,
} from '@/model/foliageEdits'
import {
  foliageTypeAssetText,
  foliageTypeNameOf,
  parseFoliageTypeAsset,
} from '@/model/foliageAsset'
import type { Level } from '@/model/level'
import { assetKindOf } from '@/model/project'
import { openLevelFile, saveLevel } from '@/project/levelFiles'
import { useLogStore } from '@/stores/editor'
import {
  closeLevelDocument,
  editLevel,
  isLevelDirty,
  levelDocumentState,
  markLevelSaved,
  modelDocumentKey,
  openLevel,
  parkLevelDocument,
  rebaseLevel,
  redoLevel,
  revertLevel,
  SCENE_DOCUMENT,
  showLevelDocument,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { onFileChange, projectFs, useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { ok } from '@/testing/actions-fixtures'
import { readText } from '@/vfs/types'
import { FOLIAGE_ACTIONS } from './actions'
import { startFoliageAssetSync } from './foliageAssetSync'
import { DEFAULT_PAINTING, DEFAULT_PLACEMENT, foliageType, grassType } from './foliageDefaults'
import { templateSettings } from './foliageTemplates'

const MESH = 'Models/Pine/native/full/manifest.json'
const SCENE = 'Scenes/Main.scene.json'

const types = () => {
  const level = useLevelStore.getState().level
  return level ? foliageOf(level).types : []
}

/** Lets the sync's file reads and writes land. */
const settle = () => new Promise(resolve => setTimeout(resolve, 20))

beforeAll(() => {
  registerActions(FOLIAGE_ACTIONS)
  if (!actionNamed('files.move')) registerActions(FILE_WRITE_ACTIONS)
})

const pathOf = (made: unknown) =>
  typeof made === 'object' && made && 'path' in made ? String(made.path) : ''

beforeEach(() => {
  useProjectStore.setState({ fs: memoryFileSystem() })
  openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
})

describe('the FoliageType asset file', () => {
  it('reads back what it wrote, is known by its extension, and names its type after the file', () => {
    const settings = templateSettings('grass', MESH)
    expect(parseFoliageTypeAsset(foliageTypeAssetText(settings))).toMatchObject(settings)
    expect(() => parseFoliageTypeAsset('{"format":"other"}')).toThrow(/Not a foliage type/)
    expect(assetKindOf('Models/Foliage/Pine.foliage.json')).toBe('foliageType')
    expect(foliageTypeNameOf('Models/Foliage/Pine.foliage.json')).toBe('Pine')
  })

  it('starts from the defaults, or from a template’s', () => {
    expect(templateSettings('default').painting).toEqual(DEFAULT_PAINTING)
    expect(templateSettings('default').placement).toEqual(DEFAULT_PLACEMENT)
    expect(templateSettings('grass').painting.density).toBe(400)
    expect(templateSettings('tree').placement.alignToNormal).toBe(false)
    expect(templateSettings('rock').mesh).toBe('')
  })

  it('gives its settings to every type linked to it, and leaves the rest', () => {
    const linked = foliageType({ id: 'a', mesh: MESH, asset: 'Models/A.foliage.json' })
    const own = foliageType({ id: 'b', mesh: MESH })
    const level = addFoliageType(addFoliageType(emptyLevel('Main'), linked), own)
    const grass = templateSettings('grass', MESH)
    const next = adoptFoliageAsset(level, 'Models/A.foliage.json', grass)
    expect(foliageOf(next).types[0]?.painting.density).toBe(400)
    expect(foliageOf(next).types[1]?.painting.density).toBe(own.painting.density)
    expect(adoptFoliageAsset(next, 'Models/A.foliage.json', grass)).toBe(next)
  })

  it('keeps the grass when a type goes', () => {
    const level = addFoliageType(emptyLevel('Main'), foliageType({ id: 'a', mesh: MESH }))
    const withGrass = {
      ...level,
      foliage: { ...foliageOf(level), grass: [grassType({ id: 'g', layer: 'r', varieties: [] })] },
    }
    expect(foliageOf(removeFoliageType(withGrass, 'a')).grass).toHaveLength(1)
  })
})

describe('the FoliageType asset actions', () => {
  it('creates a file from a template, and puts it in the palette with no model yet', async () => {
    const made = await ok('foliage.createTypeAsset', { name: 'Meadow', template: 'grass' })
    const path = typeof made === 'object' && made && 'path' in made ? String(made.path) : ''
    expect(path).toMatch(/Meadow\.foliage\.json$/)
    const held = parseFoliageTypeAsset(await readText(projectFs(), path))
    expect(held.painting.density).toBe(400)
    expect(types()).toMatchObject([{ name: 'Meadow', asset: path, mesh: '' }])
    // Nothing to paint without a model.
    const painted = await runAction('foliage.paint', { points: [[0, 0]] })
    expect(painted.ok).toBe(false)
    expect((await runAction('foliage.createTypeAsset', { name: 'Meadow' })).ok).toBe(false)
  })

  it('writes a linked type’s edits, and its undo, back to its file', async () => {
    const stop = startFoliageAssetSync()
    try {
      const made = await ok('foliage.createTypeAsset', { name: 'Pine', template: 'tree' })
      const path = typeof made === 'object' && made && 'path' in made ? String(made.path) : ''
      const id = types()[0]?.id ?? ''
      await ok('foliage.updateType', { id, mesh: MESH, painting: { density: 7 } })
      await settle()
      const written = parseFoliageTypeAsset(await readText(projectFs(), path))
      expect(written).toMatchObject({ mesh: MESH, painting: { density: 7 } })
      undoLevel()
      await settle()
      expect(parseFoliageTypeAsset(await readText(projectFs(), path)).painting.density).toBe(2)
    } finally {
      stop()
    }
  })

  it('writes two quick edits in order: the file ends with the last, a slow first write and all', async () => {
    const stop = startFoliageAssetSync()
    try {
      const made = await ok('foliage.createTypeAsset', { name: 'Oak', mesh: MESH })
      const path = typeof made === 'object' && made && 'path' in made ? String(made.path) : ''
      const fs = projectFs()
      let writes = 0
      useProjectStore.setState({
        fs: {
          ...fs,
          write: async (to, data) => {
            if (++writes === 1) await settle()
            return fs.write(to, data)
          },
        },
      })
      const id = types()[0]?.id ?? ''
      await ok('foliage.updateType', { id, painting: { density: 3 } })
      await ok('foliage.updateType', { id, painting: { density: 9 } })
      await settle()
      await settle()
      expect(parseFoliageTypeAsset(await readText(fs, path)).painting.density).toBe(9)
    } finally {
      stop()
    }
  })

  it('shares a file between scenes: another scene opened takes what the file holds now', async () => {
    const stop = startFoliageAssetSync()
    try {
      const made = await ok('foliage.createTypeAsset', { name: 'Fern', mesh: MESH })
      const path = typeof made === 'object' && made && 'path' in made ? String(made.path) : ''
      const other = addFoliageType(
        emptyLevel('Other'),
        foliageType({ id: 'old', mesh: MESH, asset: path, painting: { density: 1 } }),
      )
      await ok('foliage.updateType', { id: types()[0]?.id, painting: { density: 55 } })
      await settle()
      openLevel('Scenes/Other.scene.json', other)
      await settle()
      expect(types()[0]?.painting.density).toBe(55)
      // Opened so: nothing to undo.
      expect(undoLevel()).toBe(false)
    } finally {
      stop()
    }
  })

  it('saves a scene’s own type as a file it then shares, and refuses a file twice in a palette', async () => {
    await ok('foliage.addType', { mesh: MESH, name: 'Birch' })
    const id = types()[0]?.id ?? ''
    const saved = await ok('foliage.saveTypeAsset', { id })
    const path = typeof saved === 'object' && saved && 'path' in saved ? String(saved.path) : ''
    expect(types()[0]).toMatchObject({ asset: path, name: 'Birch' })
    expect(parseFoliageTypeAsset(await readText(projectFs(), path)).mesh).toBe(MESH)
    expect((await runAction('foliage.addType', { asset: path })).ok).toBe(false)
  })
})

describe('a linked type’s file changed from outside the palette', () => {
  // Watched, as the editor's is: the sync hears what other actions write.
  beforeEach(() => useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem()) }))

  // Its own write heard back is no change from outside: taken in, ⌘Z could not take the edit back.
  it('takes its own edit back with an undo, the file following, once its write was heard', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      await settle()
      const before = types()[0]?.painting.density
      await ok('foliage.updateType', { id: types()[0]?.id, painting: { density: 13 } })
      await settle()
      expect(parseFoliageTypeAsset(await readText(projectFs(), path)).painting.density).toBe(13)
      expect(undoLevel()).toBe(true)
      await settle()
      expect(types()[0]?.painting.density).toBe(before)
      expect(parseFoliageTypeAsset(await readText(projectFs(), path)).painting.density).toBe(before)
    } finally {
      stop()
    }
  })

  // A model in front was taken for the scene: the change unheard, or taken into the model.
  it.each([
    ['before it was written', 'write'],
    ['during its read', 'read'],
  ])(
    'takes what the file holds into the scene behind a model brought in front %s',
    async (_, when) => {
      const stop = startFoliageAssetSync()
      const model = modelDocumentKey('Models/Car.glb')
      const inFront = () => {
        parkLevelDocument(model, 'Models/Car.glb', emptyLevel('Car'))
        showLevelDocument(model)
      }
      try {
        const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Fern', mesh: MESH }))
        await settle()
        const held = parseFoliageTypeAsset(await readText(projectFs(), path))
        const fs = projectFs()
        // The read of what the agent wrote: the one after its write.
        let written = false
        useProjectStore.setState({
          fs: {
            ...fs,
            write: async (file, data) => {
              written ||= when === 'read' && file === path
              await fs.write(file, data)
            },
            read: async file => {
              if (written && file === path) {
                written = false
                inFront()
              }
              return fs.read(file)
            },
          },
        })
        if (when === 'write') inFront()
        const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
        await ok('files.write', { path, text })
        await settle()
        const scene = levelDocumentState(SCENE_DOCUMENT)?.level
        expect(scene && foliageOf(scene).types[0]?.painting.density).toBe(21)
      } finally {
        stop()
        closeLevelDocument(model)
      }
    },
  )

  it('keeps writing its edits to the file once the file moved', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      const moved = path.replace('Pine.foliage.json', 'Spruce.foliage.json')
      await ok('files.move', { from: path, to: moved })
      expect(types()[0]?.asset).toBe(moved)
      await ok('foliage.updateType', { id: types()[0]?.id, painting: { density: 13 } })
      await settle()
      expect(parseFoliageTypeAsset(await readText(projectFs(), moved)).painting.density).toBe(13)
    } finally {
      stop()
    }
  })

  it('takes in what an agent wrote to the file, and never writes the old copy over it', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Fern', mesh: MESH }))
      const held = parseFoliageTypeAsset(await readText(projectFs(), path))
      const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
      await ok('files.write', { path, text })
      await settle()
      expect(types()[0]?.painting.density).toBe(21)
      const randomYaw = !held.placement.randomYaw
      await ok('foliage.updateType', { id: types()[0]?.id, placement: { randomYaw } })
      await settle()
      const written = parseFoliageTypeAsset(await readText(projectFs(), path))
      expect(written).toMatchObject({ placement: { randomYaw }, painting: { density: 21 } })
    } finally {
      stop()
    }
  })

  // The scene's file still holds the copy it was saved with, and the scene stays clean: reading it
  // again is an opening, not an edit of its types.
  it.each([
    ['opened again', () => openLevelFile(SCENE)],
    ['read again from outside', () => DOCUMENT_KIND_SPECS.level.reread?.(SCENE)],
  ])(
    '%s at its own path, takes what the file holds and never writes its old copy over it',
    async (_, again) => {
      const stop = startFoliageAssetSync()
      try {
        const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Fern', mesh: MESH }))
        await saveLevel()
        const held = parseFoliageTypeAsset(await readText(projectFs(), path))
        const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
        await ok('files.write', { path, text })
        await settle()
        expect(types()[0]?.painting.density).toBe(21)
        expect(isLevelDirty(useLevelStore.getState())).toBe(false)

        await again()
        await settle()

        expect(parseFoliageTypeAsset(await readText(projectFs(), path)).painting.density).toBe(21)
        expect(types()[0]?.painting.density).toBe(21)
        // Opened so: nothing to undo, nothing to save.
        expect(undoLevel()).toBe(false)
        expect(isLevelDirty(useLevelStore.getState())).toBe(false)
        // And the next edit is written, on top of what the file held.
        await ok('foliage.updateType', { id: types()[0]?.id, placement: { randomYaw: false } })
        await settle()
        expect(parseFoliageTypeAsset(await readText(projectFs(), path))).toMatchObject({
          placement: { randomYaw: false },
          painting: { density: 21 },
        })
      } finally {
        stop()
      }
    },
  )

  // The file is shared: what another hand wrote to it is no step of this scene to take back.
  it('keeps what an agent wrote to the file through an undo and a redo of an earlier edit', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      await ok('foliage.addType', { mesh: MESH, name: 'Birch' })
      const held = parseFoliageTypeAsset(await readText(projectFs(), path))
      const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
      const { history } = useLevelStore.getState()
      await ok('files.write', { path, text })
      await settle()
      // No step of its own: the same history, its steps rebased where they stand.
      expect(useLevelStore.getState().history).toBe(history)

      expect(undoLevel()).toBe(true)
      await settle()
      expect(types().map(type => [type.name, type.painting.density])).toEqual([['Pine', 21]])
      expect(await readText(projectFs(), path)).toBe(text)

      expect(redoLevel()).toBe(true)
      await settle()
      expect(types().map(type => type.painting.density)).toEqual([21, held.painting.density])
      expect(await readText(projectFs(), path)).toBe(text)
    } finally {
      stop()
    }
  })

  it('keeps it through « Don’t save » as well, which goes back to the scene as saved', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      markLevelSaved()
      await ok('foliage.addType', { mesh: MESH, name: 'Birch' })
      const held = parseFoliageTypeAsset(await readText(projectFs(), path))
      const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
      await ok('files.write', { path, text })
      await settle()

      revertLevel()
      await settle()
      expect(types().map(type => [type.name, type.painting.density])).toEqual([['Pine', 21]])
      expect(await readText(projectFs(), path)).toBe(text)
    } finally {
      stop()
    }
  })

  it('writes an edit its file refused again at the next change of the scene', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      const fs = projectFs()
      let refusing = true
      // The folder's permission lost, then given back.
      useProjectStore.setState({
        fs: {
          ...fs,
          write: (to, data) =>
            refusing ? Promise.reject(new Error('Permission lost')) : fs.write(to, data),
        },
      })
      await ok('foliage.updateType', { id: types()[0]?.id, painting: { density: 7 } })
      await settle()
      refusing = false
      // A change that leaves the type as it is: what it holds is still not in its file.
      await ok('foliage.addType', { mesh: MESH, name: 'Birch' })
      await settle()
      expect(parseFoliageTypeAsset(await readText(fs, path)).painting.density).toBe(7)
    } finally {
      stop()
    }
  })

  // An agent reads the scene right after its write: the answer waits, and says what it always said.
  it('answers an agent’s write only once the scene took it in, with the same answer', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Fern', mesh: MESH }))
      const fs = projectFs()
      const held = parseFoliageTypeAsset(await readText(fs, path))
      const text = foliageTypeAssetText({ ...held, painting: { ...held.painting, density: 21 } })
      // A disk answers later than the write's own promises do.
      useProjectStore.setState({
        fs: {
          ...fs,
          read: async from => {
            await settle()
            return fs.read(from)
          },
        },
      })
      const answer = await ok('files.write', { path, text })
      expect(types()[0]?.painting.density).toBe(21)
      expect(answer).toEqual({
        path,
        size: new TextEncoder().encode(text).byteLength,
        created: false,
        previous: expect.any(String),
      })
    } finally {
      stop()
    }
  })

  it('never fails a write for a reader that failed: the file is written, and the log says so', async () => {
    const stopFailing = onFileChange(({ path }) => {
      if (path === 'Notes/Plan.txt') holdReread(path, Promise.reject(new Error('Reader broke')))
    })
    try {
      const answer = await ok('files.write', { path: 'Notes/Plan.txt', text: 'Two' })
      expect(answer).toEqual({ path: 'Notes/Plan.txt', size: 3, created: true })
      expect(await readText(projectFs(), 'Notes/Plan.txt')).toBe('Two')
      expect(useLogStore.getState().entries[0]?.text).toContain('Reader broke')
    } finally {
      stopFailing()
    }
  })

  it('writes a scrub’s last step, not each one behind it, and reads no file for what it wrote', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      const fs = projectFs()
      let writes = 0
      let reads = 0
      let release = () => {}
      const held = new Promise<void>(resolve => (release = resolve))
      useProjectStore.setState({
        fs: {
          ...fs,
          write: async (to, data) => {
            if (++writes === 1) await held
            return fs.write(to, data)
          },
          read: async from => {
            reads += 1
            return fs.read(from)
          },
        },
      })
      const id = types()[0]?.id ?? ''
      for (const density of [1, 2, 3, 4, 5, 6, 7, 8])
        await ok('foliage.updateType', { id, painting: { density } })
      release()
      await settle()
      // The first was under way when the others came: only the last of them is left to land.
      expect(writes).toBe(2)
      expect(reads).toBeLessThanOrEqual(2)
      expect(parseFoliageTypeAsset(await readText(fs, path)).painting.density).toBe(8)
    } finally {
      stop()
    }
  })

  // The coalescing goes by what is queued, which another scene clears: the edit must still land.
  it('still writes an edit left waiting when another scene opens', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      const fs = projectFs()
      useProjectStore.setState({
        fs: {
          ...fs,
          write: async (to, data) => {
            await settle()
            return fs.write(to, data)
          },
        },
      })
      const id = types()[0]?.id ?? ''
      await ok('foliage.updateType', { id, painting: { density: 3 } })
      await ok('foliage.updateType', { id, painting: { density: 9 } })
      openLevel('Scenes/Other.scene.json', emptyLevel('Other'))
      await settle()
      await settle()
      await settle()
      expect(parseFoliageTypeAsset(await readText(fs, path)).painting.density).toBe(9)
    } finally {
      stop()
    }
  })

  it('writes an edit left waiting to its own project, another being open by its turn', async () => {
    const stop = startFoliageAssetSync()
    try {
      const path = pathOf(await ok('foliage.createTypeAsset', { name: 'Pine', mesh: MESH }))
      const fs = projectFs()
      let release = () => {}
      const held = new Promise<void>(resolve => (release = resolve))
      let writes = 0
      useProjectStore.setState({
        fs: {
          ...fs,
          write: async (to, data) => {
            if (++writes === 1) await held
            return fs.write(to, data)
          },
        },
      })
      const id = types()[0]?.id ?? ''
      await ok('foliage.updateType', { id, painting: { density: 3 } })
      await ok('foliage.updateType', { id, painting: { density: 9 } })
      const other = memoryFileSystem()
      useProjectStore.setState({ fs: other })
      release()
      await settle()
      expect(parseFoliageTypeAsset(await readText(fs, path)).painting.density).toBe(9)
      expect(await other.stat(path)).toBeNull()
    } finally {
      stop()
    }
  })

  it('reads a scene’s linked files side by side when it opens', async () => {
    const fs = projectFs()
    const paths = ['Models/A.foliage.json', 'Models/B.foliage.json', 'Models/C.foliage.json']
    for (const path of paths) await fs.write(path, foliageTypeAssetText(templateSettings('tree')))
    let reading = 0
    let most = 0
    useProjectStore.setState({
      fs: {
        ...fs,
        read: async from => {
          most = Math.max(most, ++reading)
          await settle()
          reading -= 1
          return fs.read(from)
        },
      },
    })
    const scene = paths.reduce(
      (level, asset, at) => addFoliageType(level, foliageType({ id: `t${at}`, mesh: MESH, asset })),
      emptyLevel('Main'),
    )
    const stop = startFoliageAssetSync()
    try {
      openLevel('Scenes/Linked.scene.json', scene)
      await settle()
      await settle()
      expect(most).toBe(paths.length)
      expect(types().map(type => type.painting.density)).toEqual(
        paths.map(() => templateSettings('tree').painting.density),
      )
    } finally {
      stop()
    }
  })

  // Each outside write of a file replaces the last: undo must not run through all of them.
  it('keeps one layer per file on each step, however often that file was written', () => {
    let level = emptyLevel('Main')
    level = addFoliageType(
      level,
      foliageType({ id: 'a', mesh: MESH, asset: 'Models/A.foliage.json' }),
    )
    openLevel('Scenes/Main.scene.json', level)
    editLevel('rename', held => ({ ...held, name: 'Renamed' }))
    const replaced = vi.fn((held: Level) => ({ ...held, name: `${held.name}!` }))
    const latest = vi.fn((held: Level) => ({ ...held, name: `${held.name}?` }))
    const other = vi.fn((held: Level) => ({ ...held, name: `${held.name}+` }))
    rebaseLevel('Models/A.foliage.json', replaced)
    rebaseLevel('Models/B.foliage.json', other)
    rebaseLevel('Models/A.foliage.json', latest)
    replaced.mockClear()
    latest.mockClear()
    other.mockClear()
    expect(undoLevel()).toBe(true)
    expect(replaced).not.toHaveBeenCalled()
    expect(latest).toHaveBeenCalledTimes(1)
    expect(other).toHaveBeenCalledTimes(1)
  })
})
