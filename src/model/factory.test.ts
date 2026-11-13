import { describe, expect, it } from 'vitest'
import { uniqueName } from './factory'

describe('a name not yet worn', () => {
  it('is the name itself, then numbered on from the first number free', () => {
    expect(uniqueName('Box', [])).toBe('Box')
    expect(uniqueName('Box', ['Box', 'Box 2'])).toBe('Box 3')
    expect(uniqueName('Box 3', ['Box', 'Box 2', 'Box 3'])).toBe('Box 4')
  })

  // A run's spawns ask whether a name is worn of what it keeps, never a list of every name given.
  it('is read off a test of each name tried, numbered on from the number given', () => {
    const worn = new Set(['Box', 'Box 5'])
    expect(uniqueName('Box', name => worn.has(name), { from: 4 })).toBe('Box 4')
    expect(uniqueName('Box', name => worn.has(name), { from: 5 })).toBe('Box 6')
    expect(uniqueName('Sphere', name => worn.has(name), { from: 7 })).toBe('Sphere')
  })
})
