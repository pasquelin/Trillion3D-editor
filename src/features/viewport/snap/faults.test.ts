import { describe, expect, it } from 'vitest'
import { lastAddressable } from './faults'

describe('the fault the warning button opens', () => {
  /** The whole point of an ADDRESSABLE fault: one click and the cursor is on the line. */
  it('is the last one that names a place in a script', () => {
    expect(
      lastAddressable([
        'Scripts/Door.ts:3:5 (Door, update): nope',
        'Scripts/Walk.ts:7:2 (Hero, start): no',
        'Game loop: broken',
      ]),
    ).toEqual({ path: 'Scripts/Walk.ts', line: 7, column: 2 })
  })

  it('is none when no fault names a line', () => {
    expect(lastAddressable(['Game loop: broken', 'Scripts/Walk.ts: cannot import'])).toBeNull()
  })
})
