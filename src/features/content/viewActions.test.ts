import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { actionNamed, registerActions, runAction } from '@/core/actions/registry'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { browsedFolder, useContentStore } from './contentStore'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

beforeAll(() => {
  if (!actionNamed('content.view')) registerActions(CONTENT_VIEW_ACTIONS)
})

beforeEach(() => {
  useProjectStore.setState({
    fs: memoryFileSystem({ 'Images/brick.png': 'a', 'Models/Robot/a.glb': 'b' }),
  })
})

const view = (input: Record<string, unknown>) => runAction('content.view', input, 'ui')

describe('what the Content Browser shows, by action', () => {
  /** The bar's back and forward are a walk, not the way up: the crumbs already say that one. */
  it('walks back and forward along the folders browsed', async () => {
    await view({ folder: 'Images' })
    await view({ folder: 'Models/Robot' })
    await view({ step: 'back' })

    expect(browsedFolder(useContentStore.getState())).toBe('Images')

    await view({ step: 'forward' })

    expect(browsedFolder(useContentStore.getState())).toBe('Models/Robot')
  })

  it('refuses a folder the project does not hold, and stays where it is', async () => {
    await view({ folder: 'Images' })
    const answer = await view({ folder: 'Nowhere' })

    expect(answer.ok).toBe(false)
    expect(browsedFolder(useContentStore.getState())).toBe('Images')
  })

  /** The search field is controlled: a value written after a tick moves the caret to the end. */
  it('writes the search before the call returns', () => {
    void view({ search: 'brick' })

    expect(useContentStore.getState().collection.search).toBe('brick')
  })
})
