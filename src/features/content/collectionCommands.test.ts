import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { actionNamed, registerActions } from '@/core/actions/registry'
import { readCollections } from '@/project/collections'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { CONTENT_COLLECTION_ACTIONS } from './collectionActions'
import { createCollection } from './collectionCommands'
import { useCollections } from './collectionsStore'

const askText = vi.hoisted(() => vi.fn(async () => 'Asked'))
vi.mock('@/features/shell/dialogStore', () => ({ askText, askConfirm: vi.fn() }))

/** One way to make a collection, from the « + », its own menu or a file's: named where it is drawn. */

let fs: FileSystem

beforeAll(() => {
  if (!actionNamed('content.createCollection')) registerActions(CONTENT_COLLECTION_ACTIONS)
})

beforeEach(() => {
  fs = memoryFileSystem({ 'Images/brick.png': 'a' })
  useProjectStore.setState({ fs })
  useCollections.setState({ renaming: null })
  askText.mockClear()
})

describe('a new collection', () => {
  it('holds the files it was made from, under a free name open for typing', async () => {
    await createCollection(['Images/brick.png'])

    const [made] = (await readCollections(fs)).collections
    expect(made?.paths).toEqual(['Images/brick.png'])
    expect(useCollections.getState().renaming).toBe(made?.name)
    expect(askText).not.toHaveBeenCalled()
  })
})
