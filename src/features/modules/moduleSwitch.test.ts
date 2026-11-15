import { describe, expect, it } from 'vitest'
import type { EngineModule } from '@/engine/engineSchema'
import { dependentsOf, moduleSwitch, requiredOf } from './moduleSwitch'

const engineModule = (name: string, requires: string[] = []): EngineModule => ({
  name,
  summary: `The ${name}.`,
  requires,
  parts: [],
  enabledByDefault: false,
})

/**
 * No module of the engine requires another today: a table of its own, where water needs physics
 * and boats need water.
 */
const TABLE = [
  engineModule('sky'),
  engineModule('physics'),
  engineModule('water', ['physics']),
  engineModule('boats', ['water']),
]

describe('the modules one needs', () => {
  it('reaches through what each one needs, in the table’s order', () => {
    expect(requiredOf(TABLE, 'boats')).toEqual(['physics', 'water'])
    expect(requiredOf(TABLE, 'sky')).toEqual([])
    expect(dependentsOf(TABLE, 'physics')).toEqual(['water', 'boats'])
    expect(dependentsOf(TABLE, 'boats')).toEqual([])
  })

  it('switches on with a module what it requires', () => {
    expect(moduleSwitch(TABLE, { physics: false, water: false }, 'boats', true)).toEqual({
      words: { boats: true, physics: true, water: true },
      dependents: [],
    })
  })

  // What already stands off is not asked about again, nor written.
  it('switches off with a module what requires it and is still on', () => {
    expect(moduleSwitch(TABLE, undefined, 'physics', false)).toEqual({
      words: { physics: false, water: false, boats: false },
      dependents: ['water', 'boats'],
    })
    expect(moduleSwitch(TABLE, { boats: false }, 'physics', false)).toEqual({
      words: { physics: false, water: false },
      dependents: ['water'],
    })
  })
})
