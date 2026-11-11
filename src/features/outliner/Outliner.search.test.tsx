// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { openLevel, selectActors } from '@/stores/level'
import { treesShow, useTreeFolds } from '@/stores/treeFolds'
import { Outliner } from './Outliner'
import { DEFAULT_OUTLINER_VIEW, useOutlinerView } from './outlinerView'

/** The Outliner's search: a match inside a folded group is seen, as a pro editor's outliner shows it. */

const props: Actor = { ...createActor('group', { name: 'Props' }), id: 'props' }
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', parentId: 'props' }
const barrel: Actor = { ...meshActor('cylinder', 'Barrel'), id: 'barrel' }

/** The rows top to bottom, by their names. */
const rows = () =>
  screen
    .getAllByRole('treeitem')
    .map(row =>
      ['Scène', 'Props', 'Crate', 'Barrel'].find(name => row.textContent?.startsWith(name)),
    )
const search = (words: string) =>
  fireEvent.change(screen.getByRole('searchbox'), { target: { value: words } })
/** A click on the chevron that folds or opens the row of `name`. */
function fold(name: string): void {
  const chevron = screen
    .getByText(name)
    .closest('[role="treeitem"]')
    ?.querySelector('[data-chevron]')
  if (!chevron) throw new Error(`no chevron on ${name}`)
  fireEvent.pointerDown(chevron)
}

beforeEach(() => {
  useOutlinerView.setState(DEFAULT_OUTLINER_VIEW)
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [props, crate, barrel] })
})

describe('the Outliner’s search', () => {
  // The bar's default read « Filter the collection by name »: a scene holds actors, not a collection.
  it('says it narrows the actors, the scene unchanged', () => {
    render(<Outliner />)
    expect(document.body.innerHTML).toContain(i18n.t('outliner.searchHint'))
    expect(document.body.innerHTML).not.toContain(i18n.t('collection.searchHint'))
  })

  it('shows a match inside a folded group, the group’s fold kept once it is cleared', () => {
    render(<Outliner />)
    fold('Props')
    expect(rows()).toEqual(['Scène', 'Props', 'Barrel'])

    search('crat')

    expect(rows()).toEqual(['Scène', 'Props', 'Crate'])
    search('')
    expect(rows()).toEqual(['Scène', 'Props', 'Barrel'])
  })

  it('folds a group it opened in the view alone, for as long as it stands', () => {
    render(<Outliner />)
    fold('Props')
    search('crat')

    fold('Props')

    expect(rows()).toEqual(['Scène', 'Props'])
    search('cra')
    expect(rows()).toEqual(['Scène', 'Props', 'Crate'])
  })

  // The title row's fold button reads and sets what the tree draws, a search's folds included.
  it('collapses all it opened, as Collapse all is asked', () => {
    render(<Outliner />)
    search('crat')

    act(() => useTreeFolds.getState().ask('scene'))

    expect(rows()).toEqual(['Scène'])
  })

  it('tells the fold button a branch it opened is open', () => {
    render(<Outliner />)
    act(() => useTreeFolds.getState().ask('scene'))
    expect(treesShow(useTreeFolds.getState(), 'scene')).toBe('folded')

    search('crat')

    expect(treesShow(useTreeFolds.getState(), 'scene')).toBe('open')
  })

  it('opens a branch it opened and was folded, to show the actor picked', () => {
    render(<Outliner />)
    search('crat')
    fold('Props')

    act(() => selectActors(['crate']))

    expect(rows()).toEqual(['Scène', 'Props', 'Crate'])
  })
})
