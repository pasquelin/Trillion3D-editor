import { describe, expect, it } from 'vitest'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readJson } from '@/vfs/types'
import {
  COLLECTIONS_FILE,
  NO_COLLECTIONS,
  favoriteFolders,
  freeCollectionName,
  isFavorite,
  readCollections,
  renamedCollection,
  withCollection,
  withFavorite,
  withoutCollection,
  withoutPaths,
  withPaths,
} from './collections'
import { followStoredPaths } from './storedPaths'

const rocks = withCollection(NO_COLLECTIONS, 'Rochers', ['Images/rock.png'])

describe('the collections file', () => {
  it('reads as empty when the project has none', async () => {
    expect(await readCollections(memoryFileSystem())).toEqual(NO_COLLECTIONS)
  })

  it('names the file when it cannot be read', async () => {
    const fs = memoryFileSystem({ [COLLECTIONS_FILE]: '{ not json' })
    await expect(readCollections(fs)).rejects.toThrow(COLLECTIONS_FILE)
  })

  /** Names are case-blind: two collections a reader cannot tell apart are refused. */
  it('refuses a second collection of the same name, whatever its case', () => {
    expect(() => withCollection(rocks, 'rochers')).toThrow('already named')
    expect(freeCollectionName(rocks, 'Rochers')).toBe('Rochers 2')
  })

  it('renames and deletes a collection by its name, case-blind', () => {
    const renamed = renamedCollection(rocks, 'ROCHERS', 'Pierres')
    expect(renamed.collections.map(one => one.name)).toEqual(['Pierres'])
    expect(withoutCollection(renamed, 'pierres').collections).toEqual([])
  })

  it('keeps each path once, and takes out only what is named', () => {
    const added = withPaths(rocks, 'Rochers', ['Images/rock.png', 'Audio/hit.ogg'])
    expect(added.collections[0]?.paths).toEqual(['Images/rock.png', 'Audio/hit.ogg'])
    expect(withoutPaths(added, 'Rochers', ['Images/rock.png']).collections[0]?.paths).toEqual([
      'Audio/hit.ogg',
    ])
  })

  it('takes out what a folder holds, and nothing that only starts like it', () => {
    const added = withPaths(rocks, 'Rochers', ['Models/car/car.json', 'Models/carpet.glb'])
    expect(withoutPaths(added, 'Rochers', ['Models/car']).collections[0]?.paths).toEqual([
      'Images/rock.png',
      'Models/carpet.glb',
    ])
  })

  it('never makes the project root a favourite', () => {
    expect(() => withFavorite(NO_COLLECTIONS, '', true)).toThrow('root')
  })

  it('marks and unmarks a favourite folder', () => {
    const marked = withFavorite(NO_COLLECTIONS, 'Images/Trees', true)
    expect(isFavorite(marked, 'Images/Trees')).toBe(true)
    expect(favoriteFolders(marked)).toEqual(['Images/Trees'])
    expect(favoriteFolders(withFavorite(marked, 'Images/Trees', false))).toEqual([])
  })
})

describe('the collections file after a move', () => {
  /** A move fixes the collections up: each keeps pointing at the asset it was given. */
  it('follows a moved file, and a renamed favourite folder', async () => {
    const file = withFavorite(rocks, 'Images', true)
    const fs = memoryFileSystem({
      [COLLECTIONS_FILE]: JSON.stringify(file),
      'Textures/rock.png': 'x',
    })

    await followStoredPaths(fs, [
      { from: 'Images/rock.png', to: 'Textures/rock.png' },
      { from: 'Images', to: 'Textures' },
    ])

    const read = await readCollections(fs)
    expect(read.collections[0]?.paths).toEqual(['Textures/rock.png'])
    expect(favoriteFolders(read)).toEqual(['Textures'])
  })

  /** As every document: what names a trashed file keeps the name, so a restore finds it again. */
  it('keeps the path of a file sent to the trash', async () => {
    const fs = memoryFileSystem({
      [COLLECTIONS_FILE]: JSON.stringify(rocks),
      '.trash/Images/rock.png': 'x',
    })

    await followStoredPaths(fs, [{ from: 'Images/rock.png', to: '.trash/Images/rock.png' }])

    expect(await readJson(fs, COLLECTIONS_FILE)).toEqual(rocks)
  })
})
