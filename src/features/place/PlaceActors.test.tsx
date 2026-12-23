// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { act, fireEvent, render, screen } from '@/testing/library-fixtures'
import userEvent from '@/testing/userEvent-fixtures'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { emptyLevel } from '@/model/factory'
import { emptySequence } from '@/model/sequence'
import { closeLevel, openLevel, useLevelStore } from '@/stores/level'
import { PlaceActors, PlaceActorsActions } from './PlaceActors'
import { ALL_ITEMS, recentItems, rememberPlaced } from './placeItems'

const added = vi.hoisted(() => vi.fn())
vi.mock('@/core/actions/registry', async original => ({
  ...(await original<typeof import('@/core/actions/registry')>()),
  act: added,
}))

const rows = () => [...document.querySelectorAll('button[role="option"]')]
const named = (name: RegExp) => rows().filter(row => name.test(row.textContent ?? ''))
const offered = () =>
  [...document.querySelectorAll('select option')].map(option => option.textContent)

/** The first row named so: refused when there is none. */
function firstNamed(name: RegExp): Element {
  const [row] = named(name)
  if (!row) throw new Error(`No row named ${name}`)
  return row
}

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
    expect(offered()).not.toContain('Placés récemment')
    fireEvent.dblClick(firstNamed(/Cube/))
    expect(added).toHaveBeenCalledOnce()
    expect(recentItems().map(item => item.key)).toEqual(['mesh:box'])
    expect(offered()).toContain('Placés récemment')
  })
})

describe('Place Actors on a Level Sequence’s own stage', () => {
  const FILM = 'Sequences/Film.seq.json'

  beforeEach(() => {
    localStorage.clear()
    added.mockClear()
    Element.prototype.scrollIntoView = vi.fn()
    act(() => closeLevel())
    sequenceDocuments.hold(FILM, emptySequence('custom', null))
    useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
  })

  afterEach(() => {
    sequenceDocuments.forget(FILM)
    useFrontDocument.setState({ id: null })
  })

  // What is placed belongs to the world shown, no scene needed: the stage's is the sequence's own.
  it('places the sequence’s own actor, with no scene open', () => {
    render(<PlaceActors />)

    fireEvent.dblClick(firstNamed(/Cube/))

    expect(added).toHaveBeenCalledWith(
      'levelSequence.spawn',
      { kind: 'mesh', shape: 'box', path: FILM },
      'ui',
    )
  })

  // A sequence is a film of its own: the camera rigs made on its stage are its own, their cameras too.
  it('offers the camera rail and crane among its cinematic actors', () => {
    render(<PlaceActors />)

    fireEvent.dblClick(firstNamed(/^Grue de caméra/))

    expect(named(/^Rail de caméra/)).not.toEqual([])
    expect(added).toHaveBeenCalledWith(
      'levelSequence.spawn',
      { kind: 'cameraCrane', path: FILM },
      'ui',
    )
  })

  // What only a scene holds would be refused there: left out of its sections and its recents.
  it('offers nothing only a scene holds, among its recents neither', () => {
    for (const key of ['playerStart', 'mesh:box']) {
      const item = ALL_ITEMS.find(one => one.key === key)
      if (item) rememberPlaced(item)
    }
    render(<PlaceActors />)
    const SCENE_ONLY = [
      /^Groupe/,
      /^Départ du joueur/,
      /^Déclencheur/,
      /^Contrainte/,
      /^Volume audio/,
      /^Réflexion plane/,
      /^Lecteur de séquence/,
    ]

    for (const name of SCENE_ONLY) expect(named(name)).toEqual([])
    expect(named(/^Caméra/).length).toBeGreaterThan(0)
    const category = document.querySelector('select')
    // The volumes a sequence can bring itself.
    if (category) fireEvent.change(category, { target: { value: 'volumes' } })
    expect(rows().map(row => row.textContent)).toEqual([
      expect.stringMatching(/^Sphère de brouillard/),
      expect.stringMatching(/^Capture de réflexion/),
    ])
    if (category) fireEvent.change(category, { target: { value: 'recent' } })
    expect(rows().map(row => row.textContent)).toEqual([expect.stringMatching(/^Cube/)])
  })

  // The panel stays up as the tab in front changes: its recents follow where it places.
  it('reads its recents again as the tab in front comes to show a stage', () => {
    const start = ALL_ITEMS.find(one => one.key === 'playerStart')
    if (start) rememberPlaced(start)
    act(() => {
      useFrontDocument.setState({ id: null })
      openLevel('Scenes/Main.scene.json', emptyLevel('Main'))
    })
    render(<PlaceActors />)
    expect(offered()).toContain('Placés récemment')

    act(() => useFrontDocument.setState({ id: documentId('levelSequence', FILM) }))

    expect(offered()).not.toContain('Placés récemment')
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
