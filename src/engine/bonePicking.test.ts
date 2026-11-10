import { describe, expect, it } from 'vitest'
import { boneAt, type BoneOnScreen } from './bonePicking'

const ARM: BoneOnScreen[] = [
  { id: 'upper', head: { x: 0, y: 0 }, tail: { x: 100, y: 0 } },
  { id: 'lower', head: { x: 100, y: 0 }, tail: { x: 200, y: 0 } },
  { id: 'hand', head: { x: 200, y: 0 }, tail: null },
]

describe('a bone picked on the screen', () => {
  it('takes the bone clicked anywhere along it, not only at its joint', () => {
    expect(boneAt(ARM, { x: 50, y: 6 })).toBe('upper')
    expect(boneAt(ARM, { x: 160, y: -4 })).toBe('lower')
  })

  it('takes a leaf by its joint, and nothing out of reach', () => {
    expect(boneAt(ARM, { x: 205, y: 3 })).toBe('hand')
    expect(boneAt(ARM, { x: 50, y: 40 })).toBeNull()
  })
})
