import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Level } from '@/model/level'
import {
  closeLevelDocuments,
  editLevel,
  levelDocumentState,
  pawnDocumentKey,
  showLevelDocument,
} from '@/stores/level'
import { sceneDocument, studioLevel } from './sceneDocument'

afterEach(() => closeLevelDocuments())

const A = pawnDocumentKey('A')
const B = pawnDocumentKey('B')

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
  const scenes = sceneDocument({ kind: 'pawn', keyOf: pawnDocumentKey, read, closed, moved })
  return { scenes, read, closed, moved, broken }
}

describe('a file opened as a level document', () => {
  it('is read once for two asks at once, and again once closed', async () => {
    const { scenes, read, closed } = counted()

    await Promise.all([scenes.open('A'), scenes.open('A')])
    expect(read).toHaveBeenCalledOnce()
    expect(levelDocumentState(A)?.level?.name).toBe(A)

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

    expect(read).toHaveBeenLastCalledWith('A', `${A}#reread`)
    expect(standing).toEqual([`${A}#reread`])
    expect(closed).toHaveBeenCalledWith(A)
    expect(moved).toHaveBeenCalledWith(`${A}#reread`, A)
  })

  it('keeps what was edited while its file was read again, the new reading let go', async () => {
    const { scenes, read, closed } = counted()
    await scenes.open('A')
    showLevelDocument(A)
    let land = (_level: Level) => {}
    read.mockImplementationOnce(() => new Promise<Level>(resolve => (land = resolve)))

    const rereading = scenes.reread('A')
    editLevel('rename', level => ({ ...level, name: 'Edited' }))
    land(studioLevel('Read', []))
    await rereading

    expect(levelDocumentState(A)?.level?.name).toBe('Edited')
    expect(closed).toHaveBeenCalledWith(`${A}#reread`)
  })

  it('is closed once its file can no longer be read, then read again once fixed', async () => {
    const { scenes, broken } = counted()
    await scenes.open('A')

    broken.add('A')
    await expect(scenes.reread('A')).rejects.toThrow('A is no pawn')
    expect(levelDocumentState(A)).toBeNull()

    broken.delete('A')
    await scenes.reread('A')
    expect(levelDocumentState(A)?.level?.name).toBe(A)
  })

  it('moves with its file, keyed anew', async () => {
    const { scenes, moved } = counted()
    await scenes.open('A')

    scenes.move('A', 'B')

    expect(moved).toHaveBeenCalledWith(A, B)
    expect(levelDocumentState(A)).toBeNull()
    expect(levelDocumentState(B)?.path).toBe('B')
  })
})
