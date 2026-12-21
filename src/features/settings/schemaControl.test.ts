import { describe, expect, it } from 'vitest'
import type { FieldSchema } from '@/engine/engineSchema'
import { mixedKeys } from '@/features/details/detailsTargets'
import {
  controlOf,
  fromShown,
  markedValues,
  shownField,
  simpleOf,
  type ControlRules,
} from './schemaControl'

// The rules each form draws by, as `SchemaForm` and `SettingSchemaList` hold them.
const ROW: ControlRules = { mostNotches: 1000, colourAsList: true }
const LINE: ControlRules = { mostNotches: Number.POSITIVE_INFINITY, colourAsList: false }

describe('the control a schema field is drawn with', () => {
  it('is the same kind in both forms for a choice, a switch, a text and a hex colour', () => {
    const fields: [FieldSchema, unknown, string][] = [
      [{ type: 'string', enum: ['a', 'b'] }, 'a', 'choice'],
      [{ type: 'boolean' }, true, 'toggle'],
      [{ type: 'string' }, 'x', 'text'],
      [{ type: 'string', format: 'color' }, '#ff0000', 'hex'],
      [{ type: 'array', items: { type: 'object' } }, [], 'json'],
    ]
    for (const [schema, value, kind] of fields) {
      expect(controlOf(schema, value, ROW).kind).toBe(kind)
      expect(controlOf(schema, value, LINE).kind).toBe(kind)
    }
  })

  it('opens a field holding fields as a section, which a line writes as JSON', () => {
    const properties = { size: { type: 'number' } } satisfies Record<string, FieldSchema>

    expect(controlOf({ type: 'object', properties }, {}, ROW)).toEqual({
      kind: 'section',
      fields: properties,
    })
  })

  it('draws a list marked item by item as its items, each a record; any other as JSON', () => {
    const properties = { ratio: { type: 'number' } } satisfies Record<string, FieldSchema>
    const list: FieldSchema = { type: 'array', items: { type: 'object', properties } }

    expect(controlOf({ ...list, itemized: true }, [{ ratio: 3 }, 'stray'], ROW)).toEqual({
      kind: 'items',
      fields: properties,
      items: [{ ratio: 3 }, {}],
    })
    expect(controlOf({ ...list, itemized: true }, null, ROW)).toMatchObject({ items: [] })
    expect(controlOf(list, [], ROW).kind).toBe('json')
  })

  it('hands a choice back the values as the schema declares them', () => {
    expect(controlOf({ type: 'integer', enum: [1, 2] }, 1, ROW)).toEqual({
      kind: 'choice',
      options: [1, 2],
    })
  })
})

describe('a number’s ends and notch', () => {
  it('slide where both ends are known and a value is in hand', () => {
    expect(controlOf({ type: 'number', minimum: 0, maximum: 1 }, 0.5, ROW)).toEqual({
      kind: 'slider',
      value: 0.5,
      min: 0,
      max: 1,
      step: 0.01,
    })
  })

  it('are typed with an end open, or with no value yet', () => {
    expect(controlOf({ type: 'number', minimum: 0 }, 2, ROW)).toEqual({
      kind: 'number',
      min: 0,
      max: undefined,
      step: 1,
    })
    expect(controlOf({ type: 'number', minimum: 0, maximum: 1 }, undefined, LINE).kind).toBe(
      'number',
    )
  })

  it('take an open end as the end, where the control stops', () => {
    expect(controlOf({ type: 'number', exclusiveMinimum: 0, maximum: 5 }, 1, ROW)).toMatchObject({
      kind: 'slider',
      min: 0,
      max: 5,
    })
    // Its open highest was left out: the control went past what the engine takes.
    expect(controlOf({ type: 'number', minimum: 0, exclusiveMaximum: 180 }, 1, ROW)).toMatchObject({
      min: 0,
      max: 180,
    })
  })

  it('move by the schema’s notch, whole for an integer, else a share of the span', () => {
    const step = (schema: FieldSchema) => {
      const control = controlOf(schema, undefined, ROW)
      return control.kind === 'number' ? control.step : null
    }
    expect(step({ type: 'number', minimum: 0, maximum: 10, step: 0.05 })).toBe(0.05)
    expect(step({ type: 'integer', minimum: 0, maximum: 1 })).toBe(1)
    expect(step({ type: 'number', minimum: 0, maximum: 1 })).toBe(0.01)
    expect(step({ type: 'number', minimum: 0, maximum: 10 })).toBe(0.1)
    expect(step({ type: 'number', minimum: 0, maximum: 100 })).toBe(1)
    expect(step({ type: 'number' })).toBe(1)
  })

  it('are typed in a row past a thousand notches, slid in a line whatever their count', () => {
    const wide: FieldSchema = { type: 'integer', minimum: 0, maximum: 100000 }

    expect(controlOf(wide, 2, ROW).kind).toBe('number')
    expect(controlOf(wide, 2, LINE).kind).toBe('slider')
  })
})

