import { describe, expect, it, vi } from 'vitest'
import { PENDING_FILES_FILE } from '@shared/domain/project'
import { memoryFileSystem } from '@/testing/memoryFs-fixtures'
import { readText } from '@/vfs/types'
import { appendMoves, applyJournal, replayMoves } from './fileJournal'

/** AI Desktop Studio's `fileJournal.test.ts`, over the editor's stores. */

describe('replayMoves', () => {
  it('reads back what was written, in the order it happened', () => {
    const body = '{"from":"a.png","to":"Art/a.png"}\n{"from":"b.png","to":"Art/b.png"}\n'
    expect(replayMoves(body)).toEqual([
      { from: 'a.png', to: 'Art/a.png' },
      { from: 'b.png', to: 'Art/b.png' },
    ])
  })

  /**
   * What an interrupted append actually leaves — and the reason the journal is a line per move
   * rather than one object. Refusing every move over the last half-written one would strand a
   * project the editor could have repaired.
   */
  it('keeps the moves before a line the machine cut in half', () => {
    const body = '{"from":"a.png","to":"Art/a.png"}\n{"from":"b.png","to":"Ar'
    expect(replayMoves(body)).toEqual([{ from: 'a.png', to: 'Art/a.png' }])
  })

  it('skips a line that parses but says nothing', () => {
    const body = '{"from":"a.png","to":"Art/a.png"}\n{"from":"","to":"x"}\n{"nope":1}\n[]\n'
    expect(replayMoves(body)).toEqual([{ from: 'a.png', to: 'Art/a.png' }])
  })
})

describe('the move journal in a store', () => {
  /** A half line ADS's append left would otherwise swallow the first line written after it. */
  it('closes a line cut in half before it writes more', async () => {
    const fs = memoryFileSystem({ [PENDING_FILES_FILE]: '{"from":"a.png","to":"Ar' })

    await appendMoves(fs, [{ from: 'b.png', to: 'Art/b.png' }])

    expect(replayMoves(await readText(fs, PENDING_FILES_FILE))).toEqual([
      { from: 'b.png', to: 'Art/b.png' },
    ])
  })

  it('finishes what a previous session did not, and takes the journal away', async () => {
    const fs = memoryFileSystem()
    await appendMoves(fs, [{ from: 'Rushes', to: 'Footage' }])
    const finish = vi.fn(async () => undefined)

    expect(await applyJournal(fs, finish)).toBe(1)
    expect(finish).toHaveBeenCalledWith([{ from: 'Rushes', to: 'Footage' }])
    expect(await fs.stat(PENDING_FILES_FILE)).toBeNull()
  })

  it('says nothing happened when there is no journal at all', async () => {
    const finish = vi.fn(async () => undefined)

    expect(await applyJournal(memoryFileSystem(), finish)).toBe(0)
    expect(finish).not.toHaveBeenCalled()
  })
})
