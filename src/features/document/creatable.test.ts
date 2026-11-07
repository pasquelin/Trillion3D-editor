import { describe, expect, it } from 'vitest'
import { creatablesFor, CREATABLES } from './creatable'

describe('creatablesFor', () => {
  it('puts the kind in front first, and drops none', () => {
    const offered = creatablesFor('script')

    expect(offered[0]).toBe('script')
    expect([...offered].sort()).toEqual([...CREATABLES].sort())
  })
})
