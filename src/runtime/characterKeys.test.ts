import { describe, expect, it } from 'vitest'
import { CHARACTER_KEYS, createCharacterKeys, keysOfWalk } from './characterKeys'
import type { GameInput } from './input'

/** The two members the hand-over uses, recorded. */
function fakeInput() {
  const fed: string[] = []
  let withheld: readonly string[] = []
  const input: Pick<GameInput, 'feed' | 'withhold'> = {
    feed: (type, code) => void fed.push(`${type === 'keydown' ? '+' : '-'}${code}`),
    withhold: codes => void (withheld = codes),
  }
  return { input, fed, withheld: () => withheld }
}

describe('keysOfWalk', () => {
  it('holds the keys a stick points at, ahead being negative on y', () => {
    expect(keysOfWalk(0, -1)).toEqual(['KeyW'])
    expect(keysOfWalk(0.8, 0.8)).toEqual(['KeyS', 'KeyD'])
    expect(keysOfWalk(0.2, -0.2)).toEqual([])
  })
})

describe('createCharacterKeys', () => {
  it('takes the walking keys from the controls, and feeds only what changes', () => {
    const { input, fed, withheld } = fakeInput()
    const keys = createCharacterKeys(input, null)
    expect(withheld()).toEqual(CHARACTER_KEYS)
    keys.hold({ x: 0, y: -1 }, false)
    keys.hold({ x: 0, y: -1 }, true)
    keys.hold({ x: 1, y: 0 }, false)
    expect(fed).toEqual(['+KeyW', '+Space', '-KeyW', '-Space', '+KeyD'])
    keys.dispose()
    expect(fed.at(-1)).toBe('-KeyD')
    expect(withheld()).toEqual([])
  })
})
