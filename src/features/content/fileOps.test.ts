import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { onDisk } from '@/project/fileOps'
import { readText, type FileEntry } from '@/vfs/types'
import {
  browsableListing,
  freePath,
  groupLandingFolder,
  listEntries,
  listFolders,
  moveToTrash,
  originalPathOf,
  projectListing,
  sourcesGoingWith,
  sourcesMovingWith,
  sourcesRenamedBack,
  restoreFromTrash,
  splitName,
} from './fileOps'

describe('where an imported file lands', () => {
  it('keeps a folder holding a model with the models, laying their folder down marked', async () => {
    const fs = memoryFileSystem()
    useProjectStore.setState({ fs, roles: {} })

    expect(await groupLandingFolder(['Robot/scene.gltf', 'Robot/skin.png'])).toBe('Models')
    expect(await groupLandingFolder(['Walls/a.png', 'Walls/b.jpg'])).toBe('Images')
    expect(await groupLandingFolder(['Mixed/a.png', 'Mixed/b.mp3'])).toBe('')
    expect(await readText(fs, `Models/${ROLE_MARKER}`)).toBe('models\n')
    expect(useProjectStore.getState().roles).toEqual({ models: 'Models', image: 'Images' })
    useProjectStore.setState({ fs: null, roles: {} })
  })
})

describe('a name and its extension', () => {
  /** Cut at the last dot, a copy of `HUD.ui.json` came out `HUD.ui 2.json`, no longer a GUI. */
  it('keeps the two dots of every document together', () => {
    expect(splitName('Main.scene.json')).toEqual(['Main', '.scene.json'])
    expect(splitName('HUD.ui.json')).toEqual(['HUD', '.ui.json'])
    expect(splitName('character.input.json')).toEqual(['character', '.input.json'])
    expect(splitName('character.anim.json')).toEqual(['character', '.anim.json'])
    expect(splitName('Intro.seq.json')).toEqual(['Intro', '.seq.json'])
    expect(splitName('brick.png')).toEqual(['brick', '.png'])
  })
})

describe('free names', () => {
  const fs = memoryFileSystem({
    'Images/brick.png': 'a',
    'Images/brick 2.png': 'b',
    'Scenes/Main.scene.json': '{}',
    'Models/Robot/scene.gltf': '{}',
  })

  it('keeps a name nothing holds', async () => {
    expect(await freePath(onDisk(fs), 'Images/stone.png')).toBe('Images/stone.png')
  })

  it('numbers a taken name, after the numbers already taken', async () => {
    expect(await freePath(onDisk(fs), 'Images/brick.png')).toBe('Images/brick 3.png')
    expect(await freePath(onDisk(fs), 'Images/brick 2.png')).toBe('Images/brick 3.png')
  })

  it('numbers a scene before its double extension, and a folder by its name', async () => {
    expect(await freePath(onDisk(fs), 'Scenes/Main.scene.json')).toBe('Scenes/Main 2.scene.json')
    expect(await freePath(onDisk(fs), 'Models/Robot')).toBe('Models/Robot 2')
  })
})

describe('a compiled model in a listing', () => {
  const fs = memoryFileSystem({
    'Models/Hero/source.gltf': '{}',
    'Models/Hero/native/full/manifest.json': '{}',
    'Models/Hero/native/objects/a.bin': 'page',
    'Models/robot.glb': 'glb',
  })
  const paths = (entries: readonly { path: string }[]) => entries.map(entry => entry.path)

  it('is ONE asset named after its folder, carrying the manifest a scene points at', async () => {
    const [hero] = await listEntries(fs, 'Models', { groupModels: true })

    expect(hero).toMatchObject({
      path: 'Models/Hero',
      name: 'Hero',
      kind: 'file',
      asset: 'model',
      manifest: 'Models/Hero/native/full/manifest.json',
    })
  })

  it('keeps what it holds out of a walk of the project, and of its folders', async () => {
    const all = await listEntries(fs, '', { recursive: true, groupModels: true })

    expect(paths(all)).toEqual(['Models', 'Models/Hero', 'Models/robot.glb'])
    expect(await listFolders(fs, false)).toEqual(['Models'])
  })

  it('lists its inside when it is the folder asked for, and every file for a zip', async () => {
    const inside = await listEntries(fs, 'Models/Hero', { groupModels: true })
    const every = await listEntries(fs, '', { recursive: true })

    expect(paths(inside)).toEqual(['Models/Hero/native', 'Models/Hero/source.gltf'])
    expect(paths(every)).toContain('Models/Hero/native/objects/a.bin')
  })
})

