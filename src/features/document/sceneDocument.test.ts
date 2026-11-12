import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createActor } from '@/model/factory'
import type { Level } from '@/model/level'
import { useLogStore } from '@/stores/editor'
import {
  closeLevelDocuments,
  editLevel,
  levelDocumentState,
  pawnDocumentKey,
  selectActors,
  showLevelDocument,
  undoLevel,
  useLevelStore,
} from '@/stores/level'
import { sceneDocument, studioLevel } from './sceneDocument'

beforeEach(() => useLogStore.setState({ entries: [], unread: [], failures: 0 }))
afterEach(() => closeLevelDocuments())

/** What the log says of a file, as `source level: text` pairs reduced to the text, oldest first. */
const said = (): string[] =>
  useLogStore
    .getState()
    .entries.filter(entry => entry.level === 'error')
    .map(entry => entry.text)
    .reverse()

const A = pawnDocumentKey('A')
const B = pawnDocumentKey('B')
/** A reading's own owner, as `read` was handed it: the document's key and a number. */
const OWNED = new RegExp(`^${A}#\\d+$`)

/**
 * A kind of file whose reading is counted, keyed as pawns are: `broken` paths cannot be read, and
 * each reading is named after the owner it was read for.
 */
function counted() {
  const broken = new Set<string>()
  const read = vi.fn((path: string, owner: string): Promise<Level> => {
    if (broken.has(path)) return Promise.reject(new Error(`${path} is no pawn`))
    return Promise.resolve(studioLevel(owner, []))
  })
  const closed = vi.fn()
  const moved = vi.fn()
  const scenes = sceneDocument({ kind: 'pawn', read, closed, moved })
  return { scenes, read, closed, moved, broken }
}

