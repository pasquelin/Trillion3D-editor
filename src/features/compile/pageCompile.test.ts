import { describe, expect, it } from 'vitest'
import { folderChanges, pageFailure, pageLacked, pageOptions } from './pageCompile'

const bytes = (...values: number[]) => new Uint8Array(values)

/** The engine's error, as `prepareInBrowser` rejects with it (`EngineError` of sdk-core). */
class EngineError extends Error {
  readonly code: string
  readonly details: Record<string, unknown>
  constructor(code: string, message: string, details: Record<string, unknown> = {}) {
    super(message)
    this.code = code
    this.details = details
  }
}

describe('pageOptions', () => {
  it('leaves out the fields the editor sets and brings memory and threads down to a page', () => {
    const { options, lowered } = pageOptions({
      scope: 'full',
      source: 'x.glb',
      cache: '/tmp',
      resourceBaseUrl: '/',
      ramBudgetMb: 16000,
      threads: 128,
    })
    expect(options).toEqual({ scope: 'full', ramBudgetMb: 3584, threads: 64 })
    expect(lowered).toEqual(['ramBudgetMb', 'threads'])
  })

  it('keeps what a page holds as it is, and compiles the whole model as the bridge does', () => {
    expect(pageOptions({ ramBudgetMb: 2048, threads: 8 })).toEqual({
      options: { scope: 'full', ramBudgetMb: 2048, threads: 8 },
      lowered: [],
    })
    expect(pageOptions({ scope: 'slice' }).options).toEqual({ scope: 'slice' })
  })
})

describe('folderChanges', () => {
  it('writes what is new or changed and the manifest, removes what is gone, leaves the compiler its own files', () => {
    const previous = new Map([
      ['native/full/manifest.json', bytes(1)],
      ['native/full/a.bin', bytes(2, 2)],
      ['native/full/old.bin', bytes(3)],
    ])
    const files = new Map([
      ['native/full/manifest.json', bytes(1)],
      ['native/full/a.bin', bytes(2, 3)],
      ['native/full/new.bin', bytes(4)],
      ['native/.lock', bytes(0)],
      ['native/derived/k/x.bin', bytes(5)],
    ])
    const { write, remove } = folderChanges(files, previous)
    expect(write.map(([path]) => path)).toEqual([
      'native/full/manifest.json',
      'native/full/a.bin',
      'native/full/new.bin',
    ])
    expect(remove).toEqual(['native/full/old.bin'])
  })

  /** `length` bytes counting up, seen `offset` bytes into a buffer of their own. */
  const viewed = (length: number, offset: number, changedAt?: number) => {
    const held = new Uint8Array(offset + length)
    for (let at = 0; at < length; at += 1) held[offset + at] = (at * 7) & 255
    if (changedAt !== undefined) held[offset + changedAt] ^= 1
    return held.subarray(offset)
  }

  it('reads a file the same at any offset, and changed by a single byte anywhere', () => {
    const written = (offset: number, changedAt?: number) =>
      folderChanges(
        new Map([['a.bin', viewed(23, offset, changedAt)]]),
        new Map([['a.bin', viewed(23, 0)]]),
      ).write.length
    for (const offset of [0, 1, 2, 3, 4, 5]) expect([offset, written(offset)]).toEqual([offset, 0])
    for (const offset of [0, 3, 4])
      for (const changedAt of [0, 2, 11, 20, 22])
        expect([offset, changedAt, written(offset, changedAt)]).toEqual([offset, changedAt, 1])
    const shorter = new Map([['a.bin', viewed(22, 0)]])
    expect(folderChanges(shorter, new Map([['a.bin', viewed(23, 0)]])).write).toHaveLength(1)
  })

  it('compares an unchanged folder at about the pace it is copied, not byte by byte', () => {
    const size = 1 << 20
    const files = new Map(Array.from({ length: 64 }, (_, at) => [`p${at}.bin`, viewed(size, 0)]))
    const previous = new Map([...files].map(([path, bytes]) => [path, bytes.slice()]))
    const fastest = (run: () => void) => {
      let best = Infinity
      for (let round = 0; round < 3; round += 1) {
        const start = performance.now()
        run()
        best = Math.min(best, performance.now() - start)
      }
      return best
    }
    const copying = fastest(() => [...files.values()].forEach(bytes => bytes.slice()))
    const comparing = fastest(() => expect(folderChanges(files, previous).write).toEqual([]))
    // Against this machine's own copy, so a slow runner is no slower here than there.
    expect(comparing / Math.max(copying, 1)).toBeLessThan(12)
  })
})

describe('pageFailure', () => {
  it("reads a printed code's id, cause and action, the id said once", () => {
    const error = new EngineError('INVALID_GLTF', 'T3D-E004 INVALID_GLTF: not a glTF', {
      id: 'T3D-E004',
      cause: 'Source glTF rejected',
      action: 'Validate the file',
    })
    expect(pageFailure(error)).toEqual({
      kind: 'source',
      id: 'T3D-E004',
      message: 'not a glTF',
      cause: 'Source glTF rejected',
      action: 'Validate the file',
    })
  })

  it('calls a file of another GLB version a source that could not be read', () => {
    const error = new EngineError('UNSUPPORTED_FORMAT', 'Only GLB version 2 is supported')
    expect(pageFailure(error)).toMatchObject({ kind: 'source', id: 'UNSUPPORTED_FORMAT' })
  })

  it('knows a cancel, a want of memory or of a GPU, and a module that ran out of memory', () => {
    expect(pageFailure(new EngineError('CANCELLED', 'CANCELLED')).kind).toBe('cancelled')
    expect(pageFailure(new EngineError('RAM_ADMISSION_BUDGET_EXCEEDED', 'x')).kind).toBe('memory')
    expect(pageFailure(new EngineError('GPU_UNAVAILABLE', 'x')).kind).toBe('gpu')
    const trap = new EngineError('COMPILER_EXIT', 'the compiler stopped: memory allocation failed')
    expect(pageFailure(trap)).toMatchObject({ kind: 'memory', id: 'COMPILER_EXIT' })
  })

  it('hands a want of memory or of a GPU to the machine, not a budget the job set itself', () => {
    const memory = pageFailure(new EngineError('RAM_ADMISSION_BUDGET_EXCEEDED', 'x'))
    expect(pageLacked(memory, undefined)).toBe('memory')
    expect(pageLacked(memory, 8000)).toBe('memory')
    expect(pageLacked(memory, 64)).toBeNull()
    expect(pageLacked(pageFailure(new EngineError('GPU_BAKE_FAILED', 'x')), 64)).toBe('gpu')
    expect(pageLacked(pageFailure(new EngineError('INVALID_GLTF', 'x')), undefined)).toBeNull()
  })

  it('gives no id to an error that is not the compiler’s', () => {
    expect(pageFailure(new Error('NotFoundError'))).toMatchObject({ kind: 'other', id: null })
  })
})