describe('a walk of the project while a folder moves', () => {
  // A move's last step takes the old folder away: a walk that had found it, listing it next,
  // failed whole, and the Content Browser wrote the error to the Output Log.
  it('leaves out a folder gone under it, rather than failing', async () => {
    const files = memoryFileSystem({
      'Models/Hero/native/full/manifest.json': '{}',
      'Models/Hero/native/objects/a.bin': 'page',
      'Models/robot.glb': 'glb',
      'Vehicles/Car/native/full/manifest.json': '{}',
    })
    const fs = {
      ...files,
      list: async (dir: string) => {
        const listed = await files.list(dir)
        // Gone between the walk finding it and listing it.
        if (dir === 'Models') await files.remove('Models/Hero')
        return listed
      },
    }

    const all = await listEntries(fs, '', { recursive: true, groupModels: true })

    expect(all.map(entry => entry.path)).toEqual([
      'Models',
      'Vehicles',
      'Models/robot.glb',
      'Vehicles/Car',
    ])
    await expect(listEntries(fs, 'Models/Hero', { recursive: true })).rejects.toThrow()
  })

  // A file took both folders meanwhile: one is listed, the model's compile is read in the other.
  it('leaves out a folder a file now stands in for, its compile read or its listing', async () => {
    const files = memoryFileSystem({
      'Models/Hero/native/full/manifest.json': '{}',
      'Models/robot.glb': 'glb',
      'Props/Crate/a.glb': 'glb',
    })
    const mismatch = () => new DOMException('A file is there', 'TypeMismatchError')
    const hero: FileEntry = {
      path: 'Models/Hero',
      name: 'Hero',
      kind: 'file',
      size: 4,
      modified: 0,
    }
    const fs = {
      ...files,
      list: async (dir: string) => {
        if (dir === 'Props/Crate') throw mismatch()
        return files.list(dir)
      },
      // Hero was listed a folder; read for its compile, it is a file.
      stat: async (path: string) => {
        if (path.startsWith('Models/Hero/')) throw mismatch()
        return path === 'Models/Hero' ? hero : files.stat(path)
      },
    }

    const all = await listEntries(fs, '', { recursive: true, groupModels: true })

    expect(all.map(entry => entry.path)).toEqual(['Models', 'Props', 'Models/robot.glb'])
  })

  // Only the folder itself gone takes it out: a compile rewritten under it is a change, read again.
  it('keeps a folder still there whose compile fails to read inside it', async () => {
    const files = memoryFileSystem({
      'Models/Hero/native/full/manifest.json': '{}',
      'Models/Hero/hero.glb': 'glb',
    })
    const fs = {
      ...files,
      stat: async (path: string) => {
        if (path.startsWith('Models/Hero/native'))
          throw new DOMException('Rewritten meanwhile', 'NotFoundError')
        return files.stat(path)
      },
    }

    const all = await listEntries(fs, '', { recursive: true, groupModels: true })

    expect(all.map(entry => entry.path)).toEqual(
      expect.arrayContaining(['Models/Hero', 'Models/Hero/hero.glb']),
    )
  })
})

