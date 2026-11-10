import { afterEach, describe, expect, it, vi } from 'vitest'
import { closeLevelDocuments, levelDocumentState, pawnDocumentKey } from '@/stores/level'
import { sceneDocument, studioLevel } from './sceneDocument'

afterEach(() => closeLevelDocuments())

/** A kind of file whose reading is counted, keyed as pawns are. */
function counted() {
  const read = vi.fn((path: string) => Promise.resolve(studioLevel(path, [])))
  const closed = vi.fn()
  const moved = vi.fn()
  const scenes = sceneDocument({
    kind: 'pawn',
    keyOf: pawnDocumentKey,
    read,
    closed,
    moved,
  })
  return { scenes, read, closed, moved }
}

describe('a file opened as a level document', () => {
  it('is read once for two asks at once, and again once closed', async () => {
    const { scenes, read, closed } = counted()

    await Promise.all([scenes.open('A'), scenes.open('A')])
    expect(read).toHaveBeenCalledOnce()
    expect(levelDocumentState(pawnDocumentKey('A'))?.level?.name).toBe('A')

    scenes.close('A')
    expect(closed).toHaveBeenCalledWith('A')
    expect(levelDocumentState(pawnDocumentKey('A'))).toBeNull()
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

  it('moves with its file, keyed anew', async () => {
    const { scenes, moved } = counted()
    await scenes.open('A')

    scenes.move('A', 'B')

    expect(moved).toHaveBeenCalledWith('A', 'B')
    expect(levelDocumentState(pawnDocumentKey('A'))).toBeNull()
    expect(levelDocumentState(pawnDocumentKey('B'))?.path).toBe('B')
  })
})
