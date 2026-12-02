// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HEADER_SEARCH } from '../headerSearch'
import { SELECT_BOX } from '../styles'
import type { BarItem } from './barTools'
import { CollectionBar } from './CollectionBar'
import { DEFAULT_COLLECTION_STATE, type FacetDescriptor } from '@/helpers/collectionState'

function facet(key: string): FacetDescriptor {
  return {
    key,
    label: key,
    hint: `Narrows to one ${key}`,
    options: [
      { value: `${key}-a`, label: `${key} A` },
      { value: `${key}-b`, label: `${key} B` },
    ],
  }
}

const FIVE = ['origin', 'capability', 'tag', 'publisher', 'period'].map(facet)

function renderBar(facets: FacetDescriptor[], props = {}) {
  const onChange = vi.fn()
  render(
    <CollectionBar
      scId="assets"
      state={DEFAULT_COLLECTION_STATE}
      onChange={onChange}
      facets={facets}
      {...props}
    />,
  )
  return { onChange }
}

describe('CollectionBar', () => {
  /**
   * An empty box at the end still took a gap: the bar then stopped twice as far from the panel's
   * right edge as it started from its left.
   */
  it('ends on its last control when an inline bar has no sort and no display', () => {
    renderBar([facet('category')], { layout: 'inline', growSearch: true, display: false })
    const bar = screen.getByRole('searchbox').closest('.border-b')
    expect(bar?.lastElementChild?.childElementCount).toBeGreaterThan(0)
    expect(bar?.querySelector('.ms-auto')).toBeNull()
  })

  // A tooltip that repeats the list's name says nothing the label does not.
  it('explains what a filter list narrows to in its tooltip', () => {
    renderBar([facet('category')])
    const field = screen.getByLabelText('category').closest('[data-tooltip-content]')
    expect(field?.getAttribute('data-tooltip-content')).toContain('Narrows to one category')
  })

  /**
   * Five stacked menus leave a side panel showing more filter than collection. Only the first
   * row stays out; the rest arrive on demand.
   */
  it('keeps the extra filters folded away until asked', async () => {
    renderBar(FIVE)

    expect(screen.getByLabelText('origin')).toBeInTheDocument()
    expect(screen.queryByLabelText('tag')).not.toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: /Plus de filtres/ }))

    expect(screen.getByLabelText('tag')).toBeInTheDocument()
    expect(screen.getByLabelText('period')).toBeInTheDocument()
  })

  it('folds them back', async () => {
    renderBar(FIVE)

    await userEvent.click(screen.getByRole('button', { name: /Plus de filtres/ }))
    await userEvent.click(screen.getByRole('button', { name: /Moins de filtres/ }))

    expect(screen.queryByLabelText('tag')).not.toBeInTheDocument()
  })

  it('offers no fold when everything already fits', () => {
    renderBar([facet('origin'), facet('capability')])

    expect(screen.queryByRole('button', { name: /filtres/ })).not.toBeInTheDocument()
  })

  it('reports a chosen facet value to its caller', async () => {
    const { onChange } = renderBar([facet('origin')])

    await userEvent.selectOptions(screen.getByLabelText('origin'), 'origin-b')

    expect(onChange).toHaveBeenCalledWith(
      expect.objectContaining({ selections: { origin: ['origin-b'] } }),
    )
  })

  // A wide edge dock has room for one line, and folding there would hide what already fits.
  it('shows every filter at once when laid out inline', () => {
    renderBar(FIVE, { layout: 'inline' })

    expect(screen.getByLabelText('period')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /filtres/ })).not.toBeInTheDocument()
  })

  it('can give the spare width of an inline bar to search', () => {
    renderBar([], { layout: 'inline', growSearch: true })

    expect(screen.getByRole('searchbox').closest('label')).toHaveClass('flex-1')
  })
})

describe('the header layout, every title row’s bar', () => {
  const back = vi.fn()
  const tools: { start: BarItem[]; end: BarItem[] } = {
    start: [
      { key: 'add', node: <button type="button">Ajouter</button> },
      { key: 'back', label: 'Précédent', hint: 'Revient en arrière', folds: 2, run: back },
      { key: 'up', label: 'Dossier parent', hint: 'Remonte d’un niveau', run: vi.fn() },
    ],
    end: [
      { key: 'trash', label: 'Corbeille', hint: 'Montre la corbeille', folds: 2, run: vi.fn() },
    ],
  }
  const header = (props = {}) =>
    renderBar([], {
      layout: 'header',
      sorts: [
        { value: 'name', label: 'Nom' },
        { value: 'size', label: 'Taille' },
      ],
      ...tools,
      ...props,
    })
  const before = (one: Element, other: Element) =>
    (one.compareDocumentPosition(other) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0

  afterEach(() => {
    // `as`: the own property this suite set over the prototype's getter, nothing else.
    delete (HTMLElement.prototype as { scrollWidth?: number }).scrollWidth
  })

  it('draws the caller’s tools before the search, its end tools and the views after it', () => {
    header()

    const search = screen.getByRole('searchbox')
    expect(before(screen.getByRole('button', { name: 'Ajouter' }), search)).toBe(true)
    expect(before(screen.getByRole('button', { name: 'Dossier parent' }), search)).toBe(true)
    expect(before(search, screen.getByRole('button', { name: 'Corbeille' }))).toBe(true)
    expect(before(search, screen.getByRole('button', { name: 'Liste' }))).toBe(true)
  })

  /** One width in every panel of the band: a comfortable field, shrinking when it must. */
  it('keeps the search at the band’s width, never stretched over the row', () => {
    header({ growSearch: true })

    const field = screen.getByRole('searchbox').closest('label')
    expect(field?.className).toContain(HEADER_SEARCH)
    expect(field).not.toHaveClass('flex-1')
  })

  /** An option that means nothing here is hidden, not greyed (rule 9): a list has no thumbnails. */
  it('hides the thumbnails’ size in a list', () => {
    header({ state: { ...DEFAULT_COLLECTION_STATE, view: 'list' } })

    expect(screen.queryByRole('button', { name: 'Réduire les vignettes' })).toBeNull()
  })

  it('shows it with the thumbnails', () => {
    header({ state: { ...DEFAULT_COLLECTION_STATE, view: 'grid' } })

    expect(screen.getByRole('button', { name: 'Réduire les vignettes' })).toBeInTheDocument()
  })

  it('folds what does not fit into « ⋯ », keeping what never leaves', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, value: 9999 })
    header()

    expect(screen.queryByRole('button', { name: 'Précédent' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Liste' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Dossier parent' })).toBeInTheDocument()
    expect(screen.getByRole('searchbox')).toBeInTheDocument()

    await userEvent.click(screen.getByRole('button', { name: 'Plus d’outils' }))
    expect(screen.getByRole('menuitemradio', { name: /Taille/ })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('menuitem', { name: /Précédent/ }))
    expect(back).toHaveBeenCalledOnce()
  })

  // In a toolbar a bare glyph is the bar's own language: its « ⋯ » wears none of a list's box,
  // which only a field's tools put on, to read beside their list.
  it('draws its « ⋯ » bare, as the bar’s other tools', () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollWidth', { configurable: true, value: 9999 })
    header()
    const more = screen.getByRole('button', { name: 'Plus d’outils' })

    expect(SELECT_BOX.split(' ').filter(one => more.classList.contains(one))).toEqual([])
    expect(more).toHaveClass('size-(--sc-control)')
  })
})
