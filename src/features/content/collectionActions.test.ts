import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { COLLECTIONS_FILE, readCollections } from '@/project/collections'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { CONTENT_COLLECTION_ACTIONS } from './collectionActions'
import { kindFilters } from './contentFilters'
import { useContentStore } from './contentStore'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

const HERO = 'Models/Hero/native/full/manifest.json'

beforeAll(() => {
  if (!actionNamed('content.view')) registerActions(CONTENT_VIEW_ACTIONS)
  if (!actionNamed('content.collections')) registerActions(CONTENT_COLLECTION_ACTIONS)
})

let fs: FileSystem

beforeEach(() => {
  fs = memoryFileSystem({
    'Images/brick.png': 'a',
    'Audio/hit.ogg': 'b',
    [HERO]: '{}',
  })
  useProjectStore.setState({ fs })
  useContentStore.setState({ browsedCollection: null })
})

const run = (name: string, input: Record<string, unknown>) => runAction(name, input, 'ui')

describe('collections, by action', () => {
  it('makes a collection holding files, and lists the paths that lead nowhere', async () => {
    await run('content.createCollection', { name: 'Rochers', paths: ['Images/brick.png'] })
    await fs.remove('Images/brick.png')

    const listed = await run('content.collections', {})

    expect(listed).toEqual({
      ok: true,
      data: {
        favorites: [],
        collections: [
          { name: 'Rochers', paths: ['Images/brick.png'], missing: ['Images/brick.png'] },
        ],
      },
    })
  })

  /** The path a scene stores and the browser's drag carries: the model's manifest. */
  it('keeps a compiled model by its manifest, and refuses a folder', async () => {
    await run('content.createCollection', { name: 'Set' })

    await run('content.addToCollection', { name: 'Set', paths: ['Models/Hero'] })
    const folder = await run('content.addToCollection', { name: 'set', paths: ['Images'] })

    expect((await readCollections(fs)).collections[0]?.paths).toEqual([HERO])
    expect(folder.ok).toBe(false)
  })

  it('takes out everything held under a folder given', async () => {
    await run('content.createCollection', { name: 'Set', paths: ['Models/Hero', 'Audio/hit.ogg'] })

    await run('content.removeFromCollection', { name: 'Set', paths: ['Models/Hero'] })

    expect((await readCollections(fs)).collections[0]?.paths).toEqual(['Audio/hit.ogg'])
  })

  /** The browser follows the collection it shows, as it follows a moved folder. */
  it('shows a collection, follows it when renamed and leaves it when deleted', async () => {
    await run('content.createCollection', { name: 'Rochers' })
    await run('content.view', { collection: 'rochers' })
    expect(useContentStore.getState().browsedCollection).toBe('Rochers')

    await run('content.renameCollection', { name: 'Rochers', to: 'Pierres' })
    expect(useContentStore.getState().browsedCollection).toBe('Pierres')

    await run('content.deleteCollection', { name: 'Pierres' })
    expect(useContentStore.getState().browsedCollection).toBeNull()
  })

  it('refuses to show a collection the project does not hold', async () => {
    const answer = await run('content.view', { collection: 'Nowhere' })

    expect(answer.ok).toBe(false)
    expect(useContentStore.getState().browsedCollection).toBeNull()
  })

  it('leaves the collection when a folder is browsed', async () => {
    await run('content.createCollection', { name: 'Rochers' })
    await run('content.view', { collection: 'Rochers' })

    await run('content.view', { folder: 'Images' })

    expect(useContentStore.getState().browsedCollection).toBeNull()
  })

  it('marks a favourite folder in the project file, and refuses a file', async () => {
    await run('content.setFavorite', { path: 'Images' })
    const file = await run('content.setFavorite', { path: 'Audio/hit.ogg' })

    expect(await fs.stat(COLLECTIONS_FILE)).not.toBeNull()
    expect((await readCollections(fs)).favorites).toEqual(['Images/'])
    expect(file.ok).toBe(false)
  })

  it('keeps both of two edits started together', async () => {
    await run('content.createCollection', { name: 'Set' })

    await Promise.all([
      run('content.addToCollection', { name: 'Set', paths: ['Images/brick.png'] }),
      run('content.addToCollection', { name: 'Set', paths: ['Audio/hit.ogg'] }),
      run('content.setFavorite', { path: 'Images' }),
    ])

    const file = await readCollections(fs)
    expect(file.collections[0]?.paths).toEqual(['Images/brick.png', 'Audio/hit.ogg'])
    expect(file.favorites).toEqual(['Images/'])
  })
})

describe('type filters, by action', () => {
  it('sets the kinds kept, which the view answers with, and clears them with none', async () => {
    const shown = await run('content.view', { filters: ['audio', 'texture'] })

    expect(shown.ok && shown.data).toMatchObject({ filters: ['texture', 'audio'] })

    await run('content.view', { filters: [] })

    expect(kindFilters(useContentStore.getState().collection)).toEqual([])
  })

  it('refuses a kind the editor does not know', async () => {
    expect((await run('content.view', { filters: ['picture'] })).ok).toBe(false)
  })
})
