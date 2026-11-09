import { describe, expect, it } from 'vitest'
import { ProjectChanged, useProjectStore, watchedFileSystem } from '@/stores/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { isRecord } from '@shared/guards'
import { createFileDocuments } from './fileDocuments'

const PATH = 'Data/note.json'
const note = (text: string) => JSON.stringify({ text })

const parse = (value: unknown): { text: string } => {
  if (!isRecord(value) || typeof value.text !== 'string') throw new Error('Not a note')
  return { text: value.text }
}

/** Files whose read number `at` (the first by default) ends only once released. */
function slowRead(files: Record<string, string>, at = 0) {
  const base = memoryFileSystem(files)
  let release = () => {}
  const gate = new Promise<void>(resolve => (release = resolve))
  let reads = 0
  const fs = {
    ...base,
    read: async (path: string) => {
      const data = await base.read(path)
      if (reads++ === at) await gate
      return data
    },
  }
  return { fs, release }
}

describe('a file read as a document', () => {
  it('is read again when the editor writes it while it is read', async () => {
    const documents = createFileDocuments({ parse })
    const slow = slowRead({ [PATH]: '{' })
    const fs = watchedFileSystem(slow.fs)
    useProjectStore.setState({ fs })
    const read = documents.ensure(PATH)
    await fs.write(PATH, note('fixed'))
    slow.release()

    expect((await read).value).toEqual({ text: 'fixed' })
  })

  it('is refused once another project opened during its read, the next ask reading that one', async () => {
    const documents = createFileDocuments({ parse })
    const slow = slowRead({ [PATH]: note('first') })
    useProjectStore.setState({ fs: slow.fs })
    const read = documents.ensure(PATH)
    useProjectStore.setState({ fs: memoryFileSystem({ [PATH]: note('second') }) })
    // Asked in the project now open, it does not wait on the last one's read.
    const again = documents.ensure(PATH)
    slow.release()

    await expect(read).rejects.toThrow(ProjectChanged)
    expect((await again).value).toEqual({ text: 'second' })
    expect(documents.entryOf(PATH)?.value).toEqual({ text: 'second' })
  })

  it('ends with what it read when writes keep coming, as a drag in another tab sends them', async () => {
    const documents = createFileDocuments({ parse })
    const base = memoryFileSystem({ [PATH]: note('first') })
    // Each read meets a write: without an end, no caller would ever get the file.
    const fs = watchedFileSystem({
      ...base,
      read: async (path: string) => {
        const data = await base.read(path)
        await fs.write(path, data)
        return data
      },
    })
    useProjectStore.setState({ fs })

    expect((await documents.ensure(PATH)).value).toEqual({ text: 'first' })
  })

  it('keeps the newest copy when a read again ends after a later one', async () => {
    const documents = createFileDocuments({ parse })
    // The second read — the first read again — meets the file as it was, and ends last.
    const slow = slowRead({ [PATH]: note('first') }, 1)
    const fs = watchedFileSystem(slow.fs)
    useProjectStore.setState({ fs })
    await documents.ensure(PATH)
    const older = documents.reread(PATH)
    await fs.write(PATH, note('newest'))
    await documents.reread(PATH)
    slow.release()
    await older

    expect(documents.entryOf(PATH)?.value).toEqual({ text: 'newest' })
  })

  it('is refused, not tried again, when no project is open', async () => {
    const documents = createFileDocuments({ parse })
    useProjectStore.setState({ fs: null })

    await expect(documents.ensure(PATH)).rejects.toThrow()
  })
})
