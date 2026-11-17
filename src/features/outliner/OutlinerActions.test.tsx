// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@/testing/library-fixtures'
import { sequenceDocuments } from '@/features/sequenceEditor/sequenceDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { closeLevel, openLevel } from '@/stores/level'
import { useTreeFolds } from '@/stores/treeFolds'
import { Outliner } from './Outliner'
import { OutlinerActions } from './OutlinerActions'
import { DEFAULT_OUTLINER_VIEW, useOutlinerView } from './outlinerView'

const t = (key: string) => i18n.t(key)
const props: Actor = { ...createActor('group', { name: 'Props' }), id: 'props' }
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate', parentId: 'props' }
const openScene = () =>
  openLevel('Scenes/Main.scene.json', { ...emptyLevel('Main'), actors: [props, crate] })

/** The title row and the tree below it, as the panel draws them. */
const Panel = () => (
  <>
    <OutlinerActions />
    <Outliner />
  </>
)

beforeEach(() => useOutlinerView.setState(DEFAULT_OUTLINER_VIEW))

describe('the Outliner’s fold button', () => {
  // The tree goes with its scene: a « Collapse all » left behind folded nothing, and its order
  // was lost on the next tree.
  it('greys once the scene closes, saying why', () => {
    openScene()
    render(<Panel />)
    expect(screen.getByRole('button', { name: t('inspector.foldAll') })).not.toBeNull()

    act(() => closeLevel())

    const button = screen.getByRole('button', { name: t('inspector.unfoldAll') })
    expect(button.getAttribute('aria-disabled')).toBe('true')
    expect(button.getAttribute('data-tooltip-content')).toContain(t('common.needs.openScene'))
  })

  it('leaves a tree as it opens, whatever was asked while none stood', () => {
    act(() => closeLevel())
    render(<Panel />)
    act(() => useTreeFolds.getState().ask('scene'))

    act(() => openScene())

    expect(screen.queryByText('Crate')).not.toBeNull()
  })
})

describe('the Outliner’s « New folder »', () => {
  const FILM = 'Sequences/Film.seq.json'
  const button = () => screen.getByRole('button', { name: t('outliner.newFolder') })
  const tip = () => button().getAttribute('data-tooltip-content') ?? ''

  afterEach(() => {
    sequenceDocuments.forget(FILM)
    useFrontDocument.setState({ id: null })
  })

  // A folder is the scene's: none open, or a stage that shows none, greys it — saying why.
  it('greys with no scene, or on a sequence’s own stage, saying why', () => {
    act(() => closeLevel())
    render(<OutlinerActions />)
    expect(button().getAttribute('aria-disabled')).toBe('true')
    expect(tip()).toContain(t('common.needs.openScene'))

    act(() => {
      openScene()
      sequenceDocuments.hold(FILM, emptySequence('custom', null))
      useFrontDocument.setState({ id: documentId('levelSequence', FILM) })
    })
    expect(button().getAttribute('aria-disabled')).toBe('true')
    expect(tip()).toContain(t('sequenceEditor.needs.sceneTab'))

    act(() => useFrontDocument.setState({ id: 'level' }))
    expect(button().getAttribute('aria-disabled')).not.toBe('true')
  })
})
