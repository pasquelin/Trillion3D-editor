// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { documentId, openDocument, showDocumentTab } from '@/features/shell/documents'
import { emptySequence } from '@/model/sequence'
import { sequencerViewOf } from '@/stores/sequencer'
import { documentsCentre, LEVEL_AND_MATERIAL, MATERIAL } from '@/testing/documentsCentre-fixtures'
import { act, cleanup, render } from '@/testing/library-fixtures'
import { sequenceDocuments } from '../sequenceDocuments'
import { setPlaying } from '../sequencePlayback'
import { SequenceDocument } from './SequenceDocument'

// The band, its headers, its tools and the preview paint into a canvas and the engine's view:
// what is looked at here is the title row and the clock.
vi.mock('./Sequence/SequenceCanvas', () => ({ SequenceCanvas: () => null }))
vi.mock('./Sequence/SequenceCurves', () => ({ SequenceCurves: () => null }))
vi.mock('./Sequence/Headers/SequenceHeaders', () => ({ SequenceHeaders: () => null }))
vi.mock('./Sequence/Actions/SequenceActions', () => ({ SequenceActions: () => null }))
vi.mock('@/hooks/useSequencePreview', () => ({ useSequencePreview: () => undefined }))

const PATH = 'Sequences/Intro.seq.json'

afterEach(() => {
  cleanup()
  setPlaying(PATH, false)
  sequenceDocuments.forget(PATH)
})

describe('the Sequencer hidden behind another document', () => {
  // Out of sight, no Stop is in reach: a sequence would play on for nobody.
  it('stops playing its sequence', () => {
    documentsCentre(LEVEL_AND_MATERIAL)
    sequenceDocuments.hold(PATH, emptySequence('custom', null))
    openDocument('levelSequence', PATH)
    render(<SequenceDocument path={PATH} />)
    act(() => setPlaying(PATH, true))
    expect(sequencerViewOf(PATH).playing).toBe(true)

    act(() => showDocumentTab(documentId('material', MATERIAL)))

    expect(sequencerViewOf(PATH).playing).toBe(false)
  })
})
