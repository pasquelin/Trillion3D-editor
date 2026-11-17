// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { registerActions } from '@/core/actions/registry'
import { i18n } from '@/i18n/i18n'
import { emptySequence } from '@/model/sequence'
import { useProjectStore } from '@/stores/project'
import { patchSequenceEditorView, sequenceEditorViewOf } from '@/stores/sequenceEditor'
import { act, render, screen } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { SEQUENCE_ACTIONS } from '../../../actions'
import { sequenceDocuments } from '../../../sequenceDocuments'
import { SequenceActionsTransport } from './SequenceActionsTransport'

const PATH = 'Sequences/Intro.seq.json'

beforeAll(() => registerActions(SEQUENCE_ACTIONS))

afterEach(() => {
  patchSequenceEditorView(PATH, { loop: false })
  sequenceDocuments.forget(PATH)
})

describe('the Sequence editor’s transport', () => {
  // The file holds no loop since its Sequence Player does: the preview's is the transport's own.
  it('loops the preview by its own toggle, off at first, the sequence untouched', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    const sequence = emptySequence('custom', null)
    sequenceDocuments.hold(PATH, sequence)
    render(<SequenceActionsTransport path={PATH} fps={sequence.fps} />)
    const loop = screen.getByRole('button', { name: i18n.t('sequenceEditor.loopPreview') })
    expect(loop.getAttribute('aria-pressed')).toBe('false')

    await act(async () => loop.click())

    await vi.waitFor(() => expect(loop.getAttribute('aria-pressed')).toBe('true'))
    expect(sequenceEditorViewOf(PATH).loop).toBe(true)
    expect(sequenceDocuments.entryOf(PATH)?.value).toBe(sequence)
  })
})
