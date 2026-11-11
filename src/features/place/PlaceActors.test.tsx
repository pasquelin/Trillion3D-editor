// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { PlaceActors, PlaceActorsActions } from './PlaceActors'
import { recentItems } from './placeItems'

const added = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  act: added,
}))

const rows = () => [...document.querySelectorAll('button[role="option"]')]
const named = (name: RegExp) => rows().filter(row => name.test(row.textContent ?? ''))

/** Place Actors is the shared panel of things to add; the texts are French, from the bundle. */
describe('Place Actors', () => {
  beforeEach(() => {
    localStorage.clear()
    added.mockClear()
    Element.prototype.scrollIntoView = vi.fn()
    useLevelStore.setState({ level: { actors: [] } } as never)
  })

  it('lists every actor by category, each category a section that folds', async () => {
    render(<PlaceActors />)
    expect(named(/Cube/).length).toBe(2)
    await userEvent.click(screen.getByRole('button', { name: /Basique/ }))
    expect(named(/Cube/).length).toBe(1)
  })

  it('finds an actor once, though two categories hold it', async () => {
    render(<PlaceActors />)
    await userEvent.type(screen.getByRole('searchbox'), 'cube')
    expect(named(/Cube/).length).toBe(1)
  })

  it('adds on a double-click, and offers what was added among the categories', () => {
    render(<PlaceActors />)
    const offered = () =>
      [...document.querySelectorAll('select option')].map(option => option.textContent)
    expect(offered()).not.toContain('Placés récemment')
    fireEvent.dblClick(named(/Cube/)[0] as Element)
    expect(added).toHaveBeenCalledOnce()
    expect(recentItems().map(item => item.key)).toEqual(['mesh:box'])
    expect(offered()).toContain('Placés récemment')
  })
})

describe('Place Actors’ fold button', () => {
  const t = (key: string) => i18n.t(key)

  // No scene, no categories drawn: the button read « Unfold everything », lit, for nothing.
  it('greys until a scene shows the categories, then says it folds them', () => {
    act(() => closeLevel())
    render(
      <>
        <PlaceActorsActions />
        <PlaceActors />
      </>,
    )
    const greyed = screen.getByRole('button', { name: t('inspector.unfoldAll') })
    expect(greyed.getAttribute('aria-disabled')).toBe('true')
    expect(greyed.getAttribute('data-tooltip-content')).toContain(t('common.needs.openScene'))

    act(() => openLevel('Scenes/Main.scene.json', emptyLevel('Main')))

    const lit = screen.getByRole('button', { name: t('inspector.foldAll') })
    expect(lit.getAttribute('aria-disabled')).not.toBe('true')
    expect(lit.getAttribute('data-tooltip-content')).toContain(t('inspector.foldCategoriesHint'))
  })
})
