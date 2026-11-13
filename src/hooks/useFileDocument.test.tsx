// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it } from 'vitest'
import { sequenceDocuments } from '@/features/sequencer/sequenceDocuments'
import { emptySequence } from '@/model/sequence'
import { useProjectStore } from '@/stores/project'
import { act, cleanup, renderHook, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { useFileDocument } from './useFileDocument'

const PATH = 'Sequences/Intro.seq.json'
const MESSAGES = { loadFailed: 'Not read', invalid: 'Not valid', writeFailed: 'Not written' }

afterEach(() => {
  cleanup()
  sequenceDocuments.forget(PATH)
})

describe('a file document shown', () => {
  // Dropped by a Don't save that the action asking it then did not follow through: the view must
  // not say « Loading » for good.
  it('reads its file again when what was held of it goes', async () => {
    useProjectStore.setState({ fs: memoryFileSystem() })
    await sequenceDocuments.create(PATH, emptySequence('custom', null))
    const { result } = renderHook(() =>
      useFileDocument({
        path: PATH,
        documents: sequenceDocuments,
        kind: 'levelSequence',
        messages: MESSAGES,
      }),
    )
    await waitFor(() => expect(result.current.value).not.toBeNull())

    act(() => sequenceDocuments.forget(PATH))

    await waitFor(() => expect(result.current.value).not.toBeNull())
    expect(result.current.error).toBeNull()
  })
})
