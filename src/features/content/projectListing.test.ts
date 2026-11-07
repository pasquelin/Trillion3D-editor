import { describe, expect, it } from 'vitest'
import { watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import {
  browsedIn,
  listFolders,
  projectListing,
  projectPathsKept,
  projectPathsSeen,
  projectPathsWhere,
} from './fileOps'

/** A store that counts the folders it is asked to list. */
function counted(seed: Record<string, string>): { fs: FileSystem; lists: () => number } {
  const raw = memoryFileSystem(seed)
  let lists = 0
  const fs: FileSystem = {
    ...raw,
    list: dir => {
      lists++
      return raw.list(dir)
    },
  }
  return { fs, lists: () => lists }
}

const SEED = { 'Images/a.png': 'x', 'Audio/b.wav': 'x', 'Scenes/Main.scene.json': '{}' }
const pictures = (path: string) => path.endsWith('.png')

describe('the project listing every reader shares', () => {
  // A ⌘S of the scene, a material saved: one file, whose folder and neighbours did not move.
  it('reads a file rewritten where it stands again, and walks nothing', async () => {
    const store = counted(SEED)
    const fs = watchedFileSystem(store.fs)
    const before = await projectListing(fs)
    const walked = store.lists()

    await fs.write('Scenes/Main.scene.json', '{"name":"longer"}')
    const after = await projectListing(fs)

    expect(store.lists()).toBe(walked)
    expect(after.map(entry => entry.path)).toEqual(before.map(entry => entry.path))
    const scene = after.find(entry => entry.path === 'Scenes/Main.scene.json')
    expect(scene).toMatchObject({ asset: 'level', size: '{"name":"longer"}'.length })
  })

  it('walks again for a file it does not hold, or one taken away', async () => {
    const store = counted(SEED)
    const fs = watchedFileSystem(store.fs)
    await projectListing(fs)

    await fs.write('Scenes/New.scene.json', '{}')
    expect((await projectListing(fs)).map(entry => entry.path)).toContain('Scenes/New.scene.json')

    await fs.remove('Images/a.png')
    expect((await projectListing(fs)).map(entry => entry.path)).not.toContain('Images/a.png')
  })

  it('walks again when a file written is gone by the time it is read', async () => {
    const fs = watchedFileSystem(memoryFileSystem(SEED))
    await projectListing(fs)

    await fs.write('Audio/b.wav', 'y')
    await fs.remove('Audio/b.wav')

    expect((await projectListing(fs)).map(entry => entry.path)).not.toContain('Audio/b.wav')
  })

  it('walks the project once for every reader until a file changes', async () => {
    const store = counted(SEED)
    const fs = watchedFileSystem(store.fs)
    await projectPathsWhere(fs, pictures)
    const once = store.lists()
    await Promise.all([
      projectPathsWhere(fs, pictures),
      projectPathsWhere(fs, path => path.endsWith('.wav')),
      listFolders(fs, false),
      projectListing(fs),
    ])
    expect(store.lists()).toBe(once)

    await fs.write('Images/c.png', 'x')
    expect(await projectPathsWhere(fs, pictures)).toEqual(['Images/a.png', 'Images/c.png'])
    expect(store.lists()).toBe(once * 2)
  })

  it('reads a store whose changes it is not told at every call', async () => {
    const store = counted(SEED)
    expect(await projectPathsWhere(store.fs, pictures)).toEqual(['Images/a.png'])
    await store.fs.write('Images/c.png', 'x')
    expect(await projectPathsWhere(store.fs, pictures)).toEqual(['Images/a.png', 'Images/c.png'])
  })

  it('keeps no failure', async () => {
    const raw = memoryFileSystem(SEED)
    let broken = true
    const fs = watchedFileSystem({
      ...raw,
      list: dir => (broken ? Promise.reject(new Error('gone')) : raw.list(dir)),
    })
    await expect(projectPathsWhere(fs, pictures)).rejects.toThrow('gone')
    broken = false
    expect(await projectPathsWhere(fs, pictures)).toEqual(['Images/a.png'])
  })

  // A model picker filters the same listing: a compiled model stands there by its manifest.
  it('names a compiled model by its manifest, and nothing of its cache', async () => {
    const fs = watchedFileSystem(
      memoryFileSystem({
        ...SEED,
        'Models/Robot/robot.glb': 'x',
        'Models/Robot/native/full/manifest.json': '{}',
        'Models/Robot/native/full/page-1.json': '{}',
      }),
    )
    expect(await projectPathsWhere(fs, path => path.startsWith('Models/'))).toEqual([
      'Models/Robot/native/full/manifest.json',
    ])
  })

  it('answers a mounting picker with the last listing read, before any walk', async () => {
    const fs = watchedFileSystem(memoryFileSystem(SEED))
    expect(projectPathsSeen(fs, pictures, 'png')).toBeNull()
    await projectPathsWhere(fs, pictures)
    expect(projectPathsSeen(fs, pictures, 'png')).toEqual(['Images/a.png'])
  })

  it('hands every picker of one kind the same list until a file changes', async () => {
    const fs = watchedFileSystem(memoryFileSystem(SEED))
    const first = await projectPathsKept(fs, pictures, 'png')
    expect(await projectPathsKept(fs, pictures, 'png')).toBe(first)
    await fs.write('Audio/c.wav', 'x')
    expect(await projectPathsKept(fs, pictures, 'png')).toEqual(first)
  })

  it('walks once for the browser with the trash and without it', async () => {
    const store = counted({ ...SEED, '.trash/2026/old.png': 'x' })
    const fs = watchedFileSystem(store.fs)
    const shown = await projectListing(fs, true)
    const once = store.lists()
    const hidden = await projectListing(fs)
    expect(store.lists()).toBe(once)
    expect(hidden.map(entry => entry.path)).toEqual(
      shown.map(entry => entry.path).filter(path => !path.startsWith('.trash')),
    )
  })

  it('keeps the listing through a compile writing inside a model, not through its manifest', async () => {
    const store = counted({ ...SEED, 'Models/Robot/native/full/manifest.json': '{}' })
    const fs = watchedFileSystem(store.fs)
    const before = await projectListing(fs)
    const once = store.lists()
    await fs.write('Models/Robot/native/full/page-1.bin', 'x')
    expect(await projectListing(fs)).toBe(before)
    expect(store.lists()).toBe(once)
    await fs.write('Models/Robot/native/full/manifest.json', '{ }')
    expect(await projectListing(fs)).not.toBe(before)
  })

  it('tells the browser what its folder holds, the model it lies in, or that it is gone', async () => {
    const fs = watchedFileSystem(
      memoryFileSystem({ ...SEED, 'Models/Robot/native/full/manifest.json': '{}' }),
    )
    const listing = await projectListing(fs)
    expect(browsedIn(listing, 'Images')).toEqual({
      entries: [expect.objectContaining({ path: 'Images/a.png', asset: 'texture' })],
    })
    expect(browsedIn(listing, 'Models/Robot/native')).toEqual({ model: 'Models/Robot' })
    expect(browsedIn(listing, 'Gone')).toBeNull()
  })
})