describe('the trash', () => {
  const now = new Date(2026, 10, 5, 14, 3, 22)

  it('moves deleted entries under .trash/<date>/<their path>, erasing nothing', async () => {
    const fs = memoryFileSystem({
      'Images/brick.png': 'pixels',
      'Scripts/Spin.ts': 'code',
      'Scripts/Old/Thing.ts': 'old',
    })
    const moved = await moveToTrash(
      fs,
      ['Images/brick.png', 'Scripts/Old', 'Scripts/Old/Thing.ts'],
      now,
    )

    expect(moved.done.map(entry => entry.to)).toEqual([
      '.trash/2026-11-05_14-03-22/Images/brick.png',
      '.trash/2026-11-05_14-03-22/Scripts/Old',
    ])
    expect(await fs.stat('Images/brick.png')).toBeNull()
    expect(await readText(fs, '.trash/2026-11-05_14-03-22/Scripts/Old/Thing.ts')).toBe('old')
    expect(await readText(fs, 'Scripts/Spin.ts')).toBe('code')
  })

  it('takes a picture’s layers file to the trash with it, and back with it', async () => {
    const fs = memoryFileSystem({ 'Images/wall.png': 'pixels', 'Images/wall.ora': 'layers' })
    const trashed = await moveToTrash(fs, ['Images/wall.png'], now)

    expect(await readText(fs, '.trash/2026-11-05_14-03-22/Images/wall.ora')).toBe('layers')
    expect(await fs.stat('Images/wall.ora')).toBeNull()

    await fs.write('Images/wall.png', 'a newer picture')
    const back = trashed.done.find(change => change.to.endsWith('wall.png'))?.to ?? ''
    await restoreFromTrash(fs, [back])

    expect(await readText(fs, 'Images/wall 2.ora')).toBe('layers')
    expect(await readText(fs, 'Images/wall 2.png')).toBe('pixels')
  })

  // Chosen together, the layers file kept its own name while the picture took a free one.
  it('brings a picture and its layers file chosen together back side by side', async () => {
    const fs = memoryFileSystem({ 'Images/wall.png': 'pixels', 'Images/wall.ora': 'layers' })
    const trashed = await moveToTrash(fs, ['Images/wall.png', 'Images/wall.ora'], now)
    await fs.write('Images/wall.png', 'a newer picture')

    await restoreFromTrash(
      fs,
      trashed.done.map(change => change.to),
    )

    expect(await readText(fs, 'Images/wall 2.png')).toBe('pixels')
    expect(await readText(fs, 'Images/wall 2.ora')).toBe('layers')
    expect(await fs.stat('Images/wall.ora')).toBeNull()
  })

  it('is left out of listings unless asked for', async () => {
    const fs = memoryFileSystem({ 'a.png': 'a' })
    await moveToTrash(fs, ['a.png'], now)
    await fs.write('b.png', 'b')

    const plain = await listEntries(fs, '', { recursive: true })
    const all = await listEntries(fs, '', { recursive: true, includeTrash: true })

    expect(plain.map(entry => entry.path)).toEqual(['b.png'])
    expect(all.some(entry => entry.path.startsWith('.trash/'))).toBe(true)
  })

  it('leaves out the files the editor keeps for itself, as ADS hides them', async () => {
    const fs = memoryFileSystem({
      [`Scenes/${ROLE_MARKER}`]: 'scenes\n',
      'Scenes/Main.scene.json': '{}',
      '.index/folder-roles.json': '{}',
    })

    const plain = await listEntries(fs, '', { recursive: true })
    const all = await listEntries(fs, '', { recursive: true, includePrivate: true })

    expect(plain.map(entry => entry.path)).toEqual(['Scenes', 'Scenes/Main.scene.json'])
    expect(all.map(entry => entry.path)).toContain(`Scenes/${ROLE_MARKER}`)
  })

  it('puts entries back where they came from, under a free name if that place is taken', async () => {
    const fs = memoryFileSystem({ 'a.png': 'first' })
    const [moved] = (await moveToTrash(fs, ['a.png'], now)).done
    await fs.write('a.png', 'second')

    const restored = await restoreFromTrash(fs, [moved?.to ?? ''])

    expect(originalPathOf(moved?.to ?? '')).toBe('a.png')
    expect(restored.done[0]?.to).toBe('a 2.png')
    expect(await readText(fs, 'a 2.png')).toBe('first')
    expect(await fs.list('.trash')).toEqual([])
  })
})

