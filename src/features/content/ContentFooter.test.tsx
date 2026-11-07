// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { useProjectStore } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { viewContent } from './contentCommands'
import { ContentFooter } from './ContentFooter'
import { browsedFolder, useContentStore } from './contentStore'
import { CONTENT_VIEW_ACTIONS } from './viewActions'

/** The crumbs' clicks run an action, which settles on the next tick. */
const settle = () => act(() => new Promise(resolve => setTimeout(resolve, 20)))
const crumb = (name: string) => screen.getByRole('button', { name })

beforeAll(() => registerActions(CONTENT_VIEW_ACTIONS))

beforeEach(async () => {
  useProjectStore.setState({ fs: memoryFileSystem({ 'Audio/Music/theme.ogg': 'a' }) })
  act(() => viewContent({ folder: 'Audio/Music' }))
  await settle()
})

describe('the path at the browser’s foot', () => {
  it('makes every crumb a way there, the project’s root first', async () => {
    render(<ContentFooter count={1} />)

    fireEvent.click(crumb('Projet'))
    await settle()
    expect(browsedFolder(useContentStore.getState())).toBe('')
  })

  it('goes up to a folder between, its bubble saying so', async () => {
    render(<ContentFooter count={1} />)

    expect(crumb('Audio').getAttribute('data-tooltip-content')).toBe(i18n.t('explorer.crumbHint'))
    fireEvent.click(crumb('Audio'))
    await settle()
    expect(browsedFolder(useContentStore.getState())).toBe('Audio')
  })

  /** The folder shown is a way there too: a search hides it behind what it found. */
  it('shows the folder shown whole again, the search ended', async () => {
    act(() => viewContent({ search: 'theme' }))
    render(<ContentFooter count={1} />)

    expect(crumb('Music').getAttribute('data-tooltip-content')).toBe(
      i18n.t('explorer.crumbHereHint'),
    )
    fireEvent.click(crumb('Music'))
    await settle()
    expect(useContentStore.getState().collection.search).toBe('')
    expect(browsedFolder(useContentStore.getState())).toBe('Audio/Music')
  })
})