describe('a list of numbers', () => {
  const tint: FieldSchema = { type: 'array', format: 'color', items: { type: 'number' } }

  it('is a linear colour from its own numbers in both forms', () => {
    expect(controlOf({ ...tint, minItems: 3 }, [0.5, 0.25, 1], ROW)).toEqual({
      kind: 'linear',
      rgb: [0.5, 0.25, 1],
    })
    expect(controlOf({ ...tint, minItems: 3 }, [0.5, 0.25, 1], LINE)).toEqual({
      kind: 'linear',
      rgb: [0.5, 0.25, 1],
    })
  })

  it('reads, with no colour in hand, black in a row and white in a line', () => {
    expect(controlOf({ ...tint, minItems: 3 }, undefined, ROW)).toEqual({
      kind: 'linear',
      rgb: [0, 0, 0],
    })
    expect(controlOf({ ...tint, minItems: 3 }, undefined, LINE)).toEqual({
      kind: 'linear',
      rgb: [1, 1, 1],
    })
  })

  it('is a hex colour in a row where its count is unknown, white in a line', () => {
    expect(controlOf(tint, undefined, ROW).kind).toBe('hex')
    expect(controlOf(tint, undefined, LINE)).toEqual({ kind: 'linear', rgb: [1, 1, 1] })
  })

  it('keeps its numbers and the engine’s own', () => {
    const wind: FieldSchema = {
      type: 'array',
      items: { type: 'number' },
      minItems: 3,
      default: [1, 2, 3],
    }

    expect(controlOf(wind, [4, 5, 6], ROW)).toEqual({
      kind: 'list',
      numbers: [4, 5, 6],
      defaults: [1, 2, 3],
    })
    expect(controlOf({ type: 'array', items: { type: 'number' } }, undefined, ROW).kind).toBe(
      'json',
    )
  })
})

describe('a field with alternatives', () => {
  it('is drawn as its first plain one, with the field’s own words and default', () => {
    const schema: FieldSchema = {
      description: 'Le tout.',
      default: 'high',
      anyOf: [
        { type: 'object', properties: {} },
        { type: 'string', enum: ['low', 'high'] },
      ],
    }

    expect(simpleOf(schema)).toEqual({
      type: 'string',
      enum: ['low', 'high'],
      description: 'Le tout.',
      default: 'high',
    })
  })

  it('shows a word of a scale (`marks`) as the number it stands for, any other value as it is', () => {
    const priority: FieldSchema = {
      anyOf: [
        { type: 'integer', minimum: 0, maximum: 255 },
        { type: 'string', enum: ['critical', 'high'] },
      ],
      marks: { critical: 0, high: 64 },
    }
    const simple = simpleOf(priority)

    expect(shownField(simple, 'high').value).toBe(64)
    expect(shownField(simple, 'critical').value).toBe(0)
    expect(shownField(simple, 12).value).toBe(12)
    expect(shownField(simple, 'urgent').value).toBe('urgent')
  })

  // A selection's rows compare what they show: `high` and 64 are the same priority.
  it('compares a selection by the numbers its words stand for', () => {
    const fields: Record<string, FieldSchema> = {
      loadPriority: {
        anyOf: [{ type: 'integer' }, { type: 'string', enum: ['high', 'low'] }],
        marks: { high: 64, low: 192 },
      },
      mobility: { type: 'string', enum: ['static', 'movable'] },
    }
    const mixed = (...records: Record<string, unknown>[]) =>
      mixedKeys(records.map(values => markedValues(fields, values)))

    expect(mixed({ loadPriority: 'high' }, { loadPriority: 64 }).size).toBe(0)
    expect([...mixed({ loadPriority: 'high' }, { loadPriority: 'low' })]).toEqual(['loadPriority'])
    expect([...mixed({ loadPriority: 'high' }, {})]).toEqual(['loadPriority'])
    expect([...mixed({ mobility: 'static' }, { mobility: 'movable' })]).toEqual(['mobility'])
  })
})

describe('a field the engine counts in a unit', () => {
  it('shows an angle in radians in degrees, its bounds too, and takes it back; a reset stays one', () => {
    const cone: FieldSchema = { type: 'number', unit: 'radians', maximum: Math.PI, default: 0 }
    const shown = shownField(cone, Math.PI / 8)
    expect(shown.value).toBe(22.5)
    expect(shown.schema.maximum).toBeCloseTo(180)
    expect(shown.schema.unit).toBeUndefined()
    expect(fromShown(cone, 90)).toBeCloseTo(Math.PI / 2)
    expect(fromShown(cone, null)).toBeNull()
    // A copy keeps the angle, without the float's noise: pasted back, it is the same.
    expect(shownField(cone, 30 * (Math.PI / 180), true).value).toBe(30)
    expect(fromShown(cone, shownField(cone, 0.7812981174487247, true).value)).toBeCloseTo(
      0.7812981174487247,
      12,
    )
  })

  // Left in radians, the open highest of a sun's disc read 1.57° on the form.
  it('turns an angle’s open ends too', () => {
    const disc: FieldSchema = { type: 'number', unit: 'radians', exclusiveMaximum: Math.PI / 2 }
    expect(shownField(disc, 0).schema.exclusiveMaximum).toBeCloseTo(90)
  })

  it('leaves any other unit, and a list, as the engine counts them', () => {
    const metres: FieldSchema = { type: 'number', unit: 'metres' }
    expect(shownField(metres, 2)).toEqual({ schema: metres, value: 2 })
    const turns: FieldSchema = { type: 'array', items: { type: 'number' }, unit: 'radians' }
    expect(shownField(turns, [1, 2]).value).toEqual([1, 2])
    expect(fromShown(turns, [1, 2])).toEqual([1, 2])
  })

  it('keeps its unit through its alternatives', () => {
    const tilt: FieldSchema = { unit: 'radians', anyOf: [{ type: 'number' }, { type: 'string' }] }
    expect(simpleOf(tilt).unit).toBe('radians')
  })
})
