// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySequence, type Sequence } from '@/model/sequence'
import { useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import type { FileSystem } from '@/vfs/types'
import { readSubs } from './subSequences'

const MISSING = 'Sequences/Missing.seq.json'
const master: Sequence = {
  ...emptySequence('custom', 'level-1'),
  subs: [{ id: 's', path: MISSING, start: 0, offset: 0, duration: 1_000_000 }],
}

const reads = vi.fn<(path: string) => void>()

/** A project's files, each read of one counted. */
function counted(make: (fs: FileSystem) => FileSystem = fs => fs): FileSystem {
  const fs = memoryFileSystem()
  reads.mockClear()
  return make({
    ...fs,
    read: path => {
      reads(path)
      return fs.read(path)
    },
  })
}

describe('reading the sub-sequences a sequence names', () => {
  beforeEach(() => useProjectStore.setState({ fs: counted(watchedFileSystem) }))

  // Asked on every edit of any open sequence: a broken file would be read and parsed each time.
  it('asks once for a file that cannot be read, however many edits follow', async () => {
    await readSubs(master)
    await readSubs(master)
    await readSubs(master)

    expect(reads).toHaveBeenCalledTimes(1)
  })

  it('asks again once a file has changed: it may be there now', async () => {
    await readSubs(master)

    await useProjectStore.getState().fs?.write('Sequences/Other.seq.json', '{}')
    await readSubs(master)

    // The sequence written is read too, once, by its own settlement (`sequenceDocuments`).
    expect(reads.mock.calls.filter(([path]) => path === MISSING)).toHaveLength(2)
  })

  it('asks again on a file system that does not tell its changes', async () => {
    useProjectStore.setState({ fs: counted() })

    await readSubs(master)
    await readSubs(master)

    expect(reads).toHaveBeenCalledTimes(2)
  })
})
