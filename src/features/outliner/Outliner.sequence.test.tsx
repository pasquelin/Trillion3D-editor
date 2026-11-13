// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { sequenceDocuments } from '@/features/sequencer/sequenceDocuments'
import { documentId, useFrontDocument } from '@/features/shell/documents'
import { createActor, emptyLevel, meshActor } from '@/model/factory'
import type { Actor } from '@/model/level'
import { emptySequence } from '@/model/sequence'
import { openLevel } from '@/stores/level'
import { render, screen } from '@/testing/library-fixtures'
import { Outliner } from './Outliner'
import { DEFAULT_OUTLINER_VIEW, useOutlinerView } from './outlinerView'

const PATH = 'Sequences/Intro.seq.json'
const crate: Actor = { ...meshActor('box', 'Crate'), id: 'crate' }
const ghost: Actor = { ...createActor('camera', { name: 'Ghost Cam' }), id: 'ghost' }

/** The rows top to bottom, by what they start with. */
const rows = () =>
  screen
    .getAllByRole('treeitem')
    .map(row =>
      ['Scène', 'Crate', 'Séquence', 'Ghost Cam'].find(name => row.textContent?.startsWith(name)),
    )

beforeEach(() => {
  useOutlinerView.setState(DEFAULT_OUTLINER_VIEW)
  const level = { ...emptyLevel('Main'), actors: [crate] }
  openLevel('Scenes/Main.scene.json', level)
  const sequence = emptySequence('custom', level.id)
  sequenceDocuments.hold(PATH, {
    ...sequence,
    bindings: [{ id: 'b', actorId: ghost.id, name: ghost.name, tracks: [], spawn: ghost }],
  })
})

afterEach(() => {
  sequenceDocuments.forget(PATH)
  useFrontDocument.setState({ id: null })
})

describe('the Outliner beside a sequence', () => {
  it('lists, in the sequence’s tab, its stand-ins under « Séquence » after the scene’s actors', () => {
    useFrontDocument.setState({ id: documentId('levelSequence', PATH) })

    render(<Outliner />)

    expect(rows()).toEqual(['Scène', 'Crate', 'Séquence', 'Ghost Cam'])
    // Listed, not picked: they are the sequence's, in no scene file.
    const standIn = screen.getByText('Ghost Cam').closest('[role="treeitem"]')
    expect(standIn?.getAttribute('aria-selected')).not.toBe('true')
  })

  it('never shows them in the scene’s own tab', () => {
    useFrontDocument.setState({ id: 'level' })

    render(<Outliner />)

    expect(rows()).toEqual(['Scène', 'Crate'])
  })
})
