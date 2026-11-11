// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { beforeEach, describe, expect, it } from 'vitest'
import { act, render, screen } from '@/testing/library-fixtures'
import { i18n } from '@/i18n/i18n'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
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
    act(() => {
      useTreeFolds.getState().note('scene', true)
      useTreeFolds.getState().ask('scene')
    })

    act(() => openScene())

    expect(screen.queryByText('Crate')).not.toBeNull()
  })
})
