import { describe, expect, it } from 'vitest'
import { ROLE_MARKER } from '@shared/domain/folderRole'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText } from '@/vfs/types'
import {
  freePath,
  groupLandingFolder,
  listEntries,
  listFolders,
  moveToTrash,
  originalPathOf,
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
    expect(await freePath(fs, 'Images/stone.png')).toBe('Images/stone.png')
  })

  it('numbers a taken name, after the numbers already taken', async () => {
    expect(await freePath(fs, 'Images/brick.png')).toBe('Images/brick 3.png')
    expect(await freePath(fs, 'Images/brick 2.png')).toBe('Images/brick 3.png')
  })

  it('numbers a scene before its double extension, and a folder by its name', async () => {
    expect(await freePath(fs, 'Scenes/Main.scene.json')).toBe('Scenes/Main 2.scene.json')
    expect(await freePath(fs, 'Models/Robot')).toBe('Models/Robot 2')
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
