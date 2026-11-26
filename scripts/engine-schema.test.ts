import { describe, expect, it } from 'vitest'
import { vehicleSchema } from './engine-schema.ts'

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
