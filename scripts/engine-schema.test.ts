import { describe, expect, it } from 'vitest'
import { resolutionSchema, vehicleSchema } from './engine-schema.ts'

describe('the resolution modes, as the schema generator reads them', () => {
  // A mode is nothing but its share: the editor stores a scale on one as that mode.
  it('carry each mode’s share beside the modes, in the table’s order', () => {
    expect(resolutionSchema({ native: 1, half: 0.5, third: 1 / 3 })).toEqual({
      resolutionModes: ['native', 'half', 'third'],
      resolutionShares: { native: 1, half: 0.5, third: 1 / 3 },
    })
  })

  it('stop at a table with no mode, or a share no render scale is', () => {
    expect(() => resolutionSchema({})).toThrow(/no mode/)
    expect(() => resolutionSchema({ native: 1, wide: 1.5 })).toThrow(/wide the share 1.5/)
    expect(() => resolutionSchema({ native: 1, none: 0 })).toThrow(/none the share 0/)
    expect(() => resolutionSchema({ native: 'all' })).toThrow(/native the share all/)
  })
})

/**
 * What a car's fields are read from: its `horn`, declared with no kind a form draws, and the
 * fields of each field of fields the generator is told of (`objects`). Its name is none the
 * generator's own words say: a refusal that holds it names the field at fault.
 */
const declarations = (
  objects: Record<string, Record<string, Record<string, number | string>>>,
) => ({
  spec: { horn: { description: 'What it sounds like.' } },
  options: {},
  kinds: ['car'],
  objects,
  items: {},
  limits: {},
})

describe('a vehicle’s field of fields, as the schema generator reads it', () => {
  // Read as anything else, its rows would be a list of numbers, and none of its own.
  it('stops at one whose fields it is not told of, naming it and where to declare them', () => {
    expect(() => vehicleSchema({ car: {} }, declarations({}))).toThrow(
      /A vehicle's horn is of no kind .*`objects`/,
    )
  })

  it('draws it with its fields once it is told of them', () => {
    const volume = { type: 'number', default: 1 }

    expect(vehicleSchema({ car: {} }, declarations({ horn: { volume } })).horn).toEqual({
      description: 'What it sounds like.',
      type: 'object',
      properties: { volume },
    })
  })
})