describe('a file opened as a level document', () => {
  it('is read once for two asks at once, and again once closed', async () => {
    const { scenes, read, closed } = counted()

    await Promise.all([scenes.open('A'), scenes.open('A')])
    expect(read).toHaveBeenCalledOnce()
    expect(levelDocumentState(A)?.level?.name).toMatch(OWNED)

    scenes.close('A')
    expect(closed).toHaveBeenCalledWith(A)
    expect(levelDocumentState(A)).toBeNull()
    await scenes.open('A')
    expect(read).toHaveBeenCalledTimes(2)
  })

  it('is read again for a write from outside, never for its own', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')

    await scenes.writing('A', () => scenes.reread('A'))
    expect(read).toHaveBeenCalledOnce()

    await scenes.reread('A')
    expect(read).toHaveBeenCalledTimes(2)
  })

  // Its view stays up: what the old reading held goes once the new one stands in its place.
  it('is read again in place, the old reading let go after the new one is held', async () => {
    const { scenes, read, closed, moved } = counted()
    await scenes.open('A')
    const standing: Array<string | undefined> = []
    closed.mockImplementation(() => standing.push(levelDocumentState(A)?.level?.name))

    await scenes.reread('A')

    const owner = read.mock.lastCall?.[1]
    expect(owner).toMatch(OWNED)
    expect(standing).toEqual([owner])
    expect(closed).toHaveBeenCalledWith(A)
    expect(moved).toHaveBeenCalledWith(owner, A)
  })

  it('keeps what was edited while its file was read again, the new reading let go', async () => {
    const { scenes, read, closed } = counted()
    await scenes.open('A')
    showLevelDocument(A)
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))

    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)?.level?.name).toBe('Edited')
    expect(closed).toHaveBeenCalledWith(read.mock.lastCall?.[1])
  })

  // Writes from outside while one is read: they wait for it, then one reading takes them all.
  it('reads the writes told while one is read once it is done, all in one reading', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let first = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (first = resolve)))

    const running = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    const later = Promise.all([scenes.reread('A'), scenes.reread('A')])
    first(studioLevel('First', []))
    await Promise.all([running, later])

    expect(read).toHaveBeenCalledTimes(3)
    expect(levelDocumentState(A)?.level?.name).toBe(read.mock.lastCall?.[1])
  })

  // Two saves at once: the first done, the second's own write is still no change from outside.
  it('is not read again for its own write while another of its writes ended', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let end = () => {}
    const second = scenes.writing('A', () => new Promise<void>(resolve => (end = resolve)))

    await scenes.writing('A', () => Promise.resolve())
    await scenes.reread('A')
    end()
    await second
    expect(read).toHaveBeenCalledOnce()

    // Both done: a write from outside is read again.
    await scenes.reread('A')
    expect(read).toHaveBeenCalledTimes(2)
  })

  // Saved meanwhile: the file holds the save, never the reading of the write before it.
  it('keeps what its own save wrote while its file was read again', async () => {
    const { scenes, read, closed } = counted()
    await scenes.open('A')
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))
    const before = levelDocumentState(A)?.level

    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await scenes.writing('A', () => Promise.resolve())
    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)?.level).toBe(before)
    expect(closed).toHaveBeenCalledWith(read.mock.lastCall?.[1])
  })

  it('stays open when its file cannot be read once its own save was made meanwhile', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let fail = (_error: Error) => {}
    read.mockImplementationOnce(() => new Promise<Level>((_resolve, reject) => (fail = reject)))

    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    await scenes.writing('A', () => Promise.resolve())
    fail(new Error('A is no pawn'))

    await rereading
    expect(levelDocumentState(A)).not.toBeNull()
  })

  it('stays open when its file cannot be read while it holds edits', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    showLevelDocument(A)
    let fail = (_error: Error) => {}
    read.mockImplementationOnce(() => new Promise<Level>((_resolve, reject) => (fail = reject)))

    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    fail(new Error('A is no pawn'))

    await rereading
    expect(levelDocumentState(A)?.level?.name).toBe('Edited')
    expect(said()).toEqual(['A: A is no pawn'])
  })

  it('is closed once its file can no longer be read, then read again once fixed', async () => {
    const { scenes, broken } = counted()
    await scenes.open('A')

    broken.add('A')
    await scenes.reread('A')
    expect(levelDocumentState(A)).toBeNull()
    // The same level as an opening's refusal.
    expect(said()).toEqual(['A: A is no pawn'])

    broken.delete('A')
    await scenes.reread('A')
    expect(levelDocumentState(A)?.level?.name).toMatch(OWNED)
  })

  // Its tab closed before its file was read: no document without a tab, nothing held for it.
  it('stands nowhere once closed while it was read', async () => {
    const { scenes, read, closed } = counted()
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))

    const opening = scenes.open('A')
    scenes.close('A')
    land(studioLevel('Late', []))
    await expect(opening).rejects.toThrow('closed or moved while it was read')

    expect(levelDocumentState(A)).toBeNull()
    expect(closed).toHaveBeenLastCalledWith(read.mock.lastCall?.[1])
  })

  it('moves with its file, keyed anew', async () => {
    const { scenes, moved } = counted()
    await scenes.open('A')

    scenes.move('A', 'B')

    expect(moved).toHaveBeenCalledWith(A, B)
    expect(levelDocumentState(A)).toBeNull()
    expect(levelDocumentState(B)?.path).toBe('B')
  })

  // Its actors are new ones: nothing of the old reading's history or selection names them.
  it('starts its history and selection anew once read again', async () => {
    const { scenes, read } = counted()
    const actor = createActor('group')
    read.mockImplementationOnce((_path, owner) => Promise.resolve(studioLevel(owner, [actor])))
    await scenes.open('A')
    showLevelDocument(A)
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    selectActors([actor.id])
    undoLevel()
    expect(useLevelStore.getState().history.future).toHaveLength(1)
    expect(useLevelStore.getState().selection).toEqual([actor.id])

    await scenes.reread('A')

    const after = useLevelStore.getState()
    expect(after.history.future).toHaveLength(0)
    expect(after.history.past).toHaveLength(0)
    expect(after.selection).toEqual([])
  })

  // The save wrote the file after the write was told: reading it back would drop the history.
  it('does not read back its own save made while a reread waited its turn', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))
    const running = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))

    const queued = scenes.reread('A')
    await scenes.writing('A', () => Promise.resolve())
    land(studioLevel('Read', []))
    await Promise.all([running, queued])

    expect(read).toHaveBeenCalledTimes(2)
  })

  it('is still read again when a save failed meanwhile: the file did not change', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))
    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))

    await expect(scenes.writing('A', () => Promise.reject(new Error('disk full')))).rejects.toThrow(
      'disk full',
    )
    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)?.level?.name).toBe('Read')
  })

  // A save reads the geometry the document holds: a reading landing now would let it go.
  it('leaves the document a save is under way on when a reread lands', async () => {
    const { scenes, read, closed } = counted()
    await scenes.open('A')
    const before = levelDocumentState(A)?.level
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))
    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    let end = () => {}
    const saving = scenes.writing('A', () => new Promise<void>(resolve => (end = resolve)))

    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)?.level).toBe(before)
    expect(closed).toHaveBeenCalledWith(read.mock.lastCall?.[1])
    end()
    await saving
  })

  it('stands nowhere at its old key when its file was moved while it was read again', async () => {
    const { scenes, read, closed } = counted()
    await scenes.open('A')
    const before = levelDocumentState(A)?.level
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))
    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))

    scenes.move('A', 'B')
    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)).toBeNull()
    expect(levelDocumentState(B)?.level).toBe(before)
    expect(closed).toHaveBeenCalledWith(read.mock.lastCall?.[1])
  })

  it('says nothing for a document gone while its file was read again', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let fail = (_error: Error) => {}
    read.mockImplementationOnce(() => new Promise<Level>((_resolve, reject) => (fail = reject)))
    const rereading = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))

    scenes.close('A')
    fail(new Error('A is no pawn'))
    await rereading

    expect(said()).toEqual([])
  })

  // A read that hangs holds the writes told behind it, and only those: the next one reads anew.
  it('reads again after a hung reread was released, its waiting reread not kept', async () => {
    const { scenes, read } = counted()
    await scenes.open('A')
    let first = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (first = resolve)))
    const hung = scenes.reread('A')
    await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(2))
    const behind = scenes.reread('A')

    first(studioLevel('First', []))
    await Promise.all([hung, behind])
    expect(read).toHaveBeenCalledTimes(3)

    await scenes.reread('A')
    expect(read).toHaveBeenCalledTimes(4)
  })

  it('says a file it cannot read once, whoever asks again', async () => {
    const { scenes, broken } = counted()
    broken.add('A')

    await expect(scenes.open('A')).rejects.toThrow('A is no pawn')
    await expect(scenes.open('A')).rejects.toThrow('A is no pawn')
    expect(said()).toEqual(['A: A is no pawn'])

    // Fixed, then broken again: that is another failure to say.
    broken.delete('A')
    await scenes.open('A')
    broken.add('A')
    await scenes.reread('A')
    expect(said()).toEqual(['A: A is no pawn', 'A: A is no pawn'])
  })

  it('tells whether it holds edits its file lacks, and gives them up', async () => {
    const { scenes } = counted()
    await scenes.open('A')
    showLevelDocument(A)
    expect(scenes.isDirty('A')).toBe(false)

    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    expect(scenes.isDirty('A')).toBe(true)

    scenes.discard('A')
    expect(scenes.isDirty('A')).toBe(false)
    expect(levelDocumentState(A)?.level?.name).toMatch(OWNED)
  })
})
