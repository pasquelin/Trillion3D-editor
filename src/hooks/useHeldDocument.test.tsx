// @vitest-environment jsdom
import '@/testing/setup-fixtures'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { createFileDocuments } from '@/stores/fileDocuments'
import { projectFs, useProjectStore, watchedFileSystem } from '@/stores/project'
import { act, cleanup, renderHook, waitFor } from '@/testing/library-fixtures'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { useHeldDocument } from './useHeldDocument'

const PATH = 'Data/Door.json'
const Door = z.object({ open: z.number() })

/** A family of documents, telling each file it reads to `seen`. */
function family() {
  const seen = vi.fn()
  const documents = createFileDocuments({ parse: value => Door.parse(value), seen })
  return { documents, seen }
}

afterEach(() => cleanup())

// A Sequence Player selected held its sequence for the rest of the visit, and read as of
// version 1, started its settlement.
describe('a document a Details section shows', () => {
  it('reads its file without holding it, nor telling the family what it read', async () => {
    useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem({ [PATH]: '{"open":1}' })) })
    const { documents, seen } = family()

    const { result } = renderHook(() => useHeldDocument(documents, PATH))

    await waitFor(() => expect(result.current).toEqual({ open: 1 }))
    expect(documents.entryOf(PATH)).toBeNull()
    expect(seen).not.toHaveBeenCalled()
  })

  it('shows what its tab holds, unsaved edits included, and the file again once let go', async () => {
    useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem({ [PATH]: '{"open":1}' })) })
    const { documents } = family()
    await documents.ensure(PATH)
    act(() => documents.change(PATH, { open: 2 }))

    const { result } = renderHook(() => useHeldDocument(documents, PATH))
    expect(result.current).toEqual({ open: 2 })

    act(() => documents.forget(PATH))
    await waitFor(() => expect(result.current).toEqual({ open: 1 }))
  })

  it('reads its file again when it changes', async () => {
    useProjectStore.setState({ fs: watchedFileSystem(memoryFileSystem({ [PATH]: '{"open":1}' })) })
    const { documents } = family()
    const { result } = renderHook(() => useHeldDocument(documents, PATH))
    await waitFor(() => expect(result.current).toEqual({ open: 1 }))

    await act(() => projectFs().write(PATH, '{"open":3}'))

    await waitFor(() => expect(result.current).toEqual({ open: 3 }))
  })
})
