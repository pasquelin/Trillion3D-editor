import { describe, expect, it } from 'vitest'
import { PLAYER_STAMP, changedInputs, stampOf } from './player-stamp.ts'

const text = (value: string) => new TextEncoder().encode(value)

const SOURCES: Record<string, string> = {
  'src/runtime/player.ts': 'import "./game"',
  'src/runtime/game.ts': 'export {}',
}

const stamp = stampOf(Object.keys(SOURCES), path => text(SOURCES[path] ?? ''))
const reading = (files: Record<string, string>) => (path: string) =>
  path in files ? text(files[path] ?? '') : null

describe('changedInputs', () => {
  it('finds nothing while every source the player was built from is as it was', () => {
    expect(changedInputs(stamp, reading(SOURCES))).toEqual([])
  })

  it('names a source changed by one byte, and one gone', () => {
    const now = { 'src/runtime/player.ts': 'import "./game" ' }
    expect(changedInputs(stamp, reading(now))).toEqual([
      'src/runtime/game.ts',
      'src/runtime/player.ts',
    ])
  })

  it('takes a player with no stamp, or one it cannot read, for a stale one', () => {
    for (const unreadable of [null, {}, { inputs: {} }, { inputs: 'x' }, 'stamp'])
      expect(changedInputs(unreadable, reading(SOURCES))).toEqual([PLAYER_STAMP])
  })
})