describe('a model and the file it was compiled from', () => {
  const compiled = (name: string, source?: string) => ({
    [`Models/${name}/native/full/manifest.json`]: '{}',
    ...(source ? { [`Models/${name}/.compile.json`]: JSON.stringify({ source }) } : {}),
  })
  const project = () =>
    memoryFileSystem({
      'Models/Hero.glb': 'a',
      'Models/Crate.glb': 'b',
      'Models/Loose.glb': 'c',
      ...compiled('Hero', 'Models/Hero.glb'),
      ...compiled('Twin', 'Models/Hero.glb'),
      ...compiled('Crate', 'Models/Crate.glb'),
      ...compiled('Old'),
    })
  const pathsOf = (listing: readonly { path: string }[]) => listing.map(entry => entry.path)

  it('reads as one entry in the browser, a file not compiled yet left in sight', async () => {
    const paths = pathsOf(await browsableListing(project()))

    expect(paths).toContain('Models/Hero')
    expect(paths).not.toContain('Models/Hero.glb')
    expect(paths).toContain('Models/Loose.glb')
    expect(paths).toContain('Models/Old')
  })

  it('stays two entries for what picks a file', async () => {
    expect(pathsOf(await projectListing(project()))).toContain('Models/Hero.glb')
  })

  it('leaves together, the model alone or inside a folder', async () => {
    const listing = await projectListing(project())

    expect(sourcesGoingWith(listing, ['Models/Crate'])).toEqual(['Models/Crate.glb'])
    expect(sourcesGoingWith(listing, ['Models'])).toContain('Models/Crate.glb')
  })

  it('leaves a source another model still records', async () => {
    const listing = await projectListing(project())

    expect(sourcesGoingWith(listing, ['Models/Hero'])).toEqual([])
    expect(sourcesGoingWith(listing, ['Models/Hero', 'Models/Twin'])).toEqual(['Models/Hero.glb'])
  })

  it('stays one entry in the trash, and comes back as it left', async () => {
    const fs = memoryFileSystem({
      '.trash/stamp/Models/Hero.glb': 'a',
      '.trash/stamp/Models/Hero/native/full/manifest.json': '{}',
      '.trash/stamp/Models/Hero/.compile.json': JSON.stringify({ source: 'Models/Hero.glb' }),
    })

    expect(pathsOf(await browsableListing(fs, true))).not.toContain('.trash/stamp/Models/Hero.glb')
    expect(sourcesMovingWith(await projectListing(fs, true), ['.trash/stamp/Models/Hero'])).toEqual(
      ['.trash/stamp/Models/Hero.glb'],
    )
  })

  it('says which model must learn the new name of a source that came back under another', async () => {
    const listing = await projectListing(
      memoryFileSystem({
        '.trash/stamp/Models/Hero.glb': 'a',
        '.trash/stamp/Models/Hero/native/full/manifest.json': '{}',
        '.trash/stamp/Models/Hero/.compile.json': JSON.stringify({ source: 'Models/Hero.glb' }),
      }),
      true,
    )
    const model = { from: '.trash/stamp/Models/Hero', to: 'Models/Hero' }
    const source = { from: '.trash/stamp/Models/Hero.glb', to: 'Models/Hero 2.glb' }

    expect(sourcesRenamedBack(listing, [model, source])).toEqual([
      { model: 'Models/Hero', source: 'Models/Hero 2.glb' },
    ])
    expect(sourcesRenamedBack(listing, [model, { ...source, to: 'Models/Hero.glb' }])).toEqual([])
  })

  it('leaves a source kept elsewhere in sight, and in place when the model goes', async () => {
    const fs = memoryFileSystem({
      'Imports/Chest.glb': 'a',
      ...compiled('Chest', 'Imports/Chest.glb'),
    })

    expect(pathsOf(await browsableListing(fs))).toContain('Imports/Chest.glb')
    expect(sourcesGoingWith(await projectListing(fs), ['Models/Chest'])).toEqual([])
  })

  it('takes no source that is already gone', async () => {
    const fs = memoryFileSystem(compiled('Lost', 'Models/Lost.glb'))

    expect(sourcesGoingWith(await projectListing(fs), ['Models/Lost'])).toEqual([])
  })
})
