// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDocument } from '@/features/shell/documents'
import { emptySequence } from '@/model/sequence'
import { sequencerViewOf } from '@/stores/sequencer'
import { documentsCentre, LEVEL_AND_MATERIAL } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, render, screen } from '@/testing/library-fixtures'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequencerPanel, SequencerPanelActions } from './SequencerPanel'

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

describe('the Sequencer', () => {
  it('works on the sequence whose tab is open, its trail on its title row', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    openDocument('levelSequence', PATH)

    render(<SequencerPanelActions />)

    expect(screen.getByRole('navigation').textContent).toContain('Intro')
  })

  // Hidden — closed, or its sequence's tab out of sight —, no Stop is in reach: a sequence would
  // play on for nobody.
  it('stops its sequence playing once it is hidden', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    openDocument('levelSequence', PATH)
    const { unmount } = render(<SequencerPanel />)
    act(() => setPlaying(PATH, true))
    expect(sequencerViewOf(PATH).playing).toBe(true)

    unmount()

    expect(sequencerViewOf(PATH).playing).toBe(false)
  })
})
