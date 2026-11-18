import { describe, expect, it } from 'vitest'
import { hlodLayerOf } from '@/model/hlodLayer'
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

  // No reader shows it — an agent's read, a tab closed while it read —: the failure is no one's to
  // say, and a tab opened later must not say it, nor build on it, before its own read answers.
  it('holds a failed read as unreadable only while a reader shows the file', async () => {
    const documents = createFileDocuments({ parse })
    const unreadable = () => documents.useEntries.getState().unreadable[PATH]
    useProjectStore.setState({ fs: memoryFileSystem({ [PATH]: '{' }) })
    await expect(documents.ensure(PATH)).rejects.toThrow()
    expect(unreadable()).toBeUndefined()

    const slow = slowRead({ [PATH]: '{' })
    useProjectStore.setState({ fs: slow.fs })
    const closed = documents.shown(PATH)
    const read = documents.ensure(PATH)
    closed()
    slow.release()
    await expect(read).rejects.toThrow()
    expect(unreadable()).toBeUndefined()

    const open = documents.shown(PATH)
    await expect(documents.ensure(PATH)).rejects.toThrow()
    expect(unreadable()).toBe(true)
    open()
  })

  it('is refused, not tried again, when no project is open', async () => {
    const documents = createFileDocuments({ parse })
    useProjectStore.setState({ fs: null })

    await expect(documents.ensure(PATH)).rejects.toThrow()
  })
})

describe('a document saved', () => {
  // Closed with « Don't save » while the save waited, the save threw where it answers.
  it('answers it is not open when its tab closed while the save waited', async () => {
    let close = () => {}
    const asked = new Promise<void>(resolve => (close = resolve))
    const documents = createFileDocuments({ parse, beforeSave: async () => (await asked, null) })
    const fs = memoryFileSystem({ [PATH]: note('first') })
    useProjectStore.setState({ fs })
    await documents.ensure(PATH)
    const save = documents.save(PATH)
    documents.forget(PATH)
    close()
    expect(await save).toEqual({ ok: false, reason: `${PATH} is not open` })
    expect(new TextDecoder().decode(await fs.read(PATH))).toBe(note('first'))
  })

  it('answers what it wrote when the tab closed while the file was being written', async () => {
    const documents = createFileDocuments({ parse })
    const slow = memoryFileSystem({ [PATH]: note('first') })
    let land = () => {}
    const landed = new Promise<void>(resolve => (land = resolve))
    useProjectStore.setState({
      fs: {
        ...slow,
        write: async (path, data) => {
          await landed
          await slow.write(path, data)
        },
      },
    })
    await documents.ensure(PATH)
    documents.change(PATH, { text: 'second' })
    const save = documents.save(PATH)
    await new Promise(resolve => setTimeout(resolve, 0))
    documents.forget(PATH)
    land()
    expect(await save).toEqual({ ok: true })
    expect(new TextDecoder().decode(await slow.read(PATH))).toContain('second')
  })
})

describe('a document typed in its text view', () => {
  const LAYER = 'HLOD/Near.hlod.json'
  const layer = { format: 'trillion3d.hlodLayer', version: 1, builder: 'merge' }
  const typed = (fields: Record<string, unknown>) => JSON.stringify({ ...layer, ...fields })

  // Text pasted from a file saved before the engine's names reads as that file would.
  it('is read under the names its kind holds now, adopted or rewritten where it stands', async () => {
    const documents = createFileDocuments({ parse: hlodLayerOf })
    useProjectStore.setState({ fs: memoryFileSystem({ [LAYER]: JSON.stringify(layer) }) })
    await documents.ensure(LAYER)

    documents.changeSource(LAYER, typed({ allowAssemblies: true }))
    expect(documents.adopt(LAYER)).toBe(true)
    expect(documents.held(LAYER).value).toEqual({ ...layer, allowMeshAssemblies: true })

    documents.changeSource(LAYER, typed({ parent: 'HLOD/Old.hlod.json', allowAssemblies: true }))
    const moved = (value: unknown) =>
      isRecord(value) ? { ...value, parent: 'HLOD/New.hlod.json' } : value
    documents.rewrite(LAYER, moved, false)
    expect(JSON.parse(documents.held(LAYER).source)).toEqual({
      ...layer,
      parent: 'HLOD/New.hlod.json',
      allowMeshAssemblies: true,
    })
  })
})
