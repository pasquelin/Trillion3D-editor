// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDocument } from '@/features/shell/documents'
import { emptySequence } from '@/model/sequence'
import { sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { documentsCentre, LEVEL_AND_MATERIAL } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, render, screen } from '@/testing/library-fixtures'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequenceEditorPanel, SequenceEditorPanelActions } from './SequenceEditorPanel'

// The band, its headers and its tools paint into canvases: what is looked at here is the panel's
// own life and its title row's breadcrumb.
vi.mock('./Sequence/SequenceCanvas', () => ({ SequenceCanvas: () => null }))
vi.mock('./Sequence/SequenceCurves', () => ({ SequenceCurves: () => null }))
vi.mock('./Sequence/Headers/SequenceHeaders', () => ({ SequenceHeaders: () => null }))
vi.mock('./Sequence/Actions/SequenceActions', () => ({ SequenceActions: () => null }))

const PATH = 'Sequences/Intro.seq.json'

afterEach(() => {
  cleanup()
  setPlaying(PATH, false)
  sequenceDocuments.forget(PATH)
})

describe('the Sequence editor', () => {
  it('works on the sequence whose tab is open, its trail on its title row', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    openDocument('levelSequence', PATH)

    render(<SequenceEditorPanelActions />)

    expect(screen.getByRole('navigation').textContent).toContain('Intro')
  })

  // Hidden — closed, or its sequence's tab out of sight —, no Stop is in reach: a sequence would
  // play on for nobody.
  it('stops its sequence playing once it is hidden', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    openDocument('levelSequence', PATH)
    const { unmount } = render(<SequenceEditorPanel />)
    act(() => setPlaying(PATH, true))
    expect(sequenceEditorViewOf(PATH).playing).toBe(true)

    unmount()

    expect(sequenceEditorViewOf(PATH).playing).toBe(false)
  })
})
